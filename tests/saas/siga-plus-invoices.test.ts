import { afterEach, describe, expect, it, vi } from "vitest";
import {
  FILTERS,
  PAPERS,
  amountOf,
  fetchInvoiceSheet,
  fetchSchoolInvoices,
  kz,
  matches,
  newForm,
  pageRule,
  paperOf,
  planLine,
  previewOf,
  requestOf,
  sendInvoiceAction,
  totalsOf,
  whatsappLink,
  type Invoice,
  type NextInvoice,
} from "../../painel/admin/src/app/(dashboard)/siga-plus/faturas/invoices";
import {
  PlatformError,
  needsCode,
} from "../../painel/admin/src/app/(dashboard)/siga-plus/platform";

/** As faturas dos contratos das escolas, emitidas a partir do ADMIN no servidor da aplicação SIGA Plus. */
const ORIGIN = "https://escola.portal-siga.com";
const answer = (body: unknown, status = 200) =>
  vi.fn(async (_url: string, _init: RequestInit) => Response.json(body, { status }));
const invoice = (over: Partial<Invoice>): Invoice => ({
  id: "f1",
  conta: "t1",
  escola: "Colégio Kalandula",
  numero: "2026/0001",
  emitida: "2026-12-20",
  vence: "2026-12-28",
  cliente: { nome: "Colégio Kalandula", nif: null, morada: null, email: null },
  linhas: [],
  desconto: 0,
  taxa: 0,
  iva: 0,
  total: 1000,
  nota: null,
  plano: null,
  meses: null,
  de: null,
  ate: null,
  fiscal: null,
  paga: null,
  anulada: null,
  estado: "aberta",
  ...over,
});
const next: NextInvoice = {
  nome: "Colégio Kalandula",
  cliente: { nome: "Colégio Kalandula, Lda", nif: "5417189201", morada: null, email: null },
  plano: "business",
  de: "2026-12-31",
  vence: "2027-01-05",
  planos: [
    { codigo: "start", nome: "Start", precos: { 1: 50_000, 3: null } },
    { codigo: "business", nome: "Business", precos: { 1: 250_000, 3: 712_500.5 } },
  ],
};

afterEach(() => vi.unstubAllGlobals());

describe("a mesma rota da aplicação, com a sessão da pessoa", () => {
  it("lê as de uma escola, uma só, e envia o que se decide", async () => {
    const fetcher = answer({ ok: true });
    vi.stubGlobal("fetch", fetcher);
    await fetchSchoolInvoices(ORIGIN, "token", "t&1");
    await fetchInvoiceSheet(ORIGIN, "token", "f1");
    await sendInvoiceAction(ORIGIN, "token", { accao: "anular", fatura: "f1", motivo: "Engano" });
    expect(fetcher.mock.calls.map(([url, init]) => [url, init.method, init.body])).toEqual([
      [`${ORIGIN}/api/plataforma/faturas?conta=t%261`, "GET", undefined],
      [`${ORIGIN}/api/plataforma/faturas?fatura=f1`, "GET", undefined],
      [
        `${ORIGIN}/api/plataforma/faturas`,
        "POST",
        JSON.stringify({ accao: "anular", fatura: "f1", motivo: "Engano" }),
      ],
    ]);
    expect(fetcher.mock.calls[2][1]).toMatchObject({
      credentials: "omit",
      headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    });
  });

  it("traz os erros de cada campo, e sabe quando falta o código", async () => {
    vi.stubGlobal(
      "fetch",
      answer(
        { error: "dados_invalidos", mensagem: "Corrija.", campos: { iban: "Não está certo." } },
        400,
      ),
    );
    const refused = await sendInvoiceAction(ORIGIN, "t", { accao: "emitente" }).catch(
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(PlatformError);
    expect([(refused as PlatformError).fields, needsCode(refused)]).toEqual([
      { iban: "Não está certo." },
      false,
    ]);
    vi.stubGlobal("fetch", answer({ error: "exige_confirmacao", mensagem: "Código." }, 403));
    expect(
      needsCode(
        await sendInvoiceAction(ORIGIN, "t", { accao: "emitente" }).catch((e: unknown) => e),
      ),
    ).toBe(true);
  });
});

describe("a lista", () => {
  const rows = [
    invoice({}),
    invoice({ estado: "vencida", total: 500 }),
    invoice({ estado: "paga", total: 200, emitida: "2025-12-01" }),
    invoice({ estado: "anulada", total: 9_999 }),
  ];
  it("soma o que falta receber, sem as anuladas", () => {
    expect(totalsOf(rows, "2026")).toEqual({ due: 1500, late: 500, year: 1500 });
    expect(FILTERS.map((f) => rows.filter(f.is).length)).toEqual([2, 1, 1, 4]);
  });
  it("procura pelo número e pelo nome, com ou sem acentos", () => {
    expect(["colegio", " 0001 ", "FT"].map((s) => matches(invoice({}), s))).toEqual([
      true,
      true,
      false,
    ]);
  });
  it("escreve o dinheiro com o espaço dos milhares", () => {
    expect([1000, -20_000, 1_250_000.5, 0].map((n) => kz(n).replace(/\u00a0/g, " "))).toEqual([
      "1 000,00 Kz",
      "-20 000,00 Kz",
      "1 250 000,50 Kz",
      "0,00 Kz",
    ]);
  });
});

describe("uma fatura nova", () => {
  it("abre com o plano da escola, e o preço segue o tempo", () => {
    expect(newForm(next)).toMatchObject({
      plano: "business",
      meses: 1,
      linhas: [{ descricao: "Plano Business, 1 mês", quantidade: "1", preco: "250 000" }],
      cliente: { nif: "5417189201", morada: "" },
    });
    expect(planLine(next, "business", 3)).toMatchObject({
      descricao: "Plano Business, 3 meses",
      preco: "712 500,5",
    });
    expect(planLine(next, "start", 3).preco).toBe("");
  });

  it("faz as contas enquanto se escreve, e cala-se se um número não estiver certo", () => {
    const form = {
      ...newForm(next),
      linhas: [
        { descricao: "Plano", quantidade: "1", preco: "712 500" },
        { descricao: "Formação", quantidade: "2", preco: "45.000,00" },
      ],
      desconto: "20 000",
    };
    expect(previewOf(form, 14)).toEqual({ iva: 109_550, total: 892_050 });
    expect(previewOf({ ...form, desconto: "802 500" }, 14)).toBeNull();
    expect(
      previewOf({ ...form, linhas: [{ descricao: "x", quantidade: "0", preco: "1" }] }, 0),
    ).toBeNull();
    expect(["12 500,50", "1.250.000", "12,345", ""].map(amountOf)).toEqual([
      12_500.5,
      1_250_000,
      null,
      null,
    ]);
  });

  it("só leva o plano quando é do plano", () => {
    const form = newForm(next);
    expect(requestOf("t1", form)).toMatchObject({
      accao: "emitir",
      conta: "t1",
      plano: "business",
      meses: 1,
      de: "2026-12-31",
      linhas: [{ quantidade: 1, preco: 250_000 }],
    });
    expect(requestOf("t1", { ...form, doPlano: false, desconto: "abc" })).not.toHaveProperty(
      "plano",
    );
    expect(requestOf("t1", { ...form, desconto: "abc" })).toMatchObject({ desconto: -1 });
  });
});

describe("no papel e no WhatsApp", () => {
  it("sai em A4 e em rolo de 88, 80, 58 e 50 mm, cortado onde a fatura acaba", () => {
    expect(PAPERS.map((p) => p.width)).toEqual([210, 88, 80, 58, 50]);
    expect(pageRule(paperOf("a4"), 120)).toBe("@page { size: A4 portrait; margin: 14mm; }");
    expect(pageRule(paperOf("r50"), 160.2)).toBe("@page { size: 50mm 169mm; margin: 3mm; }");
    expect(pageRule(paperOf("r88"), 5000)).toContain("88mm 2900mm");
    expect(paperOf("outro").id).toBe("a4");
  });
  it("abre a conversa da escola se o número for um telemóvel de Angola", () => {
    expect(whatsappLink("+244 923 000 111", "Olá & bom dia")).toBe(
      "https://wa.me/244923000111?text=Ol%C3%A1%20%26%20bom%20dia",
    );
    expect(whatsappLink("222 000 111", "Olá")).toBe("https://wa.me/?text=Ol%C3%A1");
  });
});
