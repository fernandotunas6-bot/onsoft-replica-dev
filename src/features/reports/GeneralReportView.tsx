import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useState,
  type ElementType,
  type ReactNode,
} from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { IconChip } from "@/components/ui/icon-chip";
import { Panel } from "@/components/layout/PageHeader";
import { moduleIcons } from "@/lib/app-icons";
import { kwanza } from "@/lib/currency";
import { cn } from "@/lib/utils";
import {
  PERIOD_PRESETS,
  PERIOD_PRESET_LABELS,
  validatePeriod,
  type ComparedValue,
  type GeneralReport,
  type PeriodPreset,
} from "./general-report";
import { periodLabel, seriesLabel } from "./general-report-format";

const GeneralReportReceiptsChart = lazy(() =>
  import("./GeneralReportChart").then((module) => ({
    default: module.GeneralReportReceiptsChart,
  })),
);

export type GeneralReportFilter = { preset: PeriodPreset; from?: string; to?: string };

const integer = (value: number) => value.toLocaleString("pt-PT");
const percent = (value: number) =>
  `${value.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} %`;

type Format = (value: number) => string;

/** A variação, em texto e ícone (nunca só cor): neutra, porque subir nem sempre é bom. */
export function ChangeNote({
  change,
  unit = "%",
  previousText,
}: {
  change: number | null;
  unit?: "%" | "p.p.";
  previousText: string;
}) {
  if (change === null) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Minus aria-hidden className="size-3.5" />
        Sem base de comparação
      </span>
    );
  }
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  const signed = `${change > 0 ? "+" : ""}${change.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}`;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      <Icon aria-hidden className="size-3.5 text-foreground" />
      <span className="font-medium text-foreground tabular-nums">
        {signed} {unit}
      </span>
      <span>face ao período anterior ({previousText})</span>
    </span>
  );
}

function StatTile({
  label,
  icon,
  value,
  note,
  to,
  search,
}: {
  label: string;
  icon: ElementType;
  value: string;
  note: ReactNode;
  to?: string;
  search?: Record<string, string>;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">{label}</p>
        <IconChip icon={icon} size="sm" tone="primary" label={label} />
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{value}</p>
      <div className="mt-1.5">{note}</div>
    </>
  );
  return to ? (
    <Link
      to={to}
      {...(search ? { search } : {})}
      className="surface-card block p-4 transition-[border-color,box-shadow] duration-150 ease-out hover:border-primary/40 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
    >
      {body}
    </Link>
  ) : (
    <div className="surface-card p-4">{body}</div>
  );
}

function PeriodFilter({
  filter,
  report,
  onChange,
}: {
  filter: GeneralReportFilter;
  report: GeneralReport | undefined;
  onChange: (next: GeneralReportFilter) => void;
}) {
  const fromId = useId();
  const toId = useId();
  const [from, setFrom] = useState(filter.from ?? report?.period.from ?? "");
  const [to, setTo] = useState(filter.to ?? report?.period.to ?? "");
  useEffect(() => {
    if (filter.preset !== "personalizado" && report) {
      setFrom(report.period.from);
      setTo(report.period.to);
    }
  }, [filter.preset, report]);
  const customError = filter.preset === "personalizado" ? validatePeriod({ from, to }) : null;

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label="Período do relatório"
        className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/70 bg-muted/30 p-1.5"
      >
        {PERIOD_PRESETS.map((preset) => (
          <Button
            key={preset}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={filter.preset === preset}
            onClick={() => onChange(preset === "personalizado" ? { preset, from, to } : { preset })}
            className={cn(
              "h-9 rounded-md px-3 text-sm",
              filter.preset === preset
                ? "bg-card font-semibold text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {PERIOD_PRESET_LABELS[preset]}
          </Button>
        ))}
      </div>
      {filter.preset === "personalizado" ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!customError) onChange({ preset: "personalizado", from, to });
          }}
        >
          <div className="space-y-1">
            <label htmlFor={fromId} className="text-xs font-medium text-muted-foreground">
              De
            </label>
            <Input
              id={fromId}
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="w-[170px]"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={toId} className="text-xs font-medium text-muted-foreground">
              Até
            </label>
            <Input
              id={toId}
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="w-[170px]"
            />
          </div>
          <Button type="submit" size="sm" className="h-9" disabled={Boolean(customError)}>
            Aplicar
          </Button>
          {customError && from && to ? (
            <p role="alert" className="w-full text-xs text-destructive-strong">
              {customError}
            </p>
          ) : null}
        </form>
      ) : null}
      {report ? (
        <p className="text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{periodLabel(report.period)}</span> ·
          comparado com {periodLabel(report.previous)}
        </p>
      ) : null}
    </div>
  );
}

type AreaKey = GeneralReport["unavailable"][number];

function AreaRows({
  rows,
}: {
  rows: Array<{ label: string; value: ComparedValue; format: Format }>;
}) {
  return (
    <table className="w-full text-sm">
      <thead className="sr-only">
        <tr>
          <th scope="col">Indicador</th>
          <th scope="col">No período</th>
          <th scope="col">Período anterior</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border/60">
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row" className="py-2 pr-3 text-left font-normal text-muted-foreground">
              {row.label}
            </th>
            <td className="py-2 text-right font-semibold whitespace-nowrap tabular-nums">
              {row.format(row.value.current)}
            </td>
            <td className="hidden py-2 pl-4 text-right text-xs whitespace-nowrap text-muted-foreground tabular-nums sm:table-cell">
              antes {row.format(row.value.previous)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AreaPanel({
  title,
  icon,
  area,
  unavailable,
  link,
  children,
}: {
  title: string;
  icon: ElementType;
  area: AreaKey;
  unavailable: readonly AreaKey[];
  link?: { to: string; label: string; search?: Record<string, string> };
  children: ReactNode;
}) {
  return (
    <Panel
      title={title}
      icon={icon}
      action={
        link ? (
          <Button asChild size="sm" variant="link" className="h-auto px-0">
            <Link to={link.to} {...(link.search ? { search: link.search } : {})}>
              {link.label}
            </Link>
          </Button>
        ) : undefined
      }
    >
      {unavailable.includes(area) ? (
        <p className="text-sm text-muted-foreground">
          Não foi possível ler estes dados agora. Os números não estão a zero: tente actualizar
          dentro de momentos.
        </p>
      ) : (
        children
      )}
    </Panel>
  );
}

function MethodList({ report }: { report: GeneralReport }) {
  const slices = report.financeiro.byMethod;
  const total = slices.reduce((sum, slice) => sum + slice.amount, 0);
  if (!slices.length) {
    return <p className="text-sm text-muted-foreground">Sem recibos emitidos no período.</p>;
  }
  return (
    <ul className="space-y-3">
      {slices.map((slice) => {
        const share = total ? (slice.amount / total) * 100 : 0;
        return (
          <li key={slice.method}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-foreground">{slice.label}</span>
              <span className="tabular-nums">
                <span className="font-semibold">{kwanza(slice.amount)}</span>
                <span className="ml-2 text-xs text-muted-foreground">{percent(share)}</span>
              </span>
            </div>
            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
              <div
                className="h-full rounded-full"
                style={{ width: `${Math.max(share, 1)}%`, background: "var(--chart-1)" }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function SeriesTable({ report }: { report: GeneralReport }) {
  const withValues = report.financeiro.series.filter((point) => point.count > 0);
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">
        Ver os valores em tabela
      </summary>
      {withValues.length ? (
        <table className="mt-2 w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="py-1 text-left font-medium">
                {report.granularity === "mes" ? "Mês" : "Dia"}
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Recibos
              </th>
              <th scope="col" className="py-1 text-right font-medium">
                Recebido
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {withValues.map((point) => (
              <tr key={point.key}>
                <td className="py-1.5">{seriesLabel(point.key, report.granularity, true)}</td>
                <td className="py-1.5 text-right tabular-nums">{integer(point.count)}</td>
                <td className="py-1.5 text-right tabular-nums">{kwanza(point.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">Sem recibos emitidos no período.</p>
      )}
    </details>
  );
}

export function GeneralReportView({
  filter,
  report,
  loading,
  error,
  onChange,
}: {
  filter: GeneralReportFilter;
  report: GeneralReport | undefined;
  loading: boolean;
  error: string | null;
  onChange: (next: GeneralReportFilter) => void;
}) {
  const unavailable = report?.unavailable ?? [];
  const dash = "—";
  const finance = report?.financeiro;
  const secretaria = report?.secretaria;
  const academico = report?.academico;

  return (
    <div className="space-y-6">
      <PeriodFilter filter={filter} report={report} onChange={onChange} />

      {error ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" />
          <AlertTitle>Não foi possível abrir o relatório</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading && !report ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-[124px] rounded-xl" />
          ))}
        </div>
      ) : report ? (
        <section
          aria-label="Indicadores do período"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <StatTile
            label="Recebido"
            icon={moduleIcons.receipts}
            to="/faturas"
            value={
              unavailable.includes("financeiro") || !finance
                ? dash
                : kwanza(finance.received.current)
            }
            note={
              finance && !unavailable.includes("financeiro") ? (
                <ChangeNote
                  change={finance.received.change}
                  previousText={kwanza(finance.received.previous)}
                />
              ) : null
            }
          />
          <StatTile
            label="Novas matrículas"
            icon={moduleIcons.enrollment}
            to="/alunos"
            value={
              unavailable.includes("secretaria") || !secretaria
                ? dash
                : integer(secretaria.enrollments.current)
            }
            note={
              secretaria && !unavailable.includes("secretaria") ? (
                <ChangeNote
                  change={secretaria.enrollments.change}
                  previousText={integer(secretaria.enrollments.previous)}
                />
              ) : null
            }
          />
          <StatTile
            label="Taxa de presença"
            icon={moduleIcons.attendance}
            to="/pedagogica"
            search={{ tab: "presencas" }}
            value={
              unavailable.includes("academico") || academico?.attendanceRate.current == null
                ? dash
                : percent(academico.attendanceRate.current)
            }
            note={
              academico && !unavailable.includes("academico") ? (
                <ChangeNote
                  change={academico.attendanceRate.change}
                  unit="p.p."
                  previousText={
                    academico.attendanceRate.previous == null
                      ? "sem registos"
                      : percent(academico.attendanceRate.previous)
                  }
                />
              ) : null
            }
          />
          <StatTile
            label="Documentos emitidos"
            icon={moduleIcons.documents}
            to="/documentos"
            value={
              unavailable.includes("secretaria") || !secretaria
                ? dash
                : integer(secretaria.documentsIssued.current)
            }
            note={
              secretaria && !unavailable.includes("secretaria") ? (
                <ChangeNote
                  change={secretaria.documentsIssued.change}
                  previousText={integer(secretaria.documentsIssued.previous)}
                />
              ) : null
            }
          />
        </section>
      ) : null}

      {report ? (
        <>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Panel
                title="Recebido no período"
                description={
                  report.granularity === "mes"
                    ? "Por mês, recibos emitidos"
                    : "Por dia, recibos emitidos"
                }
                icon={moduleIcons.financialReports}
              >
                {unavailable.includes("financeiro") ? (
                  <p className="text-sm text-muted-foreground">
                    Não foi possível ler os recibos agora.
                  </p>
                ) : (
                  <>
                    <Suspense fallback={<Skeleton className="h-[260px] rounded-lg" />}>
                      <GeneralReportReceiptsChart
                        series={report.financeiro.series}
                        granularity={report.granularity}
                      />
                    </Suspense>
                    <SeriesTable report={report} />
                  </>
                )}
              </Panel>
            </div>
            <Panel
              title="Recebido por método"
              description="Do maior para o menor"
              icon={moduleIcons.finance}
            >
              {unavailable.includes("financeiro") ? (
                <p className="text-sm text-muted-foreground">
                  Não foi possível ler os recibos agora.
                </p>
              ) : (
                <MethodList report={report} />
              )}
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <AreaPanel
              title="Secretaria"
              icon={moduleIcons.students}
              area="secretaria"
              unavailable={unavailable}
              link={{ to: "/alunos", label: "Abrir alunos" }}
            >
              <AreaRows
                rows={[
                  {
                    label: "Candidaturas recebidas",
                    value: report.secretaria.applications,
                    format: integer,
                  },
                  {
                    label: "Candidaturas aceites",
                    value: report.secretaria.applicationsAccepted,
                    format: integer,
                  },
                  {
                    label: "Novas matrículas",
                    value: report.secretaria.enrollments,
                    format: integer,
                  },
                  {
                    label: "Documentos pedidos",
                    value: report.secretaria.documentsRequested,
                    format: integer,
                  },
                  {
                    label: "Documentos emitidos",
                    value: report.secretaria.documentsIssued,
                    format: integer,
                  },
                ]}
              />
            </AreaPanel>
            <AreaPanel
              title="Académico"
              icon={moduleIcons.pedagogy}
              area="academico"
              unavailable={unavailable}
              link={{ to: "/pedagogica", label: "Abrir presenças", search: { tab: "presencas" } }}
            >
              <AreaRows
                rows={[
                  {
                    label: "Chamadas concluídas",
                    value: report.academico.lessons,
                    format: integer,
                  },
                  {
                    label: "Presenças registadas",
                    value: report.academico.attendanceRecords,
                    format: integer,
                  },
                ]}
              />
              <p className="mt-3 text-xs text-muted-foreground">
                A taxa de presença usa a regra da pauta: só a falta sem justificação conta contra o
                aluno.
              </p>
            </AreaPanel>
            <AreaPanel
              title="Financeiro"
              icon={moduleIcons.finance}
              area="financeiro"
              unavailable={unavailable}
              link={{ to: "/relatorios/financeiros", label: "Relatórios financeiros" }}
            >
              <AreaRows
                rows={[
                  { label: "Recebido", value: report.financeiro.received, format: kwanza },
                  { label: "Recibos emitidos", value: report.financeiro.receipts, format: integer },
                  {
                    label: "Valor médio por recibo",
                    value: report.financeiro.averageReceipt,
                    format: kwanza,
                  },
                  {
                    label: "Faturas com vencimento no período",
                    value: report.financeiro.invoicesDue,
                    format: kwanza,
                  },
                ]}
              />
              <p className="mt-3 text-xs text-muted-foreground">
                O recebido soma os recibos emitidos (os estornados não contam). Um recibo pode pagar
                faturas de outros meses.
              </p>
            </AreaPanel>
            <AreaPanel
              title="Comunicação"
              icon={moduleIcons.communications}
              area="comunicacao"
              unavailable={unavailable}
              link={{ to: "/comunicacoes", label: "Abrir comunicações" }}
            >
              <AreaRows
                rows={[
                  {
                    label: "Comunicados enviados",
                    value: report.comunicacao.announcementsSent,
                    format: integer,
                  },
                ]}
              />
            </AreaPanel>
          </div>
        </>
      ) : null}
    </div>
  );
}
