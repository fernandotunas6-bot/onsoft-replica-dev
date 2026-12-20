// Ensaio visual do relatório geral: a vista e o CSS reais, dados fictícios, sem sessão
// nem pedidos autenticados. Grava capturas em docs/qa/relatorio-geral-2026-12-20/.
//   node scripts/qa/general-report.mjs
//   CHROMIUM_PATH=/caminho/para/chrome node scripts/qa/general-report.mjs
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "playwright";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const outDir = join(repoRoot, "docs/qa/relatorio-geral-2026-12-20");
const temporary = await mkdtemp(join(tmpdir(), "siga-report-qa-"));
let server;
let browser;

const routerShim = `
import React from "react";
export const Link = ({ children, to, search, ...rest }) => React.createElement("a", { href: to, ...rest }, children);
export const useRouterState = ({ select } = {}) => {
  const state = { location: { pathname: "/relatorios/geral", search: {}, href: "/relatorios/geral" } };
  return select ? select(state) : state;
};
export const useRouter = () => ({ navigate: () => {}, preloadRoute: () => {} });
export const useNavigate = () => () => {};
export const useSearch = () => ({});
export const useParams = () => ({});
`;

const main = `
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { GeneralReportView } from "@/features/reports/GeneralReportView";
import { compared, comparedRate, receiptSeries, receiptsByMethod } from "@/features/reports/general-report";
import "./fixture.css";

const period = { from: "2026-11-21", to: "2026-12-20" };
const previous = { from: "2026-10-22", to: "2026-11-20" };
const methods = ["cash", "bank_transfer", "card", "bank_transfer", "cash", "other"];
const rows = [];
let seed = 7;
const rand = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
for (let d = 0; d < 60; d += 1) {
  const day = new Date(Date.UTC(2026, 9, 22 + d)).toISOString().slice(0, 10);
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  if (weekday === 0) continue;
  const n = weekday === 6 ? 1 : 2 + Math.floor(rand() * 6);
  for (let i = 0; i < n; i += 1) {
    rows.push({ amount: 15000 + Math.round(rand() * 4) * 2500, paid_on: day, status: i === 3 && d % 9 === 0 ? "reversed" : "issued", payment_method: methods[Math.floor(rand() * methods.length)] });
  }
}
const report = {
  period, previous, granularity: "dia", generatedAt: "2026-12-20T10:00:00.000Z", academicYear: null,
  secretaria: {
    applications: compared(18, 11), applicationsAccepted: compared(14, 9), enrollments: compared(16, 0),
    documentsRequested: compared(23, 19), documentsIssued: compared(21, 24),
  },
  academico: { lessons: compared(412, 398), attendanceRecords: compared(11380, 10920), attendanceRate: comparedRate(93.4, 91.8) },
  financeiro: {
    received: compared(2870000, 2415000), receipts: compared(162, 141), averageReceipt: compared(17716.05, 17127.66),
    invoicesDue: compared(3450000, 3380000),
    series: receiptSeries(rows, period), byMethod: receiptsByMethod(rows, period),
  },
  comunicacao: { announcementsSent: compared(4, 6) },
  unavailable: [],
};
function App() {
  const [filter, setFilter] = useState({ preset: "30dias" });
  return (
    <div className="min-h-screen bg-background text-foreground">
      <main className="mx-auto max-w-[1180px] p-4 sm:p-6">
        <header className="mb-6">
          <p className="text-xs text-muted-foreground">Início › Relatórios</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Relatório geral</h1>
          <p className="text-sm text-muted-foreground">O que aconteceu na escola no período, área a área, comparado com o período anterior.</p>
        </header>
        <GeneralReportView filter={filter} report={report} loading={false} error={null} onChange={setFilter} />
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
`;

try {
  await symlink(
    await realpath(join(repoRoot, "node_modules")),
    join(temporary, "node_modules"),
    "dir",
  );
  await writeFile(
    join(temporary, "index.html"),
    '<html lang="pt"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/main.tsx"></script></body></html>',
  );
  await writeFile(join(temporary, "main.tsx"), main);
  await writeFile(join(temporary, "router-shim.tsx"), routerShim);
  await writeFile(
    join(temporary, "fixture.css"),
    `@import "${repoRoot}src/styles.css";\n@source "${repoRoot}src/features/reports";\n@source "${repoRoot}src/components";\n@source "./main.tsx";`,
  );
  server = await createServer({
    configFile: false,
    root: temporary,
    logLevel: "error",
    plugins: [react(), tailwind()],
    resolve: {
      alias: [
        { find: "@tanstack/react-router", replacement: join(temporary, "router-shim.tsx") },
        { find: "@", replacement: join(repoRoot, "src") },
      ],
    },
    server: {
      host: "127.0.0.1",
      port: 0,
      fs: { allow: [repoRoot, temporary, await realpath(join(repoRoot, "node_modules"))] },
    },
    publicDir: join(repoRoot, "public"),
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  await mkdir(outDir, { recursive: true });
  // CHROMIUM_PATH: um Chromium já instalado quando a versão do Playwright do projecto
  // não tem o seu próprio navegador descarregado.
  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  const results = [];
  for (const [name, width, dark] of [
    ["1440", 1440, false],
    ["1440-escuro", 1440, true],
    ["1024", 1024, false],
    ["390", 390, false],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // O ensaio não serve favicon: esse 404 não é da página.
    page.on("requestfailed", (request) => errors.push(`pedido falhado: ${request.url()}`));
    page.on("response", (response) => {
      if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
        errors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.goto(origin);
    if (dark) await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.getByRole("region", { name: "Indicadores do período" }).waitFor();
    await page.locator(".recharts-bar-rectangle").first().waitFor({ timeout: 15000 });
    // Os Panel só desenham o conteúdo quando entram no ecrã (LazyVisible): rolar até
    // ao fim, como quem lê, antes da captura de página inteira.
    for (let y = 0; y < 8000; y += 400) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      await page.waitForTimeout(60);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    await page.screenshot({ path: join(outDir, `relatorio-geral-${name}.png`), fullPage: true });
    results.push({ name, width, dark, overflow, errors });
    await page.close();
  }
  await writeFile(join(outDir, "results.json"), JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(results, null, 2));
  if (results.some((r) => r.overflow || r.errors.length)) process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  await rm(temporary, { recursive: true, force: true });
}
