import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Aplicações ligadas por OAuth (agentes de IA, `/mcp`): na base, só lêem as turmas (análise
 * 23, P1-2). As migrações foram ensaiadas num Postgres local (PGlite) com sessão normal, token
 * OAuth, Storage e o portão da API; este teste prende-as às ferramentas do `/mcp`.
 */
const root = resolve(__dirname, "../..");
const policies = readFileSync(
  resolve(root, "supabase/migrations/20261221100000_oauth_apps_no_data_access.sql"),
  "utf8",
);
const gate = readFileSync(
  resolve(root, "supabase/migrations/20261221100100_oauth_apps_api_gate.sql"),
  "utf8",
);
const toolsDir = resolve(root, "src/lib/mcp/tools");
const tools = readdirSync(toolsDir)
  .filter((name) => name.endsWith(".ts"))
  .map((name) => ({ name, source: readFileSync(resolve(toolsDir, name), "utf8") }));

function readableTables(): string[] {
  const match = policies.match(/oauth_readable CONSTANT text\[\] := ARRAY\[([^\]]*)\]/);
  expect(match, "lista oauth_readable na parte 1").toBeTruthy();
  return [...match![1].matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).sort();
}

describe("aplicações OAuth na base (análise 23, P1-2)", () => {
  it("as ferramentas do /mcp só lêem tabelas que as migrações deixam ler", () => {
    const readable = readableTables();
    const used = new Set<string>();
    for (const tool of tools) {
      for (const m of tool.source.matchAll(/\.from\(\s*["'`]([a-z0-9_]+)["'`]/g)) used.add(m[1]);
      // Nada de escrita, RPC ou ficheiros: o token da aplicação não os passa.
      expect(tool.source, tool.name).not.toMatch(/\.(insert|update|upsert|delete|rpc)\s*\(/);
      expect(tool.source, tool.name).not.toMatch(/\.storage\b/);
    }
    for (const table of used) expect(readable, `${table} em oauth_readable`).toContain(table);
    expect(readable).toEqual(["class_groups"]);
  });

  it("parte 1: todas as tabelas de public com RLS e o Storage, por política restritiva", () => {
    expect(policies).toMatch(/n\.nspname = 'public'[\s\S]*c\.relrowsecurity/);
    expect(policies).toMatch(/\(\(SELECT auth\.jwt\(\) ->> ''client_id''\) IS NULL\)/);
    expect(policies).toMatch(/AS RESTRICTIVE FOR ALL '\s*'TO authenticated USING %s WITH CHECK %s/);
    for (const cmd of ["INSERT", "UPDATE", "DELETE"]) {
      expect(policies).toMatch(new RegExp(`AS RESTRICTIVE FOR ${cmd} '`));
    }
    expect(policies).toMatch(
      /CREATE POLICY "No OAuth apps" ON storage\.objects AS RESTRICTIVE FOR ALL TO authenticated/,
    );
    // Idempotente: cada CREATE tem o seu DROP POLICY IF EXISTS.
    for (const name of ["No OAuth apps", "No OAuth app inserts", "No OAuth app updates"]) {
      expect(policies).toContain(`DROP POLICY IF EXISTS "${name}"`);
    }
    expect(policies).not.toMatch(/\b(DELETE FROM|TRUNCATE|DROP TABLE)\b/i);
  });

  it("parte 2: o portão deixa sair primeiro quem não tem client_id e só abre as turmas", () => {
    const body = gate.slice(gate.indexOf("AS $$"), gate.indexOf("$$;"));
    const firstStatement = body.replace(/--[^\n]*\n/g, "").match(/BEGIN\s+(IF [^\n]+)/)?.[1];
    expect(firstStatement).toBe("IF (SELECT auth.jwt() ->> 'client_id') IS NULL THEN");
    const paths = [...body.matchAll(/'(\/[a-z0-9_/]+)'/g)].map((m) => m[1]);
    const readable = readableTables();
    expect(new Set(paths)).toEqual(new Set(readable.flatMap((t) => [`/${t}`, `/rest/v1/${t}`])));
    expect(body).toMatch(/IN \('GET', 'HEAD'\)/);
    expect(body).toMatch(/ERRCODE = '42501'/);
  });

  it("parte 2: não substitui outro portão e recarrega a configuração da API", () => {
    expect(gate).toMatch(/current_gate <> 'public\.siga_api_pre_request'/);
    expect(gate).toMatch(
      /ALTER ROLE authenticator SET pgrst\.db_pre_request = ''public\.siga_api_pre_request''/,
    );
    expect(gate).toMatch(/NOTIFY pgrst, 'reload config';\s*$/);
    expect(gate).toMatch(/GRANT EXECUTE ON FUNCTION public\.siga_api_pre_request\(\) TO anon/);
  });
});
