#!/usr/bin/env node
/**
 * O ADMIN publicado tem a configuração do Supabase? (análise 23, P1-1, item 3)
 *
 * Durante sete semanas o ADMIN respondeu 200 e mostrou «Supabase em falta»: a publicação
 * passava e ninguém via. Esta verificação corre depois de publicar e só faz GET: lê páginas
 * do painel no ar, os scripts `/_next/static/…` que elas carregam, e procura no bundle o
 * endereço do projecto e a chave publicável. Também acusa uma chave secreta que tenha ido
 * parar ao bundle (sem a escrever). Não precisa de segredos: os dois valores são públicos.
 *
 * Uso: node scripts/siga/check-admin-published.mjs [URL do ADMIN]
 * Ambiente: ADMIN_URL (por omissão https://siga-admin.pages.dev); VITE_SUPABASE_URL ou
 * SUPABASE_URL; VITE_SUPABASE_PUBLISHABLE_KEY ou SUPABASE_PUBLISHABLE_KEY (opcional: sem ela,
 * aceita qualquer chave publicável); ADMIN_CHECK_ATTEMPTS (por omissão 5).
 */
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { publishableKeyProblem } from "./admin-build-env.mjs";

export const DEFAULT_ADMIN_URL = "https://siga-admin.pages.dev";
export const DEFAULT_SUPABASE_URL = "https://xodgfmxiaunpamctfeea.supabase.co";
/** A entrada (a raiz redirecciona para `/tenants`) e o início de sessão carregam o cliente. */
export const ADMIN_PAGES = ["/tenants", "/sign-in"];
const MAX_SCRIPTS = 80;

const PUBLISHABLE_PATTERN = /sb_publishable_[A-Za-z0-9_-]{8,}/g;
const SECRET_PATTERN = /sb_secret_[A-Za-z0-9_-]{8,}/;
const JWT_PATTERN = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
/** Caminho `/_next/static/….js`, com a origem quando vem escrita (para a poder recusar). */
const SCRIPT_PATTERN =
  /(?:(?:https?:)?\/\/[^/"'\s\\<>()]+)?\/_next\/static\/[^"'\s\\<>()]+?\.js(?![A-Za-z0-9_-])/g;

/**
 * Scripts do Next que a página carrega: as etiquetas `<script src>` e os pedaços citados nos
 * dados do React (`\"/_next/static/chunks/….js\"`). Só da mesma origem.
 */
export function scriptUrlsFromHtml(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const urls = new Set();
  for (const match of String(html).matchAll(SCRIPT_PATTERN)) {
    const url = new URL(match[0], origin);
    if (url.origin === origin) urls.add(url.href);
  }
  return [...urls];
}

function jwtRole(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(part, "base64").toString("utf8"))?.role ?? null;
  } catch {
    return null;
  }
}

/** O que os scripts levam: endereço, chave publicável (a esperada, se dada) e fugas. */
export function inspectBundle(texts, { supabaseUrl, publishableKey = "" }) {
  const host = new URL(supabaseUrl).host;
  let hasUrl = false;
  let hasKey = false;
  let secretLeak = false;
  for (const text of texts) {
    if (text.includes(host)) hasUrl = true;
    if (publishableKey) {
      if (text.includes(publishableKey)) hasKey = true;
    } else {
      for (const [candidate] of text.matchAll(PUBLISHABLE_PATTERN)) {
        if (publishableKeyProblem(candidate) === null) hasKey = true;
      }
    }
    if (SECRET_PATTERN.test(text)) secretLeak = true;
    for (const [token] of text.matchAll(JWT_PATTERN)) {
      const role = jwtRole(token);
      if (role === "service_role") secretLeak = true;
      if (!publishableKey && role === "anon") hasKey = true;
    }
  }
  return { hasUrl, hasKey, secretLeak };
}

async function get(fetchImpl, url, timeoutMs) {
  return fetchImpl(url, {
    redirect: "follow",
    headers: { "User-Agent": "siga-deploy-check", "Cache-Control": "no-cache" },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

/** Uma passagem: lê as páginas e os scripts e diz se o ADMIN no ar tem o Supabase. */
export async function checkAdminPublished({
  adminUrl = DEFAULT_ADMIN_URL,
  supabaseUrl = DEFAULT_SUPABASE_URL,
  publishableKey = "",
  pages = ADMIN_PAGES,
  fetchImpl = fetch,
  timeoutMs = 15000,
} = {}) {
  const base = adminUrl.replace(/\/+$/, "");
  const scripts = new Set();
  const pageStatus = [];
  for (const page of pages) {
    // O parâmetro evita uma cópia da página em cache de antes da publicação.
    const response = await get(fetchImpl, `${base}${page}?verificacao=${Date.now()}`, timeoutMs);
    pageStatus.push({ page, status: response.status });
    if (!response.ok) {
      return { ok: false, reason: `${page} respondeu HTTP ${response.status}`, pages: pageStatus };
    }
    for (const url of scriptUrlsFromHtml(await response.text(), response.url || `${base}${page}`)) {
      scripts.add(url);
    }
  }
  if (!scripts.size) {
    return { ok: false, reason: "as páginas não carregam scripts do Next", pages: pageStatus };
  }
  const texts = [];
  for (const url of [...scripts].slice(0, MAX_SCRIPTS)) {
    const response = await get(fetchImpl, url, timeoutMs);
    if (!response.ok) {
      return {
        ok: false,
        reason: `${new URL(url).pathname} respondeu HTTP ${response.status}`,
        pages: pageStatus,
      };
    }
    texts.push(await response.text());
  }
  const found = inspectBundle(texts, { supabaseUrl, publishableKey });
  const result = { ...found, pages: pageStatus, scripts: texts.length };
  if (found.secretLeak) {
    return {
      ...result,
      ok: false,
      reason:
        "o bundle público leva uma chave secreta do Supabase (sb_secret_… ou JWT service_role): rodar a chave já",
    };
  }
  if (!found.hasUrl) {
    return {
      ...result,
      ok: false,
      reason: `o bundle não leva ${new URL(supabaseUrl).host}: o ADMIN mostra «Supabase em falta»`,
    };
  }
  if (!found.hasKey) {
    return {
      ...result,
      ok: false,
      reason: publishableKey
        ? "o bundle não leva a chave publicável esperada"
        : "o bundle não leva nenhuma chave publicável",
    };
  }
  return { ...result, ok: true };
}

function annotate(level, message) {
  console.log(`::${level} title=ADMIN publicado::${message}`);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, `### ADMIN publicado\n\n${message}\n\n`);
}

async function main() {
  const adminUrl = process.argv[2]?.trim() || process.env.ADMIN_URL?.trim() || DEFAULT_ADMIN_URL;
  const supabaseUrl =
    process.env.VITE_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim() ||
    DEFAULT_SUPABASE_URL;
  const publishableKey =
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    "";
  const attempts = Math.max(1, Number(process.env.ADMIN_CHECK_ATTEMPTS) || 5);
  let result = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      result = await checkAdminPublished({ adminUrl, supabaseUrl, publishableKey });
    } catch (error) {
      result = { ok: false, reason: `pedido falhou (${error?.name ?? "erro"})` };
    }
    // Uma chave secreta no bundle não melhora com a espera.
    if (result.ok || result.secretLeak) break;
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, attempt * 10000));
  }
  if (result.ok) {
    annotate(
      "notice",
      `${adminUrl}: ${result.scripts} scripts lidos; o bundle leva ${new URL(supabaseUrl).host} e a chave publicável.`,
    );
    return 0;
  }
  annotate("error", `${adminUrl}: ${result.reason}. Ver docs/releases/DEPLOY_VIAS.md (ADMIN).`);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await main();
}
