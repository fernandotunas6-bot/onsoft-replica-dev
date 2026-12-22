#!/usr/bin/env node
/**
 * Deploy Unificado do Ecossistema SIGA Plus para Cloudflare.
 *
 * Orquestra o build e deploy de:
 * 1. DOC    (painel/docs)  → Cloudflare Pages (siga-docs.pages.dev)
 * 2. WEB    (painel/web)   → Cloudflare Pages (siga-web.pages.dev)
 * 3. ADMIN  (painel/admin) → Cloudflare Pages (siga-admin.pages.dev)
 * 4. PAYFLOW (painel/payflow) → Cloudflare Workers (payflow.portal-siga.com) + D1 siga-payflow
 * 5. SIGA   (raiz)         → Cloudflare Workers (portal-siga.com)
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PAYFLOW_D1_DATABASE_NAME,
  applyPayflowProductionBindings,
} from "./siga/payflow-bindings.mjs";
import { buildEnvWithoutSecrets } from "./siga/build-env.mjs";
import {
  adminBundleHasSupabaseUrl,
  assertAdminSupabaseEnv,
  resolveAdminSupabaseEnv,
} from "./siga/admin-build-env.mjs";
import {
  assertWranglerLoginAllowed,
  selectDeployApps,
  usesWranglerLogin,
} from "./siga/deploy-apps.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Falhar antes de builds, secrets ou publicação de qualquer app incompatível.
execSync("node scripts/siga/check-release-contracts.mjs", { cwd: root, stdio: "inherit" });

// Carregar variáveis de ambiente do .env da raiz
const envFile = path.resolve(root, ".env");
const envVars = {};
if (fs.existsSync(envFile)) {
  const lines = fs.readFileSync(envFile, "utf-8").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      const idx = trimmed.indexOf("=");
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim();
        envVars[key] = val;
      }
    }
  }
}

const mergedEnv = {
  ...process.env,
  ...envVars,
  // Sem isto, `vite build`/`next build` em painel/web|admin|docs caem de volta
  // para o `.env.local` de cada app (localhost:xxxx, só para dev) — o valor
  // fica embutido no bundle estático e QUALQUER chamada entre apps em
  // produção (signup, links cruzados) tenta falar com localhost do visitante
  // e falha em silêncio. Mesmo padrão já aplicado em deploy-cf.mjs (SIGA).
  VITE_WEB_URL: envVars["VITE_WEB_URL"] || process.env.VITE_WEB_URL || "https://siga-web.pages.dev",
  VITE_ADMIN_URL:
    envVars["VITE_ADMIN_URL"] || process.env.VITE_ADMIN_URL || "https://siga-admin.pages.dev",
  VITE_DOCS_URL:
    envVars["VITE_DOCS_URL"] || process.env.VITE_DOCS_URL || "https://siga-docs.pages.dev",
  VITE_SIGA_URL: envVars["VITE_SIGA_URL"] || process.env.VITE_SIGA_URL || "https://portal-siga.com",
  VITE_PAYFLOW_URL:
    envVars["VITE_PAYFLOW_URL"] ||
    process.env.VITE_PAYFLOW_URL ||
    "https://payflow.portal-siga.com",
  // ADMIN (Next.js) lê NEXT_PUBLIC_*, não VITE_* — mesma lacuna, prefixo diferente.
  NEXT_PUBLIC_WEB_URL:
    envVars["NEXT_PUBLIC_WEB_URL"] ||
    process.env.NEXT_PUBLIC_WEB_URL ||
    "https://siga-web.pages.dev",
  NEXT_PUBLIC_ADMIN_URL:
    envVars["NEXT_PUBLIC_ADMIN_URL"] ||
    process.env.NEXT_PUBLIC_ADMIN_URL ||
    "https://siga-admin.pages.dev",
  NEXT_PUBLIC_DOCS_URL:
    envVars["NEXT_PUBLIC_DOCS_URL"] ||
    process.env.NEXT_PUBLIC_DOCS_URL ||
    "https://siga-docs.pages.dev",
  NEXT_PUBLIC_SIGA_URL:
    envVars["NEXT_PUBLIC_SIGA_URL"] ||
    process.env.NEXT_PUBLIC_SIGA_URL ||
    "https://portal-siga.com",
  NEXT_PUBLIC_PAYFLOW_URL:
    envVars["NEXT_PUBLIC_PAYFLOW_URL"] ||
    process.env.NEXT_PUBLIC_PAYFLOW_URL ||
    "https://payflow.portal-siga.com",
};

// Os builds correm código de centenas de dependências e não precisam de segredos; só o
// `wrangler` os recebe (análise 22, P2-2; scripts/siga/build-env.mjs).
const buildEnv = buildEnvWithoutSecrets(mergedEnv);

const selectedApps = selectDeployApps(process.env.SIGA_DEPLOY_APPS ?? envVars["SIGA_DEPLOY_APPS"]);
assertWranglerLoginAllowed({ ...envVars, ...process.env });
if (usesWranglerLogin({ ...envVars, ...process.env })) {
  // Sem token no ambiente o wrangler usa a sessão de `npx wrangler login`.
  delete mergedEnv.CLOUDFLARE_API_TOKEN;
  console.log("==> Autenticação: sessão do `wrangler login` (sem API token).");
}

function runStep(app, title, fn) {
  if (!selectedApps.has(app)) {
    console.log(`\n⏭  ${title}: não pedido (SIGA_DEPLOY_APPS).`);
    return;
  }
  console.log(`\n======================================================`);
  console.log(`🚀 ${title}`);
  console.log(`======================================================\n`);
  const start = Date.now();
  fn();
  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log(`\n✅ Concluído em ${elapsed}s`);
}

console.log("=== INICIANDO DEPLOY COMPLETO DO ECOSSISTEMA SIGA PLUS ===");

// 1. DOC (painel/docs)
runStep("docs", "Deploy DOC (painel/docs → siga-docs.pages.dev)", () => {
  const docsDir = path.resolve(root, "painel/docs");
  console.log("==> Building DOC (VitePress)...");
  execSync("npm run build", { cwd: docsDir, stdio: "inherit", env: buildEnv });
  console.log("==> Deploying DOC to Cloudflare Pages...");
  execSync(
    "npx wrangler pages deploy .vitepress/dist --project-name siga-docs --branch main --commit-dirty=true",
    {
      cwd: docsDir,
      stdio: "inherit",
      env: mergedEnv,
    },
  );
});

// 2. WEB (painel/web)
runStep("web", "Deploy WEB (painel/web → siga-web.pages.dev)", () => {
  const webDir = path.resolve(root, "painel/web");
  console.log("==> Building WEB (Vite SPA)...");
  execSync("npm run build", { cwd: webDir, stdio: "inherit", env: buildEnv });
  console.log("==> Deploying WEB to Cloudflare Pages...");
  execSync(
    "npx wrangler pages deploy dist --project-name siga-web --branch main --commit-dirty=true",
    {
      cwd: webDir,
      stdio: "inherit",
      env: mergedEnv,
    },
  );
});

// 3. ADMIN (painel/admin)
runStep("admin", "Deploy ADMIN (painel/admin → siga-admin.pages.dev)", () => {
  const adminDir = path.resolve(root, "painel/admin");
  // O ADMIN lê o Supabase de NEXT_PUBLIC_*, embutido no build. Sem isto saía «Supabase em
  // falta» na produção (análise 23, P1-1). Valores públicos; a chave é validada como publicável.
  const adminSupabaseEnv = resolveAdminSupabaseEnv(envVars, process.env);
  assertAdminSupabaseEnv(adminSupabaseEnv);
  console.log("==> Building ADMIN (Next.js Static Export)...");
  execSync("npm run build", {
    cwd: adminDir,
    stdio: "inherit",
    env: { ...buildEnv, ...adminSupabaseEnv },
  });
  if (
    !adminBundleHasSupabaseUrl(
      path.resolve(adminDir, "out"),
      adminSupabaseEnv.NEXT_PUBLIC_SUPABASE_URL,
    )
  ) {
    throw new Error(
      "ADMIN: o build terminou mas o endereço do Supabase não está no bundle (out/). Não se publica.",
    );
  }
  console.log("==> Deploying ADMIN to Cloudflare Pages...");
  execSync(
    "npx wrangler pages deploy out --project-name siga-admin --branch main --commit-dirty=true",
    {
      cwd: adminDir,
      stdio: "inherit",
      env: mergedEnv,
    },
  );
});

// 4. PAYFLOW (painel/payflow)
runStep("payflow", "Deploy PAYFLOW (painel/payflow → payflow.portal-siga.com)", () => {
  const payflowDir = path.resolve(root, "painel/payflow");
  console.log("==> Building PAYFLOW (vinext)...");
  execSync("npm run build", { cwd: payflowDir, stdio: "inherit", env: buildEnv });
  console.log("==> Deploying PAYFLOW to Cloudflare Workers...");
  const serverDir = path.resolve(payflowDir, "dist/server");
  const wranglerDist = path.resolve(serverDir, "wrangler.json");
  if (!fs.existsSync(wranglerDist)) {
    throw new Error(`PayFlow: ${wranglerDist} não existe; o build falhou?`);
  }
  // Ligações de produção: D1 `siga-payflow` obrigatória, R2 só com
  // PAYFLOW_R2_BUCKET. Antes eram apagadas aqui e o PayFlow corria sem base.
  const cfg = applyPayflowProductionBindings(JSON.parse(fs.readFileSync(wranglerDist, "utf-8")), {
    migrationsDir: path.relative(serverDir, path.resolve(payflowDir, "drizzle")),
    env: mergedEnv,
  });
  fs.writeFileSync(wranglerDist, JSON.stringify(cfg, null, 2), "utf-8");
  console.log(`==> Aplicando migrações D1 pendentes (${PAYFLOW_D1_DATABASE_NAME})...`);
  execSync(
    `npx wrangler d1 migrations apply ${PAYFLOW_D1_DATABASE_NAME} --remote --config wrangler.json`,
    {
      cwd: serverDir,
      stdio: "inherit",
      env: { ...mergedEnv, CI: "1" },
    },
  );
  execSync("npx wrangler deploy --config wrangler.json", {
    cwd: serverDir,
    stdio: "inherit",
    env: mergedEnv,
  });
});

// 5. SIGA (raiz)
runStep("siga", "Deploy SIGA Plus (raiz → Cloudflare Workers / portal-siga.com)", () => {
  execSync("node scripts/deploy-cf.mjs", { cwd: root, stdio: "inherit", env: mergedEnv });
});

console.log(`\n======================================================`);
console.log(`🎉 DEPLOY CONCLUÍDO COM SUCESSO: ${[...selectedApps].join(", ")}`);
console.log(`======================================================`);
console.log(`  SIGA PLUS : https://portal-siga.com`);
console.log(`  PAYFLOW   : https://payflow.portal-siga.com`);
console.log(`  WEB       : https://siga-web.pages.dev`);
console.log(`  ADMIN     : https://siga-admin.pages.dev`);
console.log(`  DOCS      : https://siga-docs.pages.dev`);
console.log(`======================================================\n`);
