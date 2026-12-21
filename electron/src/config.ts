/**
 * Endereços da app. Na versão instalada o portal é sempre o oficial; só em
 * desenvolvimento (`npm start` sem empacotar) `SIGA_PORTAL_URL` aponta para outro
 * (ex.: `http://localhost:3006` ou um ensaio).
 */
export const OFFICIAL_PORTAL_URL = "https://portal-siga.com/";
/** O projecto Supabase do SIGA: o único cujo login (`/auth/v1/`) abre dentro da janela. */
export const OFFICIAL_SUPABASE_HOST = "xodgfmxiaunpamctfeea.supabase.co";
export const APP_ID = "ao.onsoft.sigaplus";
export const WINDOW_TITLE = "SIGA Plus — Gestão Escolar";

export function resolvePortalUrl(override: string | undefined, packaged: boolean): URL {
  if (!packaged && override) {
    let url: URL | null = null;
    try {
      url = new URL(override);
    } catch {
      url = null;
    }
    const local = url?.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url && (url.protocol === "https:" || local)) return url;
  }
  return new URL(OFFICIAL_PORTAL_URL);
}

/**
 * Projecto Supabase cujo login abre na janela. Na versão instalada é sempre o oficial; só em
 * desenvolvimento `SIGA_SUPABASE_HOST` aponta para outro projecto `*.supabase.co`.
 */
export function resolveSupabaseHost(override: string | undefined, packaged: boolean): string {
  const host = override?.trim().toLowerCase() ?? "";
  if (!packaged && /^[a-z0-9]{20}\.supabase\.co$/.test(host)) return host;
  return OFFICIAL_SUPABASE_HOST;
}

/**
 * Páginas da conta Google por onde o próprio login passa: a entrada, a passagem da sessão pelo
 * YouTube e os avisos da conta (telefone de recuperação, data de nascimento). Só páginas do
 * Google: os Formulários, Sites e Apps Script, onde qualquer pessoa publica, ficam de fora.
 */
const GOOGLE_ACCOUNT_HOSTS = new Set([
  "accounts.google.com",
  "accounts.youtube.com",
  "myaccount.google.com",
  "gds.google.com",
]);

/**
 * Para onde a janela do SIGA pode ir. Além do portal, só o necessário para entrar com o
 * Google (o resto abre no navegador do sistema). A ponte para a app nunca depende disto:
 * cada comando confere a origem de quem o pede.
 *
 * A mesma regra serve para navegar e para os redireccionamentos do servidor, e só o projecto
 * Supabase do SIGA (análise 23, P3-2). Antes qualquer `*.supabase.co/auth/v1/` passava e os
 * 302 não eram vistos: o `/auth/v1/verify` do projecto de outra pessoa, ou o Google a
 * devolver para a aplicação OAuth de outra pessoa, mostrava um site falso na janela, sem
 * barra de endereço.
 */
export function isAllowedNavigation(
  raw: string,
  portalOrigin: string,
  supabaseHost: string = OFFICIAL_SUPABASE_HOST,
): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.origin === portalOrigin) return true;
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  if (GOOGLE_ACCOUNT_HOSTS.has(url.hostname)) return true;
  return url.hostname === supabaseHost && url.pathname.startsWith("/auth/v1/");
}

/** Janelas que o SIGA abre e ficam dentro da app (a escolha de conta do Google). */
export function isAllowedPopup(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && url.hostname === "accounts.google.com";
  } catch {
    return false;
  }
}

/** Permissões que só o portal pode pedir (avisos, câmara para o QR, área de transferência). */
export const PORTAL_PERMISSIONS = new Set([
  "notifications",
  "media",
  "clipboard-sanitized-write",
  "fullscreen",
]);
