import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMIN_PAGES,
  checkAdminPublished,
  inspectBundle,
  scriptUrlsFromHtml,
} from "../../scripts/siga/check-admin-published.mjs";

/**
 * Análise 23, P1-1, item 3: de 30/10 a 21/12/2026 o ADMIN respondeu 200 com «Supabase em
 * falta» e nenhuma publicação o acusou. A verificação depois de publicar lê o ADMIN no ar.
 */
const ADMIN = "https://admin.exemplo.test";
const SUPABASE = "https://xodgfmxiaunpamctfeea.supabase.co";
const KEY = "sb_publishable_chaveDeExemplo123";

function jwt(payload: Record<string, unknown>) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(payload)}.assinaturaDeExemplo`;
}

/** HTML de um export do Next: uma etiqueta `<script src>` e um pedaço citado nos dados. */
function page(chunk: string) {
  return `<!DOCTYPE html><html><head><script src="/_next/static/chunks/main-app.js" async=""></script></head><body><script>self.__next_f.push([1,"2:I[\\"/_next/static/chunks/${chunk}.js\\"]"])</script></body></html>`;
}

/** `fetch` falso: páginas e scripts por caminho; o resto responde 404. */
function fakeFetch(files: Record<string, string>, calls: string[] = []) {
  return (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    const body = files[url.pathname];
    if (body === undefined) return new Response("não existe", { status: 404 });
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;
}

function site(chunkBody: string) {
  return {
    "/tenants": page("supabase"),
    "/sign-in": page("supabase"),
    "/_next/static/chunks/main-app.js": "console.log('app')",
    "/_next/static/chunks/supabase.js": chunkBody,
  };
}

describe("verificação do ADMIN publicado", () => {
  it("lê as etiquetas e os pedaços citados nos dados do React, só da mesma origem", () => {
    const html = `${page("abc")}<script src="https://cdn.alheio.test/_next/static/x.js"></script><script src="//cdn.alheio.test/_next/static/y.js"></script><link href="/_next/static/media/f.json">`;
    expect(scriptUrlsFromHtml(html, `${ADMIN}/tenants`).sort()).toEqual([
      `${ADMIN}/_next/static/chunks/abc.js`,
      `${ADMIN}/_next/static/chunks/main-app.js`,
    ]);
  });

  it("verifica a entrada e o início de sessão, as páginas que carregam o cliente", () => {
    expect(ADMIN_PAGES).toEqual(["/tenants", "/sign-in"]);
  });

  it("passa quando o bundle leva o endereço e a chave publicável esperada", async () => {
    const calls: string[] = [];
    const result = await checkAdminPublished({
      adminUrl: `${ADMIN}/`,
      supabaseUrl: SUPABASE,
      publishableKey: KEY,
      fetchImpl: fakeFetch(site(`const u="${SUPABASE}",k="${KEY}";`), calls),
    });
    expect(result).toMatchObject({ ok: true, hasUrl: true, hasKey: true, secretLeak: false });
    expect(result.scripts).toBe(2);
    // Cada script uma vez, mesmo citado nas duas páginas.
    expect(calls.filter((path) => path.endsWith("supabase.js"))).toHaveLength(1);
  });

  it("sem chave esperada, aceita uma publicável ou um JWT anon", async () => {
    const anon = jwt({ role: "anon", ref: "xodgfmxiaunpamctfeea" });
    for (const key of [KEY, anon]) {
      const result = await checkAdminPublished({
        adminUrl: ADMIN,
        supabaseUrl: SUPABASE,
        fetchImpl: fakeFetch(site(`const u="${SUPABASE}",k="${key}";`)),
      });
      expect(result.ok).toBe(true);
    }
  });

  it("falha como em produção até 21/12: bundle sem o endereço do Supabase", async () => {
    const result = await checkAdminPublished({
      adminUrl: ADMIN,
      supabaseUrl: SUPABASE,
      fetchImpl: fakeFetch(site(`const u=undefined;throw new Error("Supabase em falta")`)),
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("xodgfmxiaunpamctfeea.supabase.co");
    expect(result.reason).toContain("Supabase em falta");
  });

  it("falha sem chave, ou com outra chave que não a esperada", async () => {
    const semChave = await checkAdminPublished({
      adminUrl: ADMIN,
      supabaseUrl: SUPABASE,
      fetchImpl: fakeFetch(site(`const u="${SUPABASE}";`)),
    });
    expect(semChave).toMatchObject({ ok: false, hasUrl: true, hasKey: false });
    const outra = await checkAdminPublished({
      adminUrl: ADMIN,
      supabaseUrl: SUPABASE,
      publishableKey: KEY,
      fetchImpl: fakeFetch(site(`const u="${SUPABASE}",k="sb_publishable_outraChave999";`)),
    });
    expect(outra).toMatchObject({ ok: false, hasKey: false });
    expect(outra.reason).toContain("esperada");
  });

  it("acusa uma chave secreta no bundle público, sem a escrever", async () => {
    const segredos = ["sb_secret_naoDeviaEstarAqui1", jwt({ role: "service_role" })];
    for (const secret of segredos) {
      const result = await checkAdminPublished({
        adminUrl: ADMIN,
        supabaseUrl: SUPABASE,
        publishableKey: KEY,
        fetchImpl: fakeFetch(site(`const u="${SUPABASE}",k="${KEY}",s="${secret}";`)),
      });
      expect(result).toMatchObject({ ok: false, secretLeak: true });
      expect(result.reason).toContain("chave secreta");
      expect(JSON.stringify(result)).not.toContain(secret);
    }
  });

  it("falha quando uma página ou um script não respondem", async () => {
    const semPagina = await checkAdminPublished({
      adminUrl: ADMIN,
      supabaseUrl: SUPABASE,
      fetchImpl: fakeFetch({ "/tenants": page("supabase") }),
    });
    expect(semPagina).toMatchObject({ ok: false });
    expect(semPagina.reason).toContain("/sign-in respondeu HTTP 404");
    const semScript = await checkAdminPublished({
      adminUrl: ADMIN,
      supabaseUrl: SUPABASE,
      fetchImpl: fakeFetch({ "/tenants": page("supabase"), "/sign-in": page("supabase") }),
    });
    expect(semScript.reason).toMatch(/\/_next\/static\/chunks\/.+\.js respondeu HTTP 404/);
  });

  it("inspectBundle não confunde um JWT de outro papel com a chave anon", () => {
    const authenticated = jwt({ role: "authenticated" });
    expect(inspectBundle([`"${SUPABASE}" "${authenticated}"`], { supabaseUrl: SUPABASE })).toEqual({
      hasUrl: true,
      hasKey: false,
      secretLeak: false,
    });
  });

  it("o deploy corre a verificação no fim, quando o ADMIN foi publicado", () => {
    const workflow = readFileSync(
      join(process.cwd(), ".github/workflows/deploy-production.yml"),
      "utf8",
    );
    const step = workflow.indexOf("node scripts/siga/check-admin-published.mjs");
    expect(step).toBeGreaterThan(workflow.indexOf("node scripts/deploy-all.mjs"));
    expect(step).toBeGreaterThan(workflow.indexOf("node scripts/siga/check-schema-contract.mjs"));
    const block = workflow.slice(workflow.lastIndexOf("- name:", step), step);
    expect(block).toContain("contains(inputs.apps, 'admin')");
    expect(block).toContain("VITE_SUPABASE_PUBLISHABLE_KEY:");
    // Não precisa de segredos de servidor: só valores públicos.
    expect(block).not.toMatch(/SERVICE_ROLE|SECRET_KEY|CLOUDFLARE_API_TOKEN/);
  });
});
