import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Contas com vários papéis na mesma escola (análise 23, P2-1): o papel principal segue uma
 * ordem fixa, igual no servidor e na base, e as guardas aceitam qualquer papel da pessoa,
 * fazendo a operação com o mais alto que ela admite. Antes o papel vinha da ordem da base.
 */
const base = vi.hoisted(() => ({
  memberRoles: [] as Array<{ membership_id: string; roles: { code: string; name: string } }>,
  grant: null as string | null,
}));

vi.mock("@/integrations/supabase/chunked-in-client", () => ({
  chunkedInClient: (client: unknown) => client,
}));
vi.mock("@/integrations/supabase/client.server", () => {
  const rows = (table: string) => {
    if (table === "school_memberships") {
      return [{ id: "m1", school_id: "s1", status: "active", created_at: "2026-01-01" }];
    }
    if (table === "schools") return [{ id: "s1", name: "Escola A", tenants: { slug: "a" } }];
    if (table === "member_roles") return base.memberRoles;
    return [];
  };
  const from = (table: string) => {
    const result = () => ({ data: rows(table), error: null });
    const chain = {
      select: () => chain,
      eq: () => chain,
      in: () => chain,
      order: () => chain,
      maybeSingle: async () => ({
        data: table === "staff_module_grants" && base.grant ? { level: base.grant } : null,
        error: null,
      }),
      then: (ok: (value: unknown) => unknown, ko?: (reason: unknown) => unknown) =>
        Promise.resolve(result()).then(ok, ko),
    };
    return chain;
  };
  return { supabaseAdmin: { from } };
});

const { APP_ROLE_PRECEDENCE } = await import("@/features/auth/access-policy");
const { listUserSchoolMemberships, mapSgaRoleCode, sortRolesByPrecedence } =
  await import("@/integrations/supabase/sga");
const { actingRole, requireSgaWriter, requireSgaWriterFor } =
  await import("@/integrations/supabase/sga-admin");
const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

const role = (code: string) => ({ membership_id: "m1", roles: { code, name: code } });

beforeEach(() => {
  base.memberRoles = [];
  base.grant = null;
});

describe("ordem fixa dos papéis (análise 23, P2-1)", () => {
  it("é a mesma que a da base (20261221110000_school_roles_union.sql)", () => {
    expect(APP_ROLE_PRECEDENCE).toEqual([
      "Administrador",
      "Secretaria",
      "Tesouraria",
      "Professor",
      "Encarregado",
      "Aluno",
      "Utilizador",
    ]);
    const sql = readFileSync(
      resolve(__dirname, "../../supabase/migrations/20261221110000_school_roles_union.sql"),
      "utf8",
    );
    for (const [codes, rank] of [
      [["owner", "admin", "administrador"], 0],
      [["secretary", "secretaria"], 1],
      [["treasury", "tesouraria", "finance"], 2],
      [["teacher", "professor"], 3],
      [["guardian", "encarregado", "parent"], 4],
      [["student", "aluno"], 5],
    ] as const) {
      for (const code of codes) expect(sql).toContain(`WHEN '${code}' THEN ${rank}`);
    }
    expect(sql.match(/ELSE 6 END,\s+lower\(btrim\(r\.code\)\), mr\.role_id/g)).toHaveLength(2);
    // O papel de cada código: o mesmo no servidor (mapSgaRoleCode) e nas duas funções da base
    // (sga_app_role, o principal; sga_has_app_role, qualquer um).
    for (const code of [
      "owner",
      "admin",
      "administrador",
      "secretary",
      "secretaria",
      "treasury",
      "tesouraria",
      "finance",
      "teacher",
      "professor",
      "guardian",
      "encarregado",
      "parent",
      "student",
      "aluno",
    ]) {
      const role = mapSgaRoleCode(code);
      expect(role, code).not.toBe("Utilizador");
      expect(sql.split(`WHEN '${code}' THEN '${role}'`), code).toHaveLength(3);
    }
    expect(mapSgaRoleCode("coordenador")).toBe("Utilizador");
    expect(sql.match(/ELSE 'Utilizador' END/g)).toHaveLength(2);
  });

  it("ordena pelo papel e, no mesmo papel, pelo código", () => {
    const codes = (list: string[]) =>
      sortRolesByPrecedence(list.map((code) => ({ code }))).map((r) => r.code);
    expect(codes(["teacher", "secretaria"])).toEqual(["secretaria", "teacher"]);
    expect(codes(["secretaria", "teacher"])).toEqual(["secretaria", "teacher"]);
    expect(codes(["coordenador", "student", "Owner "])).toEqual([
      "Owner ",
      "student",
      "coordenador",
    ]);
    expect(codes(["treasury", "finance"])).toEqual(["finance", "treasury"]);
  });

  it("professora e secretária: o mesmo papel principal nas duas ordens da base", async () => {
    for (const order of [
      ["teacher", "secretaria"],
      ["secretaria", "teacher"],
    ]) {
      base.memberRoles = order.map(role);
      const [membership] = await listUserSchoolMemberships(supabaseAdmin as never, "u1");
      expect(membership).toMatchObject({
        roleCode: "secretaria",
        appRole: "Secretaria",
        allAppRoles: ["Secretaria", "Professor"],
      });
    }
  });

  it("a guarda aceita qualquer papel da pessoa e faz a operação com o mais alto admitido", () => {
    const both = { appRole: "Secretaria", allAppRoles: ["Secretaria", "Professor"] } as const;
    expect(actingRole(both, ["Administrador", "Secretaria"])).toBe("Secretaria");
    expect(actingRole(both, ["Professor"])).toBe("Professor");
    expect(actingRole(both, ["Administrador", "Secretaria", "Professor"])).toBe("Secretaria");
    expect(actingRole(both, ["Administrador", "Tesouraria"])).toBeNull();
    // Sem a lista de papéis, conta o principal.
    expect(actingRole({ appRole: "Tesouraria", allAppRoles: [] }, ["Tesouraria"])).toBe(
      "Tesouraria",
    );
  });

  it("requireSgaWriter e requireSgaWriterFor passam nas duas ordens e devolvem o papel da operação", async () => {
    for (const order of [
      ["teacher", "secretaria"],
      ["secretaria", "teacher"],
    ]) {
      base.memberRoles = order.map(role);
      await expect(requireSgaWriter("u1", ["Professor"], "s1")).resolves.toMatchObject({
        appRole: "Professor",
        allAppRoles: ["Secretaria", "Professor"],
      });
      await expect(
        requireSgaWriter("u1", ["Administrador", "Secretaria"], "s1"),
      ).resolves.toMatchObject({ appRole: "Secretaria" });
      await expect(
        requireSgaWriterFor("pedagogica", "u1", ["Administrador", "Professor"], "s1"),
      ).resolves.toMatchObject({ appRole: "Professor" });
      await expect(requireSgaWriter("u1", ["Tesouraria"], "s1")).rejects.toThrow(
        "Sem permissão para esta operação na escola.",
      );
    }
  });

  it("a permissão «Nenhum» do módulo continua a bloquear, qualquer que seja o papel", async () => {
    base.memberRoles = ["teacher", "secretaria"].map(role);
    base.grant = "Nenhum";
    await expect(
      requireSgaWriterFor("pedagogica", "u1", ["Administrador", "Professor"], "s1"),
    ).rejects.toThrow(/Pedagógica/);
  });
});
