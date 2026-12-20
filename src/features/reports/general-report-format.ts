import type { ReportPeriod, SeriesGranularity } from "./general-report";

/**
 * Textos de datas do relatório geral, sem passar por `Date` (datas civis da escola,
 * nada de fusos). Ficheiro à parte para a página não carregar o recharts só para
 * escrever uma data: o gráfico é carregado à parte.
 */

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** «1 dez 2026». */
export function civilDayLabel(day: string): string {
  const [year, month, date] = day.split("-");
  return `${Number(date)} ${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

/** «1 dez 2026 – 20 dez 2026», ou só o dia. */
export function periodLabel(period: ReportPeriod): string {
  return period.from === period.to
    ? civilDayLabel(period.from)
    : `${civilDayLabel(period.from)} – ${civilDayLabel(period.to)}`;
}

/** Eixo e dica do gráfico: «03/12» ou «dez 26»; por extenso, «3 dez 2026» ou «dez de 2026». */
export function seriesLabel(key: string, granularity: SeriesGranularity, long = false): string {
  const [year, month, day] = key.split("-");
  const monthName = MONTHS[Number(month) - 1] ?? month;
  if (granularity === "mes") {
    return long ? `${monthName} de ${year}` : `${monthName} ${year?.slice(2)}`;
  }
  return long ? `${Number(day)} ${monthName} ${year}` : `${day}/${month}`;
}
