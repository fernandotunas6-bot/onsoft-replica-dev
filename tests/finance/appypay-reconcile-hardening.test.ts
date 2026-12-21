import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Análise 23, P2-6: conciliação AppyPay.
 * - o identificador da transacção tem de vir da AppyPay e coincidir;
 * - o `id` de um aviso só se liga à cobrança depois dessa confirmação;
 * - um pagamento com a factura já paga fica «duplicate», com aviso, e não «paid»;
 * - «Conciliar agora» retoma as cobranças «em revisão».
 */
const remote = {
  current: {
    id: "ch-1",
    merchantTransactionId: "S123",
    amount: 100,
    status: "Success",
    successful: true,
    message: null as string | null,
    referenceEntity: null,
    referenceNumber: null,
    raw: {} as Record<string, unknown>,
  },
};
const requestedIds: string[] = [];
vi.mock("@/lib/appypay.server", () => ({
  getAppyPayCharge: async (id: string) => {
    requestedIds.push(id);
    return remote.current;
  },
}));

const settleResult = {
  current: {
    alreadyPaid: false,
    duplicate: false,
    receiptId: "rec-1",
    receiptNumber: "REC-0001",
    planSettled: false,
  } as Record<string, unknown>,
};
const settle = vi.fn(async () => settleResult.current);
vi.mock("@/features/finance/gateway-webhook-handler", () => ({ settleGatewayPayment: settle }));

const reported: Array<{ event: string; fields: Record<string, unknown> }> = [];
vi.mock("@/lib/ops-report", () => ({
  reportSigaError: (event: string, _error: unknown, fields: Record<string, unknown> = {}) => {
    reported.push({ event, fields });
  },
}));

const { reconcileAppyPayCharge, DUPLICATE_PAYMENT_MESSAGE } =
  await import("@/features/finance/appypay-reconcile.server");

type Update = { values: Record<string, unknown>; or?: string; isNull?: string };

function db(options: { bindRows?: Array<{ id: string }> } = {}) {
  const updates: Update[] = [];
  const from = () => {
    const entry: Update = { values: {} };
    const q: Record<string, unknown> = {};
    q["update"] = (values: Record<string, unknown>) => {
      entry.values = values;
      updates.push(entry);
      return q;
    };
    q["eq"] = () => q;
    q["neq"] = () => q;
    q["in"] = () => q;
    q["is"] = (column: string) => {
      entry.isNull = column;
      return q;
    };
    q["or"] = (filter: string) => {
      entry.or = filter;
      return q;
    };
    q["select"] = async () => ({
      data: entry.isNull ? (options.bindRows ?? [{ id: "row-1" }]) : [{ id: "row-1" }],
      error: null,
    });
    q["then"] = (r: (v: unknown) => unknown) => r({ data: null, error: null });
    return q;
  };
  return { client: { from } as never, updates };
}

const row = {
  id: "row-1",
  school_id: "s1",
  invoice_id: "inv-1",
  method: "REF",
  merchant_transaction_id: "S123",
  provider_charge_id: "ch-1" as string | null,
  amount: 100,
  status: "pending",
  reference_number: "123 456 789",
};

beforeEach(() => {
  settle.mockClear();
  requestedIds.length = 0;
  reported.length = 0;
  remote.current = { ...remote.current, id: "ch-1", merchantTransactionId: "S123", amount: 100 };
  settleResult.current = {
    alreadyPaid: false,
    duplicate: false,
    receiptId: "rec-1",
    receiptNumber: "REC-0001",
    planSettled: false,
  };
});

describe("identificador da transacção", () => {
  it("sem identificador na resposta da AppyPay não se lança: fica em revisão", async () => {
    remote.current = { ...remote.current, merchantTransactionId: "" };
    const { client, updates } = db();
    expect((await reconcileAppyPayCharge(client, row)).status).toBe("needs_review");
    expect(settle).not.toHaveBeenCalled();
    expect(String(updates[0]?.values["status_message"])).toMatch(/identificador/);
  });

  it("identificador diferente continua a ser «mismatch»", async () => {
    remote.current = { ...remote.current, merchantTransactionId: "OUTRO" };
    const { client } = db();
    expect((await reconcileAppyPayCharge(client, row)).status).toBe("mismatch");
    expect(settle).not.toHaveBeenCalled();
  });
});

describe("id trazido por um aviso", () => {
  it("não se liga quando a cobrança remota é de outra transacção", async () => {
    remote.current = { ...remote.current, id: "ch-x", merchantTransactionId: "S999" };
    const { client, updates } = db();
    const result = await reconcileAppyPayCharge(
      client,
      { ...row, provider_charge_id: null },
      {},
      { candidateChargeId: "ch-x" },
    );
    expect(result.status).toBe("pending");
    expect(requestedIds).toEqual(["ch-x"]);
    expect(updates, "nem liga, nem marca a cobrança").toHaveLength(0);
    expect(settle).not.toHaveBeenCalled();
  });

  it("liga-se só depois de confirmado, a quem ainda não tem id, e liquida com ele", async () => {
    const { client, updates } = db();
    const result = await reconcileAppyPayCharge(
      client,
      { ...row, provider_charge_id: null },
      {},
      { candidateChargeId: "ch-1" },
    );
    expect(result.status).toBe("paid");
    expect(updates[0]?.values).toEqual({ provider_charge_id: "ch-1" });
    expect(updates[0]?.isNull).toBe("provider_charge_id");
    expect(settle).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ externalId: "ch-1" }),
    );
  });

  it("se outro aviso ligou primeiro, este não liquida", async () => {
    const { client } = db({ bindRows: [] });
    const result = await reconcileAppyPayCharge(
      client,
      { ...row, provider_charge_id: null },
      {},
      { candidateChargeId: "ch-1" },
    );
    expect(result.status).toBe("pending");
    expect(settle).not.toHaveBeenCalled();
  });
});

describe("pagamento com a factura já paga", () => {
  it("fica «duplicate» com a mensagem para devolver, e avisa", async () => {
    settleResult.current = {
      alreadyPaid: true,
      duplicate: true,
      receiptId: null,
      receiptNumber: null,
      planSettled: false,
    };
    const { client, updates } = db();
    expect((await reconcileAppyPayCharge(client, row)).status).toBe("duplicate");
    const marked = updates.find((u) => u.values["status"] === "duplicate");
    expect(marked?.values["status_message"]).toBe(DUPLICATE_PAYMENT_MESSAGE);
    expect(updates.some((u) => u.values["status"] === "paid")).toBe(false);
    expect(reported.map((r) => r.event)).toContain("finance.settlement.duplicate");
  });

  it("a mesma transacção outra vez fica «paid» com o recibo que já tinha", async () => {
    settleResult.current = {
      alreadyPaid: true,
      duplicate: false,
      receiptId: "rec-9",
      receiptNumber: "REC-0009",
      planSettled: false,
    };
    const { client, updates } = db();
    expect((await reconcileAppyPayCharge(client, row)).status).toBe("paid");
    const paid = updates.find((u) => u.values["status"] === "paid");
    expect(paid?.values["receipt_number"]).toBe("REC-0009");
  });
});

describe("cobranças em revisão", () => {
  it("os avisos não as retomam; «Conciliar agora» sim", async () => {
    const fromWebhook = db();
    await reconcileAppyPayCharge(fromWebhook.client, { ...row, status: "needs_review" });
    const webhookClaim = fromWebhook.updates.find((u) => u.values["status"] === "settling");
    expect(webhookClaim?.or).toMatch(/^status\.in\.\(pending,failed,expired\),/);

    const manual = db();
    await reconcileAppyPayCharge(manual.client, { ...row, status: "needs_review" }, undefined, {
      retryReview: true,
    });
    const manualClaim = manual.updates.find((u) => u.values["status"] === "settling");
    expect(manualClaim?.or).toMatch(/^status\.in\.\(pending,failed,expired,needs_review\),/);
  });

  it("«Conciliar agora» pede a retoma em vez de disfarçar o estado", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/features/finance/appypay.functions.ts"),
      "utf8",
    );
    expect(source).toMatch(/reconcileAppyPayCharge\(db, r, undefined, \{ retryReview: true \}\)/);
    expect(source).not.toMatch(/needs_review" \? "pending"/);
  });
});

describe("criação de cobranças", () => {
  it("desconta as cobranças em aberto da mesma factura", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/features/finance/appypay.functions.ts"),
      "utf8",
    );
    expect(source).toMatch(/OPEN_CHARGE_STATUSES = \["pending", "settling", "needs_review"\]/);
    expect(source).toMatch(/\.in\("status", OPEN_CHARGE_STATUSES\)/);
    expect(source).toMatch(/const due = Math\.round\(\(unpaid - requested\) \* 100\) \/ 100/);
  });
});
