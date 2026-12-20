// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", async () =>
  (await import("../routes/_harness")).reactRouterMock(),
);
// O gráfico (recharts) não interessa aqui: o teste lê os números e a tabela.
vi.mock("@/features/reports/GeneralReportChart", () => ({
  GeneralReportReceiptsChart: () => <div data-testid="grafico" />,
}));

import { GeneralReportView } from "@/features/reports/GeneralReportView";
import { compared, comparedRate, type GeneralReport } from "@/features/reports/general-report";

function report(overrides: Partial<GeneralReport> = {}): GeneralReport {
  return {
    period: { from: "2026-12-01", to: "2026-12-20" },
    previous: { from: "2026-11-11", to: "2026-11-30" },
    granularity: "dia",
    generatedAt: "2026-12-20T10:00:00.000Z",
    academicYear: null,
    secretaria: {
      applications: compared(12, 8),
      applicationsAccepted: compared(9, 6),
      enrollments: compared(15, 0),
      documentsRequested: compared(7, 7),
      documentsIssued: compared(5, 10),
    },
    academico: {
      lessons: compared(120, 110),
      attendanceRecords: compared(3000, 2800),
      attendanceRate: comparedRate(93.5, 91),
    },
    financeiro: {
      received: compared(450000, 300000),
      receipts: compared(30, 20),
      averageReceipt: compared(15000, 15000),
      invoicesDue: compared(600000, 580000),
      series: [
        { key: "2026-12-01", amount: 150000, count: 10 },
        { key: "2026-12-02", amount: 0, count: 0 },
        { key: "2026-12-03", amount: 300000, count: 20 },
      ],
      byMethod: [
        { method: "bank_transfer", label: "Transferência", amount: 300000, count: 20 },
        { method: "cash", label: "Numerário", amount: 150000, count: 10 },
      ],
    },
    comunicacao: { announcementsSent: compared(3, 1) },
    unavailable: [],
    ...overrides,
  };
}

afterEach(() => cleanup());

const noop = () => {};

describe("relatório geral no ecrã", () => {
  it("mostra os quatro indicadores com a variação em texto, não só em cor", () => {
    render(
      <GeneralReportView
        filter={{ preset: "mes" }}
        report={report()}
        loading={false}
        error={null}
        onChange={noop}
      />,
    );
    const tiles = within(screen.getByRole("region", { name: "Indicadores do período" }));
    expect(tiles.getByText("Recebido")).toBeTruthy();
    expect(tiles.getByText("+50 %")).toBeTruthy();
    // Matrículas: o período anterior foi zero — não há percentagem honesta.
    expect(tiles.getByText("Sem base de comparação")).toBeTruthy();
    // Taxa de presença compara-se em pontos percentuais.
    expect(tiles.getByText("93,5 %")).toBeTruthy();
    expect(tiles.getByText("+2,5 p.p.")).toBeTruthy();
    expect(tiles.getByText("-50 %")).toBeTruthy();
    expect(screen.getByText(/1 dez 2026 – 20 dez 2026/)).toBeTruthy();
    expect(screen.getByText(/comparado com 11 nov 2026 – 30 nov 2026/)).toBeTruthy();
  });

  it("dá a tabela dos valores do gráfico só com os dias que tiveram recibos", () => {
    render(
      <GeneralReportView
        filter={{ preset: "mes" }}
        report={report()}
        loading={false}
        error={null}
        onChange={noop}
      />,
    );
    expect(screen.getByText("Ver os valores em tabela")).toBeTruthy();
    expect(screen.getByText("1 dez 2026")).toBeTruthy();
    expect(screen.getByText("3 dez 2026")).toBeTruthy();
    expect(screen.queryByText("2 dez 2026")).toBeNull();
  });

  it("uma área que a base recusou aparece indisponível, nunca a zero", () => {
    render(
      <GeneralReportView
        filter={{ preset: "mes" }}
        report={report({ unavailable: ["financeiro"] })}
        loading={false}
        error={null}
        onChange={noop}
      />,
    );
    const tiles = within(screen.getByRole("region", { name: "Indicadores do período" }));
    expect(tiles.getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Não foi possível ler os recibos agora.").length).toBe(2);
    expect(screen.queryByTestId("grafico")).toBeNull();
  });

  it("os atalhos de período mudam o filtro e o personalizado só aplica datas válidas", () => {
    const onChange = vi.fn();
    const view = render(
      <GeneralReportView
        filter={{ preset: "mes" }}
        report={report()}
        loading={false}
        error={null}
        onChange={onChange}
      />,
    );
    const group = within(screen.getByRole("group", { name: "Período do relatório" }));
    expect(group.getByRole("button", { name: "Este mês" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    fireEvent.click(group.getByRole("button", { name: "Últimos 7 dias" }));
    expect(onChange).toHaveBeenLastCalledWith({ preset: "7dias" });

    view.rerender(
      <GeneralReportView
        filter={{ preset: "personalizado", from: "2026-12-01", to: "2026-12-20" }}
        report={report()}
        loading={false}
        error={null}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "2026-12-25" } });
    expect(screen.getByRole("alert").textContent).toMatch(/posterior/);
    expect((screen.getByRole("button", { name: "Aplicar" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(screen.getByLabelText("De"), { target: { value: "2026-12-05" } });
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onChange).toHaveBeenLastCalledWith({
      preset: "personalizado",
      from: "2026-12-05",
      to: "2026-12-20",
    });
  });

  it("um erro do servidor aparece com a mensagem dele", () => {
    render(
      <GeneralReportView
        filter={{ preset: "mes" }}
        report={undefined}
        loading={false}
        error="O relatório geral é só para a direcção da escola (Administrador)."
        onChange={noop}
      />,
    );
    expect(screen.getByText("Não foi possível abrir o relatório")).toBeTruthy();
    expect(screen.getByText(/só para a direcção/)).toBeTruthy();
  });
});
