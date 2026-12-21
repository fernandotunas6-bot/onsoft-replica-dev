// Ensaio visual do botão «Preparar sem rede» no cabeçalho do painel do professor: o
// cabeçalho, o botão e o CSS reais, com uma ponte do Electron fingida (sem sessão nem
// pedidos autenticados). Grava capturas em docs/qa/preparar-sem-rede-2026-12-21/.
//   node scripts/qa/prepare-offline-header.mjs
//   CHROMIUM_PATH=/caminho/para/chrome node scripts/qa/prepare-offline-header.mjs
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { chromium } from "playwright";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const outDir = join(repoRoot, "docs/qa/preparar-sem-rede-2026-12-21");
const temporary = await mkdtemp(join(tmpdir(), "siga-prepare-qa-"));
let server;
let browser;

const routerShim = `
import React from "react";
export const Link = ({ children, to, search, ...rest }) => React.createElement("a", { href: to, ...rest }, children);
`;

// Sem Supabase: a pessoa da sessão é fixa.
const sessionShim = `export async function currentUserId() { return "prof-1"; }`;
const schoolShim = `export function readStoredActiveSchool() { return "school-a"; }`;
// As funções de servidor só correm ao tocar no botão; o ensaio não toca, e assim o Vite
// não arrasta o servidor do TanStack Start para o navegador.
const serverShim = `const offline = async () => { throw new Error("sem servidor no ensaio"); };
export const listPedagogicalWorkspace = offline;
export const listTeacherAttendanceSessions = offline;
export const getAttendanceCallSheet = offline;
export const getActivePassingValue = offline;
export const listAcademicCalendar = offline;`;
// O ano lectivo vem do contexto da escola, que fala com o servidor: aqui é fixo.
const settingsShim = `export function useSchoolSettings() { return { selectedYearId: "ano-2026" }; }`;
const serverModules = [
  "@/features/academic/server",
  "@/features/pedagogica/attendance-server",
  "@/features/academic/assessment-models",
  "@/features/academic/academic-calendar",
];

const main = `
import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PortalHeader } from "@/features/dashboard/portals/portal-ui";
import { PrepareOfflineButton } from "@/features/offline-sync/PrepareOfflineButton";
import "./fixture.css";

const prepared = new URLSearchParams(location.search).get("estado") === "pronto";
window.sigaDesktop = {
  runtime: "electron",
  version: "2.0.0",
  // A ponte real (preload) devolve o valor ou lança o erro do comando.
  async invoke(command) {
    if (command === "sync_status") {
      return { available: true, deviceId: "6f1c2b9e-1d2a-4c3b-9e8f-0a1b2c3d4e5f", outboxCount: 0 };
    }
    if (command === "sync_snapshot_get") {
      return prepared
        ? { value: JSON.stringify({ preparedAt: "2026-12-21T07:12:00.000Z", date: "2026-12-21", lessons: 5, sheets: 5, failed: 0, saved: 9 }), savedAt: "2026-12-21T07:12:00.000Z", expiresAt: "2026-12-28T07:12:00.000Z" }
        : null;
    }
    throw new Error("comando não usado neste ensaio");
  },
};

function App() {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <div className="min-h-screen bg-background text-foreground">
        <main className="mx-auto max-w-[1180px] p-4 sm:p-6">
          <PortalHeader
            eyebrow="Portal do Professor · 2026/2027"
            title="Bom dia, Professor Manuel"
            subtitle="No início de cada aula, toque «Estou na sala» e faça a chamada dos alunos."
            actions={
              <>
                <PrepareOfflineButton />
                <Button asChild size="sm" variant="outline" className="gap-1.5 text-xs font-medium">
                  <a href="/professor/presenca">
                    <QrCode className="size-3.5" /> Assinar presença (QR)
                  </a>
                </Button>
              </>
            }
          />
        </main>
      </div>
    </QueryClientProvider>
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
  await writeFile(join(temporary, "session-shim.ts"), sessionShim);
  await writeFile(join(temporary, "school-shim.ts"), schoolShim);
  await writeFile(join(temporary, "server-shim.ts"), serverShim);
  await writeFile(join(temporary, "settings-shim.ts"), settingsShim);
  await writeFile(
    join(temporary, "fixture.css"),
    `@import "${repoRoot}src/styles.css";\n@source "${repoRoot}src/features/dashboard/portals";\n@source "${repoRoot}src/features/offline-sync";\n@source "${repoRoot}src/components";\n@source "./main.tsx";`,
  );
  server = await createServer({
    configFile: false,
    root: temporary,
    logLevel: "error",
    plugins: [react(), tailwind()],
    resolve: {
      alias: [
        { find: "@tanstack/react-router", replacement: join(temporary, "router-shim.tsx") },
        { find: "@/lib/offline/outbox-session", replacement: join(temporary, "session-shim.ts") },
        { find: "@/features/auth/active-school", replacement: join(temporary, "school-shim.ts") },
        {
          find: "@/features/auth/use-school-settings",
          replacement: join(temporary, "settings-shim.ts"),
        },
        ...serverModules.map((find) => ({ find, replacement: join(temporary, "server-shim.ts") })),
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
  browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  const results = [];
  for (const [name, width, dark, state] of [
    ["1440", 1440, false, "novo"],
    ["1440-escuro-pronto", 1440, true, "pronto"],
    ["390", 390, false, "novo"],
    ["390-pronto", 390, false, "pronto"],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 360 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
        errors.push(`${response.status()} ${response.url()}`);
      }
    });
    await page.goto(`${origin}?estado=${state}`);
    if (dark) await page.evaluate(() => document.documentElement.classList.add("dark"));
    const label = state === "pronto" ? /Pronto sem rede/ : /Preparar sem rede/;
    const button = page.getByRole("button", { name: /Preparado às|Descarrega as aulas/ });
    await button.waitFor({ timeout: 15000 });
    await page.getByText(label).waitFor();
    const text = (await button.innerText()).trim();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    // O texto do botão não pode partir em duas linhas: tem a altura do botão ao lado (no
    // telemóvel os dois ficam mais altos por causa da área de toque).
    const neighbour = await page.getByRole("link", { name: /Assinar presença/ }).boundingBox();
    const own = await button.boundingBox();
    const wrapped = !own || !neighbour || own.height > neighbour.height + 1;
    await page.screenshot({
      path: join(outDir, `cabecalho-professor-${name}.png`),
      fullPage: true,
    });
    results.push({ name, width, dark, state, text, overflow, wrapped, errors });
    await page.close();
  }
  await writeFile(join(outDir, "results.json"), JSON.stringify(results, null, 2) + "\n");
  console.log(JSON.stringify(results, null, 2));
  if (results.some((r) => r.overflow || r.wrapped || r.errors.length)) process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  await rm(temporary, { recursive: true, force: true });
}
