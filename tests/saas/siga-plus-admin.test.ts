import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  accessOf,
  isFull,
  sortSchools,
  studentLimit,
  summarize,
  type SigaPlusSchool,
} from "../../painel/admin/src/app/(dashboard)/siga-plus/model";
import { fetchSigaPlusHealth } from "../../painel/admin/src/app/(dashboard)/siga-plus/health";

/** A aplicação SIGA Plus (repositório SIGA-Plus, `escola.<domínio>`) gerida pelo ADMIN. */
const sga = vi.hoisted(() => ({ rows: [] as unknown[], select: "" }));
vi.mock("@/integrations/supabase/sga-admin", () => ({
  loadSgaAdminClient: async () => ({
    from: () => ({
      select: (columns: string) => {
        sga.select = columns;
        return { order: async () => ({ data: sga.rows, error: null }) };
      },
    }),
  }),
}));

const school = (patch: Partial<SigaPlusSchool> = {}): SigaPlusSchool => ({
  id: "t1",
  name: "Colégio",
  slug: "colegio",
  in_siga_plus: true,
  access_block: null,
  active_students_count: 10,
  max_students: 500,
  ...patch,
});

describe("lista de escolas do ADMIN", () => {
  const list = async (...rows: unknown[]) => {
    sga.rows = rows;
    const { fetchAllTenants } = await import("@/features/saas/platform-ops");
    return fetchAllTenants();
  };

  it("diz se a escola tem entrada na aplicação e porque é que ela só consulta", async () => {
    const [active, suspended, expired, cancelled] = await list(
      { id: "t1", status: "active", schools: { status: "active" } },
      { id: "t2", status: "suspended", schools: [{ status: "setup" }] },
      {
        id: "t3",
        status: "active",
        subscription_status: "trialing",
        trial_ends_at: "2026-11-04T10:10:18Z",
        schools: null,
      },
      { id: "t4", status: "cancelled", schools: { status: "active" } },
    );
    expect(active).toMatchObject({ in_siga_plus: true, access_block: null });
    expect(suspended).toMatchObject({ in_siga_plus: true, access_block: "suspended" });
    expect(expired).toMatchObject({ in_siga_plus: false, access_block: "trial_expired" });
    expect(cancelled).toMatchObject({ in_siga_plus: false, access_block: "cancelled" });
    expect(active).not.toHaveProperty("schools");
    expect(sga.select).toContain("schools!schools_tenant_id_fkey(status)");
  });

  it("uma escola arquivada não se abre", async () => {
    const [row] = await list({ id: "t1", status: "active", schools: { status: "archived" } });
    expect(row.in_siga_plus).toBe(false);
  });
});

describe("página Aplicação SIGA Plus", () => {
  it("traduz o estado de cada escola na aplicação", () => {
    expect(accessOf(school())).toEqual({ tone: "ok", label: "Grava", reason: null });
    expect(accessOf(school({ access_block: "past_due" }))).toEqual({
      tone: "warning",
      label: "Só consulta",
      reason: "Pagamento em atraso",
    });
    // Um motivo novo do servidor nunca passa por «Grava».
    expect(accessOf(school({ access_block: "novo" })).tone).toBe("warning");
    expect(accessOf(school({ in_siga_plus: false })).tone).toBe("off");
    expect(accessOf(school({ in_siga_plus: false, access_block: "cancelled" })).reason).toBe(
      "Assinatura cancelada",
    );
  });

  it("o limite da escola vale antes do limite do plano, e zero é sem limite", () => {
    expect(studentLimit(school({ max_students: 800, plans: { max_students: 200 } }))).toBe(800);
    expect(studentLimit(school({ max_students: null, plans: { max_students: 200 } }))).toBe(200);
    expect(studentLimit(school({ max_students: 0, plans: { max_students: 200 } }))).toBeNull();
    expect(isFull(school({ active_students_count: 500 }))).toBe(true);
    expect(isFull(school({ active_students_count: 500, max_students: 0 }))).toBe(false);
  });

  it("conta e põe primeiro as que pedem atenção", () => {
    const rows = [
      school({ id: "a", name: "Zaire" }),
      school({ id: "b", name: "Bié", active_students_count: 500 }),
      school({ id: "c", name: "Uíge", access_block: "suspended" }),
      school({ id: "d", name: "Ambriz", in_siga_plus: false }),
    ];
    expect(sortSchools(rows).map((s) => s.id)).toEqual(["c", "b", "d", "a"]);
    expect(summarize(rows)).toEqual({ total: 4, writing: 2, readOnly: 1, full: 1 });
  });
});

describe("endereço e estado da aplicação", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NODE_ENV", "production");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("abre a entrada da escola, no domínio da plataforma", async () => {
    vi.stubEnv("NEXT_PUBLIC_PLATFORM_DOMAIN", "");
    const { getSigaPlusUrl } = await import("../../painel/admin/src/lib/ecosystem-urls");
    expect(getSigaPlusUrl()).toBe("https://escola.portal-siga.com/app");
    expect(getSigaPlusUrl("colegio-lar")).toBe("https://escola.portal-siga.com/e/colegio-lar");
  });

  const health = async (answer: (init?: RequestInit) => Promise<Response>) => {
    const asked: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      asked.push({ url, init });
      return answer(init);
    });
    return { result: await fetchSigaPlusHealth("https://escola.portal-siga.com"), asked };
  };

  it("lê a versão publicada, sem mandar a sessão do operador", async () => {
    const { result, asked } = await health(async () =>
      Response.json({
        ok: true,
        validacao: true,
        versao: "2026.12.25-abc1234",
        publicada: "2026-12-25T10:00:00Z",
      }),
    );
    expect(result).toEqual({
      state: "up",
      ready: true,
      version: "2026.12.25-abc1234",
      publishedAt: "2026-12-25T10:00:00Z",
    });
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toBe("https://escola.portal-siga.com/api/saude");
    expect(asked[0].init).toMatchObject({ credentials: "omit" });
    expect(asked[0].init?.headers).toBeUndefined();
  });

  it("não diz «No ar» quando só sabe que respondeu, nem quando não respondeu", async () => {
    const mute = await health(async (init) => {
      if (init?.mode === "no-cors") return new Response(null);
      throw new TypeError("CORS");
    });
    expect(mute.result.state).toBe("mute");
    const down = await health(async () => {
      throw new TypeError("rede");
    });
    expect(down.result.state).toBe("down");
  });
});
