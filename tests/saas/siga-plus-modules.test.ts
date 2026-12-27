import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ModulesError,
  describe as describeModule,
  fetchModules,
  formOf,
  needsCode,
  needsConfirmation,
  readForm,
  saveRule,
  type PlatformModule,
  type SchoolModules,
} from "../../painel/admin/src/app/(dashboard)/siga-plus/modules";

/** Os módulos que cada escola pode ter na aplicação SIGA Plus, regulados pelo ADMIN. */
const ORIGIN = "https://escola.portal-siga.com";
const audiofone: PlatformModule = {
  codigo: "audiofone",
  nome: "Audiofone",
  diz: "Anúncios nas colunas da escola.",
  regra: "livre",
  ate: null,
  nota: null,
  origem: null,
  ajustes: {},
  ajusta: [{ c: "avisos", nome: "Avisos gravados, no máximo", de: 1, ate: 200, omissao: 40 }],
  ligadas: 1,
  excepcoes: 1,
};
const school: SchoolModules = {
  conta: "t1",
  nome: "Colégio",
  pedidos: [],
  modulos: {
    audiofone: {
      ligado: false,
      regra: "fechado",
      ate: "2027-01-31",
      nota: "Em breve",
      origem: "escola",
      ajustes: { avisos: 60 },
    },
  },
};
const answer = (body: unknown, status = 200) =>
  vi.fn(async (_url: string, _init: RequestInit) => Response.json(body, { status }));

afterEach(() => vi.unstubAllGlobals());

describe("a mesma rota da aplicação, com a sessão da pessoa", () => {
  it("lê sem cookies e com o token", async () => {
    const fetcher = answer({ hoje: "2026-12-27", modulos: [], escolas: [], regras: [] });
    vi.stubGlobal("fetch", fetcher);
    await fetchModules(ORIGIN, "token");
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe(`${ORIGIN}/api/plataforma/modulos`);
    expect(init).toMatchObject({
      method: "GET",
      credentials: "omit",
      headers: { Authorization: "Bearer token" },
    });
  });

  it("diz o que o servidor pediu: confirmar os que vão atrás, ou o código", async () => {
    const rule = { modulo: "comunicacoes", conta: null, regra: "fechado" as const };
    const refused = async (error: string) => {
      vi.stubGlobal("fetch", answer({ error, mensagem: "Leia isto." }, 409));
      return saveRule(ORIGIN, "token", rule).catch((e: unknown) => e);
    };
    const dependents = await refused("dependentes");
    expect([
      needsConfirmation(dependents),
      needsCode(dependents),
      (dependents as Error).message,
    ]).toEqual([true, false, "Leia isto."]);
    expect(needsCode(await refused("exige_confirmacao"))).toBe(true);
    expect(needsCode(await refused("exige_2fa"))).toBe(true);
    expect(needsConfirmation(await refused("sem_permissao"))).toBe(false);
  });

  it("uma aplicação que não responde não passa por «sem módulos»", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const error = await fetchModules(ORIGIN).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModulesError);
    expect((error as ModulesError).code).toBe("sem_resposta");
  });
});

describe("a regra de um módulo", () => {
  it("abre com a que vale agora, ou limpa quando se responde a um pedido", () => {
    expect(formOf(audiofone, school.modulos.audiofone)).toEqual({
      regra: "fechado",
      ate: "2027-01-31",
      nota: "Em breve",
      ajustes: { avisos: "60" },
    });
    expect(formOf(audiofone, school.modulos.audiofone, "livre")).toMatchObject({
      regra: "livre",
      ate: "",
      nota: "",
    });
  });

  it("só envia o que se preencheu, e diz o que está mal antes de enviar", () => {
    const form = { regra: "livre" as const, ate: "", nota: "  ", ajustes: { avisos: "" } };
    expect(readForm(audiofone, form, "2026-12-27")).toEqual({ body: { regra: "livre" } });
    expect(
      readForm(
        audiofone,
        { ...form, ate: "2027-01-01", nota: " Um  mês ", ajustes: { avisos: "60" } },
        "2026-12-27",
      ),
    ).toEqual({
      body: { regra: "livre", ate: "2027-01-01", nota: "Um mês", ajustes: { avisos: 60 } },
    });
    expect(readForm(audiofone, { ...form, ajustes: { avisos: "900" } }, "2026-12-27")).toEqual({
      error: "Avisos gravados, no máximo: entre 1 e 200.",
    });
    expect(readForm(audiofone, { ...form, ate: "2026-12-26" }, "2026-12-27")).toEqual({
      error: "A data em que a regra acaba já passou.",
    });
  });

  it("resume-se numa linha, em todas as escolas ou numa", () => {
    expect(describeModule(audiofone)).toBe("Ligado em 1 escola · 1 com regra própria");
    expect(describeModule(audiofone, school)).toBe(
      "Desligado · regra só desta escola · até 31/01/2027",
    );
  });
});
