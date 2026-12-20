import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { kwanza } from "@/lib/currency";
import type { SeriesGranularity, SeriesPoint } from "./general-report";
import { seriesLabel } from "./general-report-format";

/**
 * Recebido ao longo do período: uma série, uma cor (`--chart-1`, validada contra
 * o fundo claro e o escuro), sem legenda. Dica por barra com a data, o valor e o
 * número de recibos; a tabela com os mesmos valores fica ao lado, na página.
 */

function compactKwanza(value: number): string {
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toLocaleString("pt-PT", { maximumFractionDigits: 1 })} M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toLocaleString("pt-PT", { maximumFractionDigits: 0 })} mil`;
  }
  return value.toLocaleString("pt-PT");
}

type TooltipPayload = { payload?: SeriesPoint };

function ReceiptTooltip({
  active,
  payload,
  granularity,
}: {
  active?: boolean;
  payload?: TooltipPayload[];
  granularity: SeriesGranularity;
}) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-sm">
      <p className="font-medium">{seriesLabel(point.key, granularity, true)}</p>
      <p className="mt-0.5 tabular-nums">{kwanza(point.amount)}</p>
      <p className="text-muted-foreground">
        {point.count === 1 ? "1 recibo" : `${point.count.toLocaleString("pt-PT")} recibos`}
      </p>
    </div>
  );
}

export function GeneralReportReceiptsChart({
  series,
  granularity,
}: {
  series: SeriesPoint[];
  granularity: SeriesGranularity;
}) {
  return (
    <div className="h-[260px]" role="img" aria-label="Gráfico do recebido no período">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={series}
          margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          barCategoryGap={2}
        >
          <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.6} />
          <XAxis
            dataKey="key"
            tickFormatter={(key: string) => seriesLabel(key, granularity)}
            tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
            axisLine={false}
            tickLine={false}
            minTickGap={16}
          />
          <YAxis
            tickFormatter={compactKwanza}
            tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
            axisLine={false}
            tickLine={false}
            width={56}
          />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.5 }}
            content={<ReceiptTooltip granularity={granularity} />}
          />
          <Bar
            dataKey="amount"
            name="Recebido"
            fill="var(--chart-1)"
            radius={[4, 4, 0, 0]}
            maxBarSize={28}
            isAnimationActive={false}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
