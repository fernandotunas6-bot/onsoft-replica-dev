/**
 * Endereços da app. Na versão instalada o portal é sempre o oficial; só em
 * desenvolvimento (`npm start` sem empacotar) `SIGA_PORTAL_URL` aponta para outro
 * (ex.: `http://localhost:3006` ou um ensaio).
 */
export const OFFICIAL_PORTAL_URL = "https://portal-siga.com/";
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
 * Para onde a janela do SIGA pode navegar. Além do portal, só o necessário para entrar
 * com o Google pelo Supabase (o resto abre no navegador do sistema). A ponte para a app
 * nunca depende disto: cada comando confere a origem de quem o pede.
 */
export function isAllowedNavigation(raw: string, portalOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.origin === portalOrigin) return true;
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (url.hostname === "accounts.google.com") return true;
  return url.hostname.endsWith(".supabase.co") && url.pathname.startsWith("/auth/v1/");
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
