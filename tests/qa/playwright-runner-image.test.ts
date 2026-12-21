import { readdirSync, readFileSync } from "node:fs";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";

/**
 * O Playwright de Node só descarrega browsers para os sistemas que conhece. Em
 * Dezembro de 2026 o `ubuntu-latest` do GitHub passou a Ubuntu 26.04 e o
 * Playwright 1.55.1 da raiz começou a falhar ao instalar o Chromium
 * («Playwright does not support chromium on ubuntu26.04-x64»): o smoke E2E do
 * ecossistema ficou vermelho em cada publicação, sem nenhuma alteração no código.
 *
 * Regra: um job que instala browsers com o Playwright de Node corre numa imagem
 * fixa. Mudar de imagem é uma decisão tomada com a versão do Playwright à frente.
 * O Playwright de Python (requirements-dev.txt) tem a sua própria versão e não
 * entra nesta regra.
 */

const WORKFLOWS_DIR = ".github/workflows";
const NODE_PLAYWRIGHT_INSTALL =
  /\b(?:npx|bunx|npm\s+exec|node_modules\/\.bin\/)\s*playwright\s+install\b/;

type Step = { run?: string };
type Job = { "runs-on"?: unknown; steps?: Step[] };
type Workflow = { jobs?: Record<string, Job> };

const rootPlaywright = (
  JSON.parse(readFileSync("package.json", "utf8")) as {
    devDependencies?: Record<string, string>;
    dependencies?: Record<string, string>;
  }
).devDependencies?.["@playwright/test"];

const jobsInstallingNodePlaywright = readdirSync(WORKFLOWS_DIR)
  .filter((file) => /\.ya?ml$/.test(file))
  .flatMap((file) => {
    const workflow = load(readFileSync(`${WORKFLOWS_DIR}/${file}`, "utf8")) as Workflow;
    return Object.entries(workflow.jobs ?? {})
      .filter(([, job]) =>
        (job.steps ?? []).some((step) => NODE_PLAYWRIGHT_INSTALL.test(step.run ?? "")),
      )
      .map(([id, job]) => ({ where: `${file}:${id}`, runsOn: job["runs-on"] }));
  });

describe("imagem dos jobs que instalam o Playwright de Node", () => {
  it("encontra os jobs que dependem do Playwright da raiz", () => {
    // Se a detecção deixar de os ver, as regras abaixo passam sem verificar nada.
    expect(jobsInstallingNodePlaywright.map((job) => job.where)).toEqual(
      expect.arrayContaining([
        "ci.yml:ecosystem-e2e",
        "crud-staging-readonly.yml:tenant-isolation",
      ]),
    );
  });

  it("nunca correm numa imagem móvel como ubuntu-latest", () => {
    const moving = jobsInstallingNodePlaywright.filter(
      (job) => typeof job.runsOn !== "string" || !/^ubuntu-\d{2}\.04$/.test(job.runsOn),
    );
    expect(moving).toEqual([]);
  });

  it("com o Playwright 1.55 não usam o Ubuntu 26.04, para o qual não há Chromium", () => {
    expect(rootPlaywright).toBeDefined();
    if (!/^\D*1\.55\./.test(rootPlaywright ?? "")) return;
    expect(jobsInstallingNodePlaywright.filter((job) => job.runsOn === "ubuntu-26.04")).toEqual([]);
  });
});
