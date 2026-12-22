#!/usr/bin/env node
/**
 * CSP obrigatória de scripts para as apps estáticas (WEB, ADMIN e DOC): análise 23, P1-3.
 *
 * A sessão do SIGA vive num cookie do domínio-pai que o JavaScript de qualquer página de
 * `*.portal-siga.com` lê. As três apps são ficheiros na Cloudflare Pages e só enviavam
 * `frame-ancestors`: um XSS numa delas entregava sessões. Este passo corre no fim do
 * `npm run build` de cada app e põe em cada página uma política que só deixa correr:
 * - os ficheiros da própria app (`'self'`);
 * - os scripts em linha que o build escreveu nessa página, pelo hash do conteúdo
 *   (o Next põe dados diferentes em cada página; o VitePress muda-os a cada build);
 * - o beacon de métricas que a Cloudflare injecta em `*.portal-siga.com`;
 * - as origens que a app usa mesmo (`APPS`).
 *
 * Vai em `<meta>` e não em `public/_headers` porque os hashes são por página e a Pages só
 * aceita 100 regras. `frame-ancestors` não funciona em `<meta>` e continua no `_headers`; as
 * duas políticas aplicam-se em conjunto.
 *
 * Uso (dentro de painel/<app>): node ../../scripts/siga/static-csp.mjs web|admin|docs
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** Métricas da Cloudflare: ver CLOUDFLARE_BEACON_SCRIPT em src/lib/csp.ts. */
const CLOUDFLARE_BEACON = "https://static.cloudflareinsights.com";
const GOOGLE_TAG_MANAGER = "https://www.googletagmanager.com";

export const APPS = {
  // hCaptcha no registo de escola (painel/web/src/components/signup-captcha.tsx).
  web: { out: "painel/web/dist", scripts: ["https://hcaptcha.com", "https://*.hcaptcha.com"] },
  admin: { out: "painel/admin/out", scripts: [] },
  docs: { out: "painel/docs/.vitepress/dist", scripts: [] },
};

const ATTRS = `(?:"[^"]*"|'[^']*'|[^'">])*`;
const SCRIPT = new RegExp(`<script\\b(${ATTRS})>([\\s\\S]*?)</script\\s*>`, "gi");
const TAG = new RegExp(`<[a-z][a-z0-9-]*\\b(${ATTRS})>`, "gi");
const OWN_META = /<meta http-equiv="Content-Security-Policy" content="script-src [^"]*">/g;

/** Blocos de dados (JSON) não correm: não precisam de hash. */
function isDataBlock(attrs) {
  const type = /\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs)?.[1]?.toLowerCase();
  return type === "application/json" || type === "application/ld+json";
}

/** Hashes CSP dos scripts em linha da página, sem repetições. */
export function inlineScriptHashes(html) {
  const hashes = new Set();
  for (const [, attrs, body] of html.matchAll(SCRIPT)) {
    if (/\bsrc\s*=/i.test(attrs) || isDataBlock(attrs) || !body) continue;
    // O browser calcula o hash depois de o parser normalizar as quebras de linha.
    const text = body.replace(/\r\n?/g, "\n");
    hashes.add(`'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`);
  }
  return [...hashes];
}

/** `onclick=` e `javascript:` não têm hash possível: a política bloqueava-os em silêncio. */
export function inlineHandlers(html) {
  const found = [];
  for (const [tag, attrs] of html.replace(SCRIPT, "").matchAll(TAG)) {
    const names = attrs.replace(/"[^"]*"|'[^']*'/g, '""');
    if (/\son[a-z]+\s*=/i.test(names) || /=\s*["']?\s*javascript:/i.test(attrs)) found.push(tag);
  }
  return found;
}

/** A página com a política no início do `<head>`, antes de qualquer script. Repetível. */
export function withStaticCsp(html, sources = []) {
  const clean = html.replace(OWN_META, "");
  const policy = [
    ["script-src 'self'", CLOUDFLARE_BEACON, ...sources, ...inlineScriptHashes(clean)].join(" "),
    "object-src 'none'",
    "base-uri 'self'",
  ].join("; ");
  const head = /<head\b[^>]*>(?:\s*<meta charset=["']?utf-8["']?\s*\/?>)?/i.exec(clean);
  if (!head) throw new Error("página sem <head>");
  const at = head.index + head[0].length;
  if (/<script\b/i.test(clean.slice(0, at))) throw new Error("há um script antes do <head>");
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
  return clean.slice(0, at) + meta + clean.slice(at);
}

function filesIn(dir, extension) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/** O WEB só carrega o Google Tag Manager com VITE_GTM_ID no build; sem ele, não se abre. */
function usesTagManager(out) {
  return filesIn(out, ".js").some((file) =>
    /["'`]GTM-[A-Z0-9]{4,}["'`]/.test(readFileSync(file, "utf8")),
  );
}

/** Escreve a política em todas as páginas de `out`. Devolve quantas páginas mudou. */
export function applyStaticCsp(out, scripts = []) {
  const pages = filesIn(out, ".html");
  if (pages.length === 0) throw new Error(`${out}: nenhuma página HTML. O build falhou?`);
  const sources = usesTagManager(out) ? [...scripts, GOOGLE_TAG_MANAGER] : scripts;
  // Primeiro calcula tudo: uma página com problemas não deixa a pasta meio alterada.
  const next = pages.map((file) => {
    const html = readFileSync(file, "utf8");
    const handlers = inlineHandlers(html);
    if (handlers.length > 0) {
      throw new Error(`${file}: a CSP bloquearia ${handlers[0].slice(0, 160)}`);
    }
    return [file, withStaticCsp(html, sources)];
  });
  for (const [file, html] of next) writeFileSync(file, html);
  return pages.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = Object.hasOwn(APPS, process.argv[2] ?? "") ? APPS[process.argv[2]] : null;
  if (!app) {
    console.error(`Uso: static-csp.mjs ${Object.keys(APPS).join("|")}`);
    process.exit(2);
  }
  const count = applyStaticCsp(path.resolve(ROOT, app.out), app.scripts);
  console.log(`CSP de scripts: ${count} página(s) em ${app.out}.`);
}
