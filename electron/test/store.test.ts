import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PortalStore } from "../src/store";
import { tempDir } from "./helpers";

describe("definições do posto (portal_store_*)", () => {
  it("guarda, lê e apaga no mesmo ficheiro", () => {
    const dir = tempDir();
    const file = join(dir, "siga-portal.json");
    const store = new PortalStore(file);
    expect(store.get("siga-desktop-settings")).toBeNull();
    store.set("siga-desktop-settings", { turnstileIp: "192.168.1.9" });
    expect(new PortalStore(file).get("siga-desktop-settings")).toEqual({
      turnstileIp: "192.168.1.9",
    });
    expect(store.delete("siga-desktop-settings")).toBe(true);
    expect(store.delete("siga-desktop-settings")).toBe(false);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({});
  });

  it("limites: chave, 64 KiB por valor e 256 chaves", () => {
    const store = new PortalStore(join(tempDir(), "s.json"));
    expect(() => store.set("../x", 1)).toThrow("Chave inválida.");
    expect(() => store.set("grande", "x".repeat(70_000))).toThrow("demasiado grande");
    for (let i = 0; i < 256; i++) store.set(`k${i}`, i);
    expect(() => store.set("mais-uma", 1)).toThrow("Limite");
    store.set("k0", "substituir continua a poder");
  });

  it("chaves herdadas do Object não passam por definições", () => {
    const store = new PortalStore(join(tempDir(), "s.json"));
    expect(store.get("constructor")).toBeNull();
    expect(store.get("toString")).toBeNull();
  });

  it("ficheiro danificado não é apagado em silêncio", () => {
    const file = join(tempDir(), "s.json");
    writeFileSync(file, "{lixo");
    expect(() => new PortalStore(file).get("a")).toThrow();
    expect(readFileSync(file, "utf8")).toBe("{lixo");
  });
});
