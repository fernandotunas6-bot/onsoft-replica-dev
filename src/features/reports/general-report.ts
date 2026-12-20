import { addDaysIso, isoDate, parseIsoDate } from "@/features/calendar/dates";
import { invoiceNetTotal } from "@/features/finance/invoice-settlement";
import { paymentMethodLabel } from "@/features/finance/payment-method";

/**
 * Relatório geral: o que aconteceu na escola num período, área a área, comparado
 * com o período anterior do mesmo tamanho. Só leitura e só cálculo — as somas
 * vêm das mesmas tabelas que as páginas de cada área usam (recibos emitidos para
 * o recebido, a regra de assiduidade da pauta), sem estados novos.
 */

export const PERIOD_PRESETS = ["hoje", "7dias", "30dias", "mes", "ano", "personalizado"] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const PERIOD_PRESET_LABELS: Record<PeriodPreset, string> = {
  hoje: "Hoje",
  "7dias": "Últimos 7 dias",
  "30dias": "Últimos 30 dias",
  mes: "Este mês",
  ano: "Ano lectivo",
  personalizado: "Personalizado",
};

/** Um ano e um dia: o período anterior e o actual cabem em duas leituras de um ano. */
export const MAX_PERIOD_DAYS = 366;

export type ReportPeriod = { from: string; to: string };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string" || !ISO_DAY.test(value)) return false;
  const parsed = parseIsoDate(value);
  if (!parsed) return false;
  return isoDate(parsed.year, parsed.month, parsed.day) === addDaysIso(value, 0);
}

function dayNumber(value: string): number {
  const parsed = parseIsoDate(value);
  if (!parsed) return Number.NaN;
  return Date.UTC(parsed.year, parsed.month - 1, parsed.day) / 86_400_000;
}

/** Dias do período, contando o primeiro e o último. */
export function periodDays(period: ReportPeriod): number {
  return dayNumber(period.to) - dayNumber(period.from) + 1;
}

/** Recusa o que o servidor não deve ler: datas inválidas, invertidas ou períodos longos. */
export function validatePeriod(period: ReportPeriod): string | null {
  if (!isIsoDay(period.from) || !isIsoDay(period.to)) return "Datas inválidas.";
  if (period.from > period.to) return "A data inicial é posterior à final.";
  if (periodDays(period) > MAX_PERIOD_DAYS) {
    return `O período não pode passar de ${MAX_PERIOD_DAYS} dias.`;
  }
  return null;
}

/** O período imediatamente anterior, com o mesmo número de dias. */
export function previousPeriod(period: ReportPeriod): ReportPeriod {
  const days = periodDays(period);
  return { from: addDaysIso(period.from, -days), to: addDaysIso(period.from, -1) };
}

/**
 * As datas de cada atalho, no dia civil da escola (`today` em Luanda).
 * «Ano lectivo» vai do início do ano activo até hoje (ou ao fim, se já acabou);
 * sem ano activo, ou se ainda não começou, fica nos últimos 30 dias.
 */
export function resolvePeriod(
  preset: PeriodPreset,
  today: string,
  options: {
    academicYear?: { starts_on: string; ends_on: string } | null;
    custom?: Partial<ReportPeriod>;
  } = {},
): ReportPeriod {
  switch (preset) {
    case "hoje":
      return { from: today, to: today };
    case "7dias":
      return { from: addDaysIso(today, -6), to: today };
    case "mes":
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case "ano": {
      const year = options.academicYear;
      if (year && isIsoDay(year.starts_on) && year.starts_on <= today) {
        const to = isIsoDay(year.ends_on) && year.ends_on < today ? year.ends_on : today;
        const from =
          periodDays({ from: year.starts_on, to }) > MAX_PERIOD_DAYS
            ? addDaysIso(to, -(MAX_PERIOD_DAYS - 1))
            : year.starts_on;
        return { from, to };
      }
      return { from: addDaysIso(today, -29), to: today };
    }
    case "personalizado": {
      const custom = { from: options.custom?.from ?? "", to: options.custom?.to ?? "" };
      return validatePeriod(custom) === null ? custom : { from: addDaysIso(today, -29), to: today };
    }
    case "30dias":
    default:
      return { from: addDaysIso(today, -29), to: today };
  }
}

/**
 * Variação percentual face ao período anterior. Sem base (anterior a zero) não há
 * percentagem honesta: devolve `null` e o ecrã diz «sem comparação».
 */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

/** Linhas como vêm de `finance_receipts`. */
export type ReceiptRow = {
  amount: number | string | null;
  paid_on: string | null;
  status: string | null;
  payment_method: string | null;
};

export type ReceiptSummary = {
  total: number;
  count: number;
  average: number;
};

function inPeriod(day: string | null | undefined, period: ReportPeriod): day is string {
  const value = String(day ?? "").slice(0, 10);
  return value !== "" && value >= period.from && value <= period.to;
}

/** Recibos que contam como dinheiro recebido: os emitidos, nunca os estornados. */
function countsAsReceived(row: ReceiptRow): boolean {
  return row.status !== "reversed";
}

export function summariseReceipts(
  rows: readonly ReceiptRow[],
  period: ReportPeriod,
): ReceiptSummary {
  let total = 0;
  let count = 0;
  for (const row of rows) {
    if (!countsAsReceived(row) || !inPeriod(row.paid_on, period)) continue;
    total += Number(row.amount ?? 0) || 0;
    count += 1;
  }
  total = Math.round(total * 100) / 100;
  return { total, count, average: count ? Math.round((total / count) * 100) / 100 : 0 };
}

export type SeriesGranularity = "dia" | "mes";

/** Até dois meses, um ponto por dia; acima, um por mês (o gráfico continua legível). */
export function seriesGranularity(period: ReportPeriod): SeriesGranularity {
  return periodDays(period) <= 62 ? "dia" : "mes";
}

export type SeriesPoint = { key: string; amount: number; count: number };

/** Recebido ao longo do período, com zeros nos dias (ou meses) sem recibos. */
export function receiptSeries(rows: readonly ReceiptRow[], period: ReportPeriod): SeriesPoint[] {
  const granularity = seriesGranularity(period);
  const keyOf = (day: string) => (granularity === "dia" ? day : day.slice(0, 7));
  const points = new Map<string, SeriesPoint>();
  let day = period.from;
  while (day <= period.to) {
    const key = keyOf(day);
    if (!points.has(key)) points.set(key, { key, amount: 0, count: 0 });
    day = addDaysIso(day, 1);
  }
  for (const row of rows) {
    if (!countsAsReceived(row) || !inPeriod(row.paid_on, period)) continue;
    const point = points.get(keyOf(String(row.paid_on).slice(0, 10)));
    if (!point) continue;
    point.amount = Math.round((point.amount + (Number(row.amount ?? 0) || 0)) * 100) / 100;
    point.count += 1;
  }
  return [...points.values()];
}

export type MethodSlice = { method: string; label: string; amount: number; count: number };

/** Recebido por método de pagamento, do maior para o menor. */
export function receiptsByMethod(rows: readonly ReceiptRow[], period: ReportPeriod): MethodSlice[] {
  const slices = new Map<string, MethodSlice>();
  for (const row of rows) {
    if (!countsAsReceived(row) || !inPeriod(row.paid_on, period)) continue;
    const method = row.payment_method ?? "other";
    const slice = slices.get(method) ?? {
      method,
      label: paymentMethodLabel(method),
      amount: 0,
      count: 0,
    };
    slice.amount = Math.round((slice.amount + (Number(row.amount ?? 0) || 0)) * 100) / 100;
    slice.count += 1;
    slices.set(method, slice);
  }
  return [...slices.values()].sort((a, b) => b.amount - a.amount);
}

/** Linhas de `finance_invoices` com vencimento no período. */
export type InvoiceDueRow = {
  amount: number | string | null;
  discount_amount: number | string | null;
  penalty_amount: number | string | null;
  due_date: string | null;
  status: string | null;
};

/** Valor das faturas (não anuladas) que vencem no período, já com desconto e multa. */
export function invoicesDueTotal(rows: readonly InvoiceDueRow[], period: ReportPeriod) {
  let total = 0;
  let count = 0;
  for (const row of rows) {
    if (row.status === "cancelled" || !inPeriod(row.due_date, period)) continue;
    total += invoiceNetTotal(row) || 0;
    count += 1;
  }
  return { total: Math.round(total * 100) / 100, count };
}

/** A taxa da pauta: só a falta sem justificação penaliza (`computeAttendanceRate`). */
export function attendanceRate(favourable: number, registered: number): number | null {
  if (!registered) return null;
  return Math.round((favourable / registered) * 1000) / 10;
}

/** Um número do relatório: o do período, o do anterior e a variação. */
export type ComparedValue = { current: number; previous: number; change: number | null };

export function compared(current: number, previous: number): ComparedValue {
  return { current, previous, change: percentChange(current, previous) };
}

/** Variação em pontos percentuais (taxas), arredondada a uma casa. */
export function comparedRate(current: number | null, previous: number | null) {
  return {
    current,
    previous,
    change:
      current === null || previous === null ? null : Math.round((current - previous) * 10) / 10,
  };
}

export type GeneralReport = {
  period: ReportPeriod;
  previous: ReportPeriod;
  granularity: SeriesGranularity;
  generatedAt: string;
  /** Ano lectivo activo, para o atalho «Ano lectivo». */
  academicYear: { name: string; starts_on: string; ends_on: string } | null;
  secretaria: {
    applications: ComparedValue;
    applicationsAccepted: ComparedValue;
    enrollments: ComparedValue;
    documentsRequested: ComparedValue;
    documentsIssued: ComparedValue;
  };
  academico: {
    lessons: ComparedValue;
    attendanceRecords: ComparedValue;
    attendanceRate: { current: number | null; previous: number | null; change: number | null };
  };
  financeiro: {
    received: ComparedValue;
    receipts: ComparedValue;
    averageReceipt: ComparedValue;
    invoicesDue: ComparedValue;
    series: SeriesPoint[];
    byMethod: MethodSlice[];
  };
  comunicacao: {
    announcementsSent: ComparedValue;
  };
  /** Áreas que a base não deixou ler; o ecrã mostra-as como indisponíveis, não a zero. */
  unavailable: Array<"secretaria" | "academico" | "financeiro" | "comunicacao">;
};
