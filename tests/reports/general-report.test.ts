import { describe, expect, it } from "vitest";
import {
  MAX_PERIOD_DAYS,
  attendanceRate,
  comparedRate,
  invoicesDueTotal,
  isIsoDay,
  percentChange,
  periodDays,
  previousPeriod,
  receiptSeries,
  receiptsByMethod,
  resolvePeriod,
  seriesGranularity,
  summariseReceipts,
  validatePeriod,
  type ReceiptRow,
} from "@/features/reports/general-report";

const today = "2026-12-20";

describe("períodos do relatório geral", () => {
  it("resolve os atalhos no dia civil da escola", () => {
    expect(resolvePeriod("hoje", today)).toEqual({ from: today, to: today });
    expect(resolvePeriod("7dias", today)).toEqual({ from: "2026-12-14", to: today });
    expect(resolvePeriod("30dias", today)).toEqual({ from: "2026-11-21", to: today });
    expect(resolvePeriod("mes", today)).toEqual({ from: "2026-12-01", to: today });
    expect(periodDays(resolvePeriod("7dias", today))).toBe(7);
    expect(periodDays(resolvePeriod("30dias", today))).toBe(30);
  });

  it("ano lectivo: do início até hoje, ou até ao fim se já acabou", () => {
    const year = { starts_on: "2026-09-01", ends_on: "2027-07-31" };
    expect(resolvePeriod("ano", today, { academicYear: year })).toEqual({
      from: "2026-09-01",
      to: today,
    });
    const ended = { starts_on: "2025-09-01", ends_on: "2026-07-31" };
    expect(resolvePeriod("ano", today, { academicYear: ended })).toEqual({
      from: "2025-09-01",
      to: "2026-07-31",
    });
    // Sem ano activo, ou um ano que ainda não começou: últimos 30 dias.
    expect(resolvePeriod("ano", today)).toEqual(resolvePeriod("30dias", today));
    expect(
      resolvePeriod("ano", today, {
        academicYear: { starts_on: "2027-01-10", ends_on: "2027-12-01" },
      }),
    ).toEqual(resolvePeriod("30dias", today));
  });

  it("ano lectivo mais longo do que o limite fica nos últimos dias permitidos", () => {
    const long = { starts_on: "2025-01-01", ends_on: "2026-12-31" };
    const period = resolvePeriod("ano", today, { academicYear: long });
    expect(period.to).toBe(today);
    expect(periodDays(period)).toBe(MAX_PERIOD_DAYS);
  });

  it("personalizado inválido cai nos últimos 30 dias", () => {
    expect(
      resolvePeriod("personalizado", today, { custom: { from: "2026-12-01", to: "2026-12-10" } }),
    ).toEqual({ from: "2026-12-01", to: "2026-12-10" });
    expect(
      resolvePeriod("personalizado", today, { custom: { from: "2026-12-10", to: "2026-12-01" } }),
    ).toEqual(resolvePeriod("30dias", today));
    expect(resolvePeriod("personalizado", today, { custom: { from: "lixo" } })).toEqual(
      resolvePeriod("30dias", today),
    );
  });

  it("valida datas, ordem e tamanho", () => {
    expect(isIsoDay("2026-02-28")).toBe(true);
    expect(isIsoDay("2026-02-30")).toBe(false);
    expect(isIsoDay("2026-2-3")).toBe(false);
    expect(validatePeriod({ from: "2026-01-01", to: "2026-12-31" })).toBeNull();
    expect(validatePeriod({ from: "2026-01-02", to: "2026-01-01" })).toMatch(/posterior/);
    expect(validatePeriod({ from: "2024-01-01", to: "2026-01-01" })).toMatch(/366 dias/);
    expect(validatePeriod({ from: "2026-13-01", to: "2026-12-31" })).toMatch(/inválidas/);
  });

  it("o período anterior tem o mesmo tamanho e acaba na véspera", () => {
    expect(previousPeriod({ from: "2026-12-14", to: "2026-12-20" })).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-01" })).toEqual({
      from: "2026-02-28",
      to: "2026-02-28",
    });
  });
});

describe("comparação com o período anterior", () => {
  it("sem base não inventa percentagem", () => {
    expect(percentChange(10, 0)).toBeNull();
    expect(percentChange(0, 0)).toBeNull();
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(75, 100)).toBe(-25);
    expect(percentChange(1, 3)).toBe(-66.7);
  });

  it("taxas comparam-se em pontos percentuais", () => {
    expect(comparedRate(92.5, 90)).toEqual({ current: 92.5, previous: 90, change: 2.5 });
    expect(comparedRate(null, 90).change).toBeNull();
  });

  it("a assiduidade segue a regra da pauta e não divide por zero", () => {
    expect(attendanceRate(0, 0)).toBeNull();
    expect(attendanceRate(45, 50)).toBe(90);
    expect(attendanceRate(2, 3)).toBe(66.7);
  });
});

describe("dinheiro recebido", () => {
  const period = { from: "2026-12-01", to: "2026-12-03" };
  const rows: ReceiptRow[] = [
    { amount: "15000", paid_on: "2026-12-01", status: "issued", payment_method: "cash" },
    { amount: 5000, paid_on: "2026-12-03", status: "issued", payment_method: "bank_transfer" },
    { amount: 20000, paid_on: "2026-12-02", status: "reversed", payment_method: "cash" },
    { amount: 1000, paid_on: "2026-11-30", status: "issued", payment_method: "cash" },
    { amount: 2500.5, paid_on: "2026-12-03", status: "issued", payment_method: "card" },
  ];

  it("soma só os recibos emitidos do período (o estornado não conta)", () => {
    expect(summariseReceipts(rows, period)).toEqual({ total: 22500.5, count: 3, average: 7500.17 });
    expect(summariseReceipts([], period)).toEqual({ total: 0, count: 0, average: 0 });
  });

  it("série diária com zeros nos dias sem recibos", () => {
    expect(receiptSeries(rows, period)).toEqual([
      { key: "2026-12-01", amount: 15000, count: 1 },
      { key: "2026-12-02", amount: 0, count: 0 },
      { key: "2026-12-03", amount: 7500.5, count: 2 },
    ]);
  });

  it("acima de dois meses agrupa por mês", () => {
    const long = { from: "2026-09-01", to: "2026-12-20" };
    expect(seriesGranularity({ from: "2026-11-01", to: "2026-12-31" })).toBe("dia");
    expect(seriesGranularity(long)).toBe("mes");
    expect(receiptSeries(rows, long).map((point) => point.key)).toEqual([
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    expect(receiptSeries(rows, long).at(-2)).toEqual({ key: "2026-11", amount: 1000, count: 1 });
  });

  it("por método de pagamento, com o nome do ecrã", () => {
    expect(receiptsByMethod(rows, period)).toEqual([
      { method: "cash", label: "Numerário", amount: 15000, count: 1 },
      { method: "bank_transfer", label: "Transferência", amount: 5000, count: 1 },
      { method: "card", label: "Cartão (TPA / Multicaixa)", amount: 2500.5, count: 1 },
    ]);
  });

  it("faturas a vencer no período: sem as anuladas, com desconto e multa", () => {
    expect(
      invoicesDueTotal(
        [
          {
            amount: 10000,
            discount_amount: 1000,
            penalty_amount: 500,
            due_date: "2026-12-02",
            status: "open",
          },
          {
            amount: 8000,
            discount_amount: null,
            penalty_amount: null,
            due_date: "2026-12-03",
            status: "paid",
          },
          {
            amount: 9000,
            discount_amount: 0,
            penalty_amount: 0,
            due_date: "2026-12-02",
            status: "cancelled",
          },
          {
            amount: 7000,
            discount_amount: 0,
            penalty_amount: 0,
            due_date: "2026-12-04",
            status: "open",
          },
        ],
        period,
      ),
    ).toEqual({ total: 17500, count: 2 });
  });
});
