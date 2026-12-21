import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { settleGatewayPayment } from "@/features/finance/gateway-webhook-handler";

/**
 * Análise 23, P2-6: uma fatura já paga devolvia sempre «alreadyPaid», fosse a mesma
 * transacção outra vez ou um segundo pagamento real. O segundo ficava «pago» sem recibo e
 * sem ninguém saber que havia dinheiro a devolver.
 */
const SCHOOL = "11111111-1111-4111-8111-111111111111";
const INVOICE = "22222222-2222-4222-8222-222222222222";

type Scenario = {
  receiptForTransaction: { id: string; receipt_number: string } | null;
  priorEvent: boolean;
};

function fakeDb(scenario: Scenario) {
  const reads: string[] = [];
  const from = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "neq", "limit", "order"]) q[m] = () => q;
    q["maybeSingle"] = async () => {
      reads.push(table);
      if (table === "finance_invoices") {
        return {
          data: {
            id: INVOICE,
            status: "paid",
            amount: 100,
            discount_amount: 0,
            penalty_amount: 0,
            due_date: null,
            issued_by: "u1",
          },
          error: null,
        };
      }
      if (table === "finance_receipts")
        return { data: scenario.receiptForTransaction, error: null };
      if (table === "finance_gateway_webhook_events") {
        return { data: scenario.priorEvent ? { id: "evt-1" } : null, error: null };
      }
      return { data: null, error: null };
    };
    return q;
  };
  const rpc = async () => ({ data: null, error: { code: "42501", message: "Sem autorização" } });
  return { db: { from, rpc } as unknown as SupabaseClient, reads };
}

const input = {
  schoolId: SCHOOL,
  invoiceId: INVOICE,
  amount: 100,
  method: "multicaixa",
  reference: "123456789",
  externalId: "appy-charge-2",
};

describe("fatura já paga: repetição ou pagamento a mais", () => {
  it("a mesma transacção devolve o recibo que já tem, sem duplicado", async () => {
    const { db } = fakeDb({
      receiptForTransaction: { id: "rec-1", receipt_number: "REC-0042" },
      priorEvent: false,
    });
    expect(await settleGatewayPayment(db, input)).toMatchObject({
      alreadyPaid: true,
      duplicate: false,
      receiptId: "rec-1",
      receiptNumber: "REC-0042",
    });
  });

  it("um aviso já liquidado (histórico de eventos) também é a mesma transacção", async () => {
    const { db } = fakeDb({ receiptForTransaction: null, priorEvent: true });
    expect(await settleGatewayPayment(db, input)).toMatchObject({
      alreadyPaid: true,
      duplicate: false,
    });
  });

  it("outra transacção numa fatura já paga é dinheiro a devolver", async () => {
    const { db, reads } = fakeDb({ receiptForTransaction: null, priorEvent: false });
    const result = await settleGatewayPayment(db, input);
    expect(result).toMatchObject({ alreadyPaid: true, duplicate: true, receiptNumber: null });
    expect(reads).toEqual(
      expect.arrayContaining(["finance_receipts", "finance_gateway_webhook_events"]),
    );
  });

  it("sem identificador da transacção não se distingue: fica como até aqui", async () => {
    const { db, reads } = fakeDb({ receiptForTransaction: null, priorEvent: false });
    const result = await settleGatewayPayment(db, { ...input, externalId: null });
    expect(result).toMatchObject({ alreadyPaid: true, duplicate: false });
    expect(reads).not.toContain("finance_receipts");
  });
});
