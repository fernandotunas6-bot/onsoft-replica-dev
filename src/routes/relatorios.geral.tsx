import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { z } from "zod";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { moduleIcons } from "@/lib/app-icons";
import { PERIOD_PRESETS } from "@/features/reports/general-report";
import { getGeneralReport } from "@/features/reports/server";
import { GeneralReportView, type GeneralReportFilter } from "@/features/reports/GeneralReportView";

/**
 * Relatório geral: a escola toda num período, área a área, comparada com o período
 * anterior. Só para o Administrador (`access-policy` e o servidor). O período fica
 * no endereço, para o relatório se poder guardar ou enviar com o mesmo filtro.
 */
const searchSchema = z.object({
  periodo: z.enum(PERIOD_PRESETS).catch("30dias").default("30dias"),
  de: z.string().max(10).optional().catch(undefined),
  ate: z.string().max(10).optional().catch(undefined),
});

export const Route = createFileRoute("/relatorios/geral")({
  validateSearch: (search: Record<string, unknown>) => searchSchema.parse(search),
  head: () => ({
    meta: [
      { title: "Relatório geral · SIGA" },
      {
        name: "description",
        content:
          "Matrículas, presenças, documentos, recebimentos e comunicados da escola num período, comparados com o período anterior.",
      },
    ],
  }),
  component: RelatorioGeral,
});

function RelatorioGeral() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/relatorios/geral" });
  const filter: GeneralReportFilter = {
    preset: search.periodo,
    ...(search.periodo === "personalizado" ? { from: search.de, to: search.ate } : {}),
  };
  const query = useQuery({
    queryKey: ["reports", "general", filter.preset, filter.from ?? "", filter.to ?? ""],
    queryFn: () => getGeneralReport({ data: filter }),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          group="Relatórios"
          title="Relatório geral"
          description="O que aconteceu na escola no período, área a área, comparado com o período anterior."
          icon={moduleIcons.generalReport}
          actions={
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw
                aria-hidden
                className={
                  query.isFetching ? "size-4 animate-spin motion-reduce:animate-none" : "size-4"
                }
              />
              {query.isFetching ? "A actualizar…" : "Actualizar"}
            </Button>
          }
        />
        <GeneralReportView
          filter={filter}
          report={query.data}
          loading={query.isLoading}
          error={query.error ? (query.error as Error).message : null}
          onChange={(next) =>
            void navigate({
              search: {
                periodo: next.preset,
                ...(next.preset === "personalizado" ? { de: next.from, ate: next.to } : {}),
              },
              replace: true,
            })
          }
        />
      </div>
    </AppShell>
  );
}
