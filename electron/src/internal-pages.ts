/**
 * Páginas geradas pela app (`sigapage://`), em janelas sem ponte para a app: o arranque
 * do PayFlow com sessão (o POST com `target="_blank"` não abre numa janela de app).
 * Cada página é servida com a sua política de segurança e sai da memória quando a
 * janela fecha. Mesma ideia de `src-tauri/src/school/internal_pages.rs`.
 */
import { randomBytes } from "node:crypto";
import { BrowserWindow, protocol, type Session } from "electron";
import {
  CommandError,
  MAX_ASSERTION_LEN,
  MAX_PAGE_BYTES,
  escapeHtml,
  payflowExchangeUrl,
  payflowRedirect,
  utf8Bytes,
} from "./validation";

export const INTERNAL_SCHEME = "sigapage";
const pages = new Map<string, { html: string; csp: string }>();
let payflowWindow: BrowserWindow | null = null;

/** Antes de `app.ready`. */
export function registerInternalScheme() {
  protocol.registerSchemesAsPrivileged([
    { scheme: INTERNAL_SCHEME, privileges: { standard: true, secure: true } },
  ]);
}

export function serveInternalPages(session: Session) {
  session.protocol.handle(INTERNAL_SCHEME, (request) => {
    const id = new URL(request.url).pathname.replace(/^\/+/, "");
    const page = pages.get(id);
    if (!page) {
      return new Response("Esta página já não está disponível.", {
        status: 404,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Security-Policy": "default-src 'none'",
        },
      });
    }
    return new Response(page.html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": page.csp,
        "Cache-Control": "no-store",
      },
    });
  });
}

function openInternalWindow(
  title: string,
  size: [number, number],
  html: string,
  csp: string,
  allowedOrigin: string,
) {
  if (utf8Bytes(html) > MAX_PAGE_BYTES) {
    throw new CommandError("O documento é demasiado grande para abrir.");
  }
  const id = randomBytes(16).toString("hex");
  pages.set(id, { html, csp });
  const window = new BrowserWindow({
    title,
    width: size[0],
    height: size[1],
    center: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event, url) => {
    const origin = new URL(url).origin;
    if (origin !== allowedOrigin && !url.startsWith(`${INTERNAL_SCHEME}:`)) event.preventDefault();
  });
  window.on("closed", () => pages.delete(id));
  void window.loadURL(`${INTERNAL_SCHEME}://localhost/${id}`);
  return window;
}

export function openPayflow(args: Record<string, unknown>, allowLocal: boolean) {
  const url = payflowExchangeUrl(args.exchangeUrl, allowLocal);
  const assertion = typeof args.assertion === "string" ? args.assertion : "";
  if (!assertion.trim() || assertion.length > MAX_ASSERTION_LEN) {
    throw new CommandError("Sessão do PayFlow inválida.");
  }
  if (payflowWindow && !payflowWindow.isDestroyed()) payflowWindow.destroy();
  const html = `<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>PayFlow — SIGA</title>
<style>body{margin:0;display:grid;place-items:center;height:100vh;font:14px system-ui,sans-serif;color:#6e6c78}</style>
</head><body><p>A abrir o PayFlow…</p>
<form id="f" method="post" action="${escapeHtml(url.href)}">
<input type="hidden" name="assertion" value="${escapeHtml(assertion)}">
<input type="hidden" name="redirect_to" value="${escapeHtml(payflowRedirect(args.redirectTo))}">
</form><script>document.getElementById("f").submit();</script></body></html>`;
  const csp = `default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action ${url.origin}`;
  payflowWindow = openInternalWindow("PayFlow — SIGA", [1280, 860], html, csp, url.origin);
}
