import "./lib/error-capture";

import { AsyncLocalStorage } from "node:async_hooks";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { CSP_REPORT_PATH, handleCspReport, newCspNonce } from "./lib/csp";
import { withSecurityHeaders } from "./lib/security-headers";
import {
  installCspNonceSource,
  installKeepAlive,
  installRequestIdSource,
} from "./lib/execution-context";
import { REQUEST_ID_HEADER, acceptRequestId, newRequestId } from "./lib/request-id";
import { apiMethodNotAllowed } from "@/lib/api-method-not-allowed";

type ExecutionContext = { waitUntil?: (promise: Promise<unknown>) => void };
type RequestStore = { ctx: ExecutionContext; requestId: string; cspNonce: string };

// `ctx` do pedido em curso, para `keepAlive` (alertas) o encontrar sem o passar à mão,
// o ID de correlação, para os logs e a auditoria o levarem, e o nonce da CSP da página.
const requestContext = new AsyncLocalStorage<RequestStore>();
installKeepAlive((promise) => requestContext.getStore()?.ctx.waitUntil?.(promise));
installRequestIdSource(() => requestContext.getStore()?.requestId);
installCspNonceSource(() => requestContext.getStore()?.cspNonce);

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const requestId = acceptRequestId(request.headers.get(REQUEST_ID_HEADER)) ?? newRequestId();
    const store = {
      ctx: (ctx ?? {}) as ExecutionContext,
      requestId,
      cspNonce: newCspNonce(),
    };
    const response = await requestContext.run(store, () => handle(request, env, ctx));
    return withTraceHeaders(response, requestId, releaseOf(env));
  },
};

/** Commit publicado (`SIGA_RELEASE_SHA`, posto por scripts/deploy-cf.mjs), ou nada. */
function releaseOf(env: unknown): string | null {
  // Nos Workers as `vars` chegam em `env`; com nodejs_compat também em process.env.
  const value =
    (env as { SIGA_RELEASE_SHA?: unknown } | null)?.SIGA_RELEASE_SHA ??
    (typeof process === "undefined" ? undefined : process.env?.["SIGA_RELEASE_SHA"]);
  return typeof value === "string" && /^[0-9a-f]{40}(?:-dirty)?$/.test(value) ? value : null;
}

/**
 * Devolve o ID do pedido ao browser (a referência que o suporte procura nos logs) e a
 * versão publicada, que a vigilância do deploy compara com a `main`.
 */
function withTraceHeaders(response: Response, requestId: string, release: string | null) {
  if (response.status === 101) return response;
  const apply = (target: Response) => {
    target.headers.set("x-request-id", requestId);
    if (release) target.headers.set("x-siga-release", release);
    return target;
  };
  try {
    return apply(response);
  } catch {
    // Cabeçalhos imutáveis (resposta vinda de fetch): copiar.
    return apply(new Response(response.body, response));
  }
}

async function handle(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  try {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/" || /^\/(?:site|escolas|blog)(?:\/|$)/.test(pathname)) {
      const { handleSchoolWebsite } = await import("@/features/school-website/site-http");
      const website = await handleSchoolWebsite(request);
      if (website) return withSecurityHeaders(website);
    }
    if (new URL(request.url).pathname === CSP_REPORT_PATH) {
      return withSecurityHeaders(await handleCspReport(request));
    }
    const handler = await getServerEntry();
    const response = await handler.fetch(request, env, ctx);
    const unsupported = apiMethodNotAllowed(request, response);
    if (unsupported) return withSecurityHeaders(unsupported);
    return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response));
  } catch (error) {
    console.error(error);
    return withSecurityHeaders(
      new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    );
  }
}
