import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { newMerchantTransactionId } from "@/lib/appypay.server";

/** Análise 23, P2-6: o identificador da transacção usava Math.random. */
describe("identificador da transacção AppyPay", () => {
  it("tem até 15 caracteres alfanuméricos e começa por S", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(newMerchantTransactionId()).toMatch(/^S[0-9A-Z]{1,14}$/);
    }
  });

  it("não se repete num lote no mesmo instante", () => {
    const ids = new Set(Array.from({ length: 500 }, () => newMerchantTransactionId()));
    expect(ids.size).toBe(500);
  });

  it("a parte aleatória vem do gerador criptográfico", () => {
    const source = readFileSync(resolve(process.cwd(), "src/lib/appypay.server.ts"), "utf8");
    const fn = source.slice(source.indexOf("export function newMerchantTransactionId"));
    expect(fn).toMatch(/crypto\.getRandomValues/);
    expect(fn).not.toMatch(/Math\.random/);
  });
});
