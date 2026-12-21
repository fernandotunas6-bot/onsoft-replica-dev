import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { loginAccountKey } from "@/features/access/bi-login";
import { normalizeAngolaIdentity } from "@/lib/angola-identity";

/**
 * Análise 23, P3-1: o limite por conta contava o identificador tal como foi escrito, mas a
 * procura normaliza-o. Três grafias do mesmo B.I. eram três contadores de 10 tentativas.
 */
describe("chave do limite de tentativas por conta", () => {
  it("as grafias do mesmo B.I. contam na mesma conta", () => {
    const keys = [
      "004212984LA042",
      "004 212 984 LA 042",
      "0042-12984-LA042",
      " 004212984la042 ",
    ].map(loginAccountKey);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toBe(normalizeAngolaIdentity("004212984LA042"));
  });

  it("telefone com espaços e pontos também", () => {
    expect(loginAccountKey("923 456.789")).toBe(loginAccountKey("923456789"));
  });

  it("e-mail em minúsculas, sem mexer no resto", () => {
    expect(loginAccountKey("  Ana.Silva@Escola.AO ")).toBe("ana.silva@escola.ao");
  });

  it("o login usa a mesma chave", () => {
    const source = readFileSync(resolve(process.cwd(), "src/features/access/server.ts"), "utf8");
    expect(source).toContain("bi_login_identifier:${loginAccountKey(data.identifier)}");
    expect(source).not.toContain("bi_login_identifier:${data.identifier.trim().toLowerCase()}");
  });
});
