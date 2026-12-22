/**
 * Configuração pública do Supabase no build do ADMIN (análise 23, P1-1).
 *
 * O ADMIN (Next.js, export estático) lê o Supabase de `NEXT_PUBLIC_SUPABASE_URL` e
 * `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, que o Next embute no bundle durante o build. A
 * publicação só passava os `VITE_*` do SIGA e do WEB: todas as publicações do ADMIN desde pelo
 * menos 30/10/2026 saíram sem configuração e a produção mostrava «Supabase em falta».
 *
 * Os dois valores são públicos (vão para o browser de qualquer forma), mas a chave tem de ser
 * a publicável: uma chave secreta ou um JWT `service_role` aqui ficaria no bundle de toda a
 * gente. Por isso valida-se antes do build e nunca se escreve a chave numa mensagem.
 */
import fs from "node:fs";
import path from "node:path";

const URL_NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "VITE_SUPABASE_URL"];
const KEY_NAMES = [
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
];

/**
 * O `.env` da raiz é lido linha a linha por `deploy-all.mjs`, sem tirar aspas, e o `.env` que o
 * Lovable gera escreve `VITE_SUPABASE_URL="https://…"`. Sem isto, a publicação pelo computador
 * do proprietário recusaria o ADMIN por um endereço entre aspas.
 */
function unquote(value) {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.length >= 2 && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/** Primeiro valor não vazio: por nome (o do ADMIN antes do `VITE_*`) e depois por fonte. */
function pick(names, sources) {
  for (const name of names) {
    for (const source of sources) {
      const value = source?.[name];
      if (typeof value === "string" && unquote(value)) return unquote(value);
    }
  }
  return "";
}

/**
 * Valores para o build do ADMIN a partir das fontes dadas (ex.: `.env` da raiz e
 * `process.env`). Sem `NEXT_PUBLIC_*`, usa os `VITE_*` que a publicação já tem.
 */
export function resolveAdminSupabaseEnv(...sources) {
  return {
    NEXT_PUBLIC_SUPABASE_URL: pick(URL_NAMES, sources),
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: pick(KEY_NAMES, sources),
  };
}

function decodeJwtPayload(token) {
  const part = token.split(".")[1] ?? "";
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
}

/** `null` quando a chave pode ir para o browser; senão, o motivo (sem o valor da chave). */
export function publishableKeyProblem(key) {
  if (!key) return "em falta";
  if (key.startsWith("sb_publishable_")) return null;
  if (key.startsWith("sb_secret_")) return "é uma chave secreta (sb_secret_…), não a publicável";
  if (key.split(".").length === 3) {
    let payload;
    try {
      payload = decodeJwtPayload(key);
    } catch {
      return "parece um JWT mas não se consegue ler";
    }
    if (payload?.role === "anon") return null;
    return `é um JWT com o papel «${String(payload?.role ?? "desconhecido")}», não «anon»`;
  }
  return "tem um formato desconhecido (esperado sb_publishable_… ou um JWT anon)";
}

/** Recusa publicar um ADMIN sem Supabase, ou com uma chave que não pode ir para o browser. */
export function assertAdminSupabaseEnv(env) {
  const problems = [];
  const url = env?.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!url) {
    problems.push("NEXT_PUBLIC_SUPABASE_URL em falta (nem VITE_SUPABASE_URL)");
  } else {
    let parsed = null;
    try {
      parsed = new URL(url);
    } catch {
      parsed = null;
    }
    if (!parsed || parsed.protocol !== "https:") {
      problems.push(`NEXT_PUBLIC_SUPABASE_URL não é um endereço https válido (${url})`);
    }
  }
  const keyProblem = publishableKeyProblem(env?.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "");
  if (keyProblem) problems.push(`a chave pública do Supabase ${keyProblem}`);
  if (problems.length) {
    throw new Error(`ADMIN sem configuração do Supabase, não se publica: ${problems.join("; ")}.`);
  }
}

function* walkFiles(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walkFiles(full);
    else yield full;
  }
}

/**
 * Confirma no resultado do build (`out/`) que o endereço do Supabase ficou no bundle. É a
 * prova que faltou durante sete semanas: o build passava e a página dizia «Supabase em falta».
 */
export function adminBundleHasSupabaseUrl(outDir, supabaseUrl) {
  if (!fs.existsSync(outDir)) return false;
  const host = new URL(supabaseUrl).host;
  for (const file of walkFiles(outDir)) {
    if (!file.endsWith(".js")) continue;
    if (fs.readFileSync(file, "utf8").includes(host)) return true;
  }
  return false;
}
