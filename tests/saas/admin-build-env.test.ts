import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  adminBundleHasSupabaseUrl,
  assertAdminSupabaseEnv,
  publishableKeyProblem,
  resolveAdminSupabaseEnv,
} from "../../scripts/siga/admin-build-env.mjs";

/**
 * Análise 23, P1-1: o ADMIN da produção mostrava «Supabase em falta» desde pelo menos 30/10,
 * porque a publicação só passava `VITE_SUPABASE_*` e o Next lê `NEXT_PUBLIC_SUPABASE_*`.
 */
const URL = "https://xodgfmxiaunpamctfeea.supabase.co";
const PUBLISHABLE = "sb_publishable_exemplo";

function jwt(payload: Record<string, unknown>) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256", typ: "JWT" })}.${part(payload)}.assinatura`;
}

describe("configuração do Supabase no build do ADMIN", () => {
  it("usa os VITE_* da publicação quando não há NEXT_PUBLIC_*", () => {
    const env = resolveAdminSupabaseEnv(
      {},
      { VITE_SUPABASE_URL: URL, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE },
    );
    expect(env).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
    });
    expect(() => assertAdminSupabaseEnv(env)).not.toThrow();
  });

  it("dá prioridade aos NEXT_PUBLIC_* e ignora valores vazios", () => {
    const env = resolveAdminSupabaseEnv(
      { NEXT_PUBLIC_SUPABASE_URL: "  ", VITE_SUPABASE_URL: "https://outro.supabase.co" },
      {
        NEXT_PUBLIC_SUPABASE_URL: URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_vite",
      },
    );
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe(URL);
    expect(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toBe(PUBLISHABLE);
  });

  it("tira as aspas que o .env do Lovable põe nos valores", () => {
    const env = resolveAdminSupabaseEnv(
      { VITE_SUPABASE_URL: `"${URL}"`, VITE_SUPABASE_PUBLISHABLE_KEY: `'${PUBLISHABLE}'` },
      {},
    );
    expect(env).toEqual({
      NEXT_PUBLIC_SUPABASE_URL: URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
    });
    expect(() => assertAdminSupabaseEnv(env)).not.toThrow();
    expect(resolveAdminSupabaseEnv({ VITE_SUPABASE_URL: '""' }).NEXT_PUBLIC_SUPABASE_URL).toBe("");
  });

  it("recusa publicar sem endereço ou sem chave", () => {
    expect(() => assertAdminSupabaseEnv(resolveAdminSupabaseEnv({}, {}))).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL em falta.*chave pública do Supabase em falta/,
    );
    expect(() =>
      assertAdminSupabaseEnv({
        NEXT_PUBLIC_SUPABASE_URL: "http://xodgfmxiaunpamctfeea.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE,
      }),
    ).toThrow(/https/);
  });

  it("nunca aceita uma chave secreta, nem a escreve na mensagem", () => {
    const secret = "sb_secret_nao_pode_ir_para_o_browser";
    let message = "";
    try {
      assertAdminSupabaseEnv({
        NEXT_PUBLIC_SUPABASE_URL: URL,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: secret,
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/chave secreta/);
    expect(message).not.toContain(secret);

    const serviceRole = jwt({ role: "service_role", iss: "supabase" });
    expect(publishableKeyProblem(serviceRole)).toMatch(/service_role/);
    expect(publishableKeyProblem(jwt({ role: "anon", iss: "supabase" }))).toBeNull();
    expect(publishableKeyProblem("qualquer-coisa")).toMatch(/formato desconhecido/);
  });

  describe("prova no bundle", () => {
    let dir = "";
    afterEach(() => {
      if (dir) rmSync(dir, { recursive: true, force: true });
      dir = "";
    });

    it("só passa quando o endereço do Supabase ficou num ficheiro .js do out/", () => {
      dir = mkdtempSync(join(tmpdir(), "admin-out-"));
      mkdirSync(join(dir, "_next/static/chunks"), { recursive: true });
      writeFileSync(join(dir, "index.html"), `<script>${URL}</script>`);
      writeFileSync(join(dir, "_next/static/chunks/a.js"), 'env.NEXT_PUBLIC_SUPABASE_URL||""');
      expect(adminBundleHasSupabaseUrl(dir, URL)).toBe(false);

      writeFileSync(join(dir, "_next/static/chunks/b.js"), `createBrowserClient("${URL}","k")`);
      expect(adminBundleHasSupabaseUrl(dir, URL)).toBe(true);
      expect(adminBundleHasSupabaseUrl(join(dir, "nao-existe"), URL)).toBe(false);
    });
  });

  it("a publicação usa a guarda antes e depois do build do ADMIN", () => {
    const script = readFileSync(resolve(__dirname, "../../scripts/deploy-all.mjs"), "utf8");
    const adminStep = script.slice(
      script.indexOf('runStep("admin"'),
      script.indexOf("// 4. PAYFLOW"),
    );
    expect(adminStep).toContain("resolveAdminSupabaseEnv(envVars, process.env)");
    expect(adminStep).toContain("assertAdminSupabaseEnv(adminSupabaseEnv)");
    expect(adminStep).toContain("...adminSupabaseEnv");
    expect(adminStep).toContain("adminBundleHasSupabaseUrl(");
    expect(adminStep.indexOf("adminBundleHasSupabaseUrl(")).toBeLessThan(
      adminStep.indexOf("wrangler pages deploy"),
    );
  });
});
