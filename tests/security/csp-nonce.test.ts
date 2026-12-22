import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTENT_SECURITY_POLICY,
  ZOD_WITHOUT_EVAL,
  contentSecurityPolicyFor,
  newCspNonce,
} from "@/lib/csp";
import { renderErrorPage } from "@/lib/error-page";
import { currentCspNonce, installCspNonceSource } from "@/lib/execution-context";
import { withSecurityHeaders } from "@/lib/security-headers";

/**
 * `script-src` com 'unsafe-inline' não protege de um XSS: o script injectado também é «em
 * linha». Cada página leva um nonce próprio e só os scripts que o têm correm (análise 23,
 * P1-3). Ainda em modo de relatório.
 */
const REPORT_ONLY = "Content-Security-Policy-Report-Only";
const scriptSrc = (policy: string) =>
  policy.split("; ").find((part) => part.startsWith("script-src ")) ?? "";
const read = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("nonce da CSP", () => {
  afterEach(() => installCspNonceSource(() => null));

  it("a política não aceita scripts em linha nem eval sem nonce", () => {
    expect(scriptSrc(CONTENT_SECURITY_POLICY)).not.toMatch(/unsafe-inline|unsafe-eval|nonce-/);
    expect(scriptSrc(contentSecurityPolicyFor("abc"))).toMatch(/ 'nonce-abc'$/);
    expect(contentSecurityPolicyFor(null)).toBe(CONTENT_SECURITY_POLICY);
  });

  it("128 bits, diferente em cada resposta", () => {
    const nonces = new Set(Array.from({ length: 200 }, newCspNonce));
    expect(nonces.size).toBe(200);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it("o cabeçalho leva o nonce do pedido em curso; sem pedido, nenhum", () => {
    installCspNonceSource(() => "do-pedido");
    expect(currentCspNonce()).toBe("do-pedido");
    expect(withSecurityHeaders(new Response("x")).headers.get(REPORT_ONLY)).toBe(
      contentSecurityPolicyFor("do-pedido"),
    );
    installCspNonceSource(() => {
      throw new Error("fora de um pedido");
    });
    expect(currentCspNonce()).toBeNull();
    expect(withSecurityHeaders(new Response("x")).headers.get(REPORT_ONLY)).toBe(
      CONTENT_SECURITY_POLICY,
    );
  });

  it("o Worker cria um nonce por pedido e o router usa esse", () => {
    const server = read("src/server.ts");
    expect(server).toContain("cspNonce: newCspNonce(),");
    expect(server).toContain("installCspNonceSource(() => requestContext.getStore()?.cspNonce);");
    expect(read("src/router.tsx")).toContain("ssr: { nonce: currentCspNonce() ?? undefined }");
  });

  it("o beacon da Cloudflare, injectado em todas as páginas, não gera relatórios", () => {
    expect(scriptSrc(CONTENT_SECURITY_POLICY)).toContain("https://static.cloudflareinsights.com");
    expect(CONTENT_SECURITY_POLICY).toMatch(/connect-src [^;]*https:\/\/cloudflareinsights\.com/);
  });

  it("o Zod instalado respeita o script do <head> e não experimenta eval", async () => {
    vi.resetModules();
    const scope = globalThis as { __zod_globalConfig?: Record<string, unknown> };
    const before = scope.__zod_globalConfig;
    const RealFunction = globalThis.Function;
    let probes = 0;
    try {
      delete scope.__zod_globalConfig;
      RealFunction(ZOD_WITHOUT_EVAL)();
      globalThis.Function = new Proxy(RealFunction, {
        construct(target, args) {
          probes += 1;
          return Reflect.construct(target, args) as object;
        },
      });
      const { z } = await import("zod");
      expect(z.object({ a: z.string() }).parse({ a: "x" })).toEqual({ a: "x" });
      expect(probes).toBe(0);
    } finally {
      globalThis.Function = RealFunction;
      scope.__zod_globalConfig = before;
      vi.resetModules();
    }
    // Antes do código da app, que cria esquemas assim que corre.
    expect(read("src/routes/__root.tsx")).toMatch(/scripts: \[\{ children: ZOD_WITHOUT_EVAL \}/);
  });

  it("a página de erro e a impressão do QR não dependem de scripts em linha", () => {
    expect(renderErrorPage()).not.toMatch(/<script|\son[a-z]+=|javascript:/i);
    expect(renderErrorPage()).toContain('href="">Tentar outra vez</a>');
    const qr = read("src/features/pedagogica/components/SchoolQrPresencePanel.tsx");
    expect(qr).not.toMatch(/<script/);
    expect(qr).toMatch(/qr\.onload = \(\) => \{\s*popup\.focus\(\);\s*popup\.print\(\);/);
  });
});
