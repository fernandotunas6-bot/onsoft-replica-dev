import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCKOUT_MS, MAX_FAILURES, OUTBOX_KEY, PortalVault } from "../src/vault";
import { fakeDevice, tempDir } from "./helpers";

// scrypt mais leve nos testes; a app usa N=2^16.
const FAST = { N: 2 ** 10, r: 8, p: 1 };

function vaultIn(dir: string, device = fakeDevice(), now: () => number = Date.now) {
  return new PortalVault(join(dir, "siga-portal.vault"), device, FAST, now);
}

describe("cofre do posto (portal_vault_*)", () => {
  it("o primeiro PIN cria o cofre e grava logo o ficheiro", async () => {
    const dir = tempDir();
    const vault = vaultIn(dir);
    expect(vault.exists()).toBe(false);
    await vault.unlock("123456");
    expect(vault.exists()).toBe(true);
    expect(vault.isOpen()).toBe(true);
  });

  it("PIN curto, vazio ou de outro tipo é recusado", async () => {
    const vault = vaultIn(tempDir());
    for (const pin of ["12345", "      ", "", 123456, null]) {
      await expect(vault.unlock(pin)).rejects.toThrow("pelo menos 6 caracteres");
    }
  });

  it("guarda, lê e apaga; sobrevive a fechar e abrir com o mesmo PIN", async () => {
    const dir = tempDir();
    const vault = vaultIn(dir);
    await vault.unlock("pin-do-posto");
    await vault.set("sb-abc-auth-token", '{"access_token":"segredo"}');
    await vault.set("outra", "x");
    await vault.remove("outra");
    vault.lock();
    expect(() => vault.get("sb-abc-auth-token")).toThrow("O cofre está fechado.");

    const reopened = vaultIn(dir);
    await reopened.unlock("pin-do-posto");
    expect(reopened.get("sb-abc-auth-token")).toBe('{"access_token":"segredo"}');
    expect(reopened.get("outra")).toBeNull();
  });

  it("o ficheiro não tem os segredos em claro", async () => {
    const dir = tempDir();
    const vault = vaultIn(dir);
    await vault.unlock("pin-do-posto");
    await vault.set("sessao", "TOKEN-MUITO-SECRETO");
    const raw = readFileSync(join(dir, "siga-portal.vault"), "utf8");
    expect(raw).not.toContain("TOKEN-MUITO-SECRETO");
    expect(raw).not.toContain("sessao");
    expect(JSON.parse(raw).wrap).toBe("device");
  });

  it("PIN errado não abre; 5 seguidos bloqueiam 1 minuto", async () => {
    const dir = tempDir();
    await vaultIn(dir).unlock("pin-certo");
    let now = 1_000_000;
    const vault = vaultIn(dir, fakeDevice(), () => now);
    for (let i = 0; i < MAX_FAILURES; i++) {
      await expect(vault.unlock("pin-errado")).rejects.toThrow("PIN incorrecto");
    }
    await expect(vault.unlock("pin-certo")).rejects.toThrow("Aguarde 60 s");
    now += LOCKOUT_MS;
    await vault.unlock("pin-certo");
    expect(vault.isOpen()).toBe(true);
  });

  it("copiado para outra conta do computador, não abre nem deixa tentar PINs", async () => {
    const dir = tempDir();
    await vaultIn(dir, fakeDevice("conta-a")).unlock("pin-certo");
    const elsewhere = vaultIn(dir, fakeDevice("conta-b"));
    await expect(elsewhere.unlock("pin-certo")).rejects.toThrow("noutro computador");
    // Não conta como PIN errado: não há nada a adivinhar aqui.
    for (let i = 0; i < MAX_FAILURES + 1; i++) {
      await expect(elsewhere.unlock("pin-certo")).rejects.toThrow("noutro computador");
    }
  });

  it("ficheiro danificado: erro claro, sem o apagar", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "siga-portal.vault"), "{lixo");
    await expect(vaultIn(dir).unlock("pin-certo")).rejects.toThrow("danificado");
    expect(readFileSync(join(dir, "siga-portal.vault"), "utf8")).toBe("{lixo");
  });

  it("«Esqueci o PIN» apaga o cofre; o PIN seguinte cria outro vazio", async () => {
    const dir = tempDir();
    const vault = vaultIn(dir);
    await vault.unlock("pin-antigo");
    await vault.set("sessao", "x");
    vault.reset();
    expect(vault.exists()).toBe(false);
    await vault.unlock("pin-novo");
    expect(vault.get("sessao")).toBeNull();
  });

  it("valores acima de 64 KiB não entram", async () => {
    const vault = vaultIn(tempDir());
    await vault.unlock("pin-do-posto");
    await expect(vault.set("grande", "x".repeat(64 * 1024 + 1))).rejects.toThrow(
      "demasiado grande",
    );
  });

  it("actualizar: recusa com o cofre fechado ou com lançamentos na fila", async () => {
    const dir = tempDir();
    const vault = vaultIn(dir);
    expect(() => vault.ensureUpdateSafe()).not.toThrow(); // posto sem cofre
    await vault.unlock("pin-do-posto");
    expect(() => vault.ensureUpdateSafe()).not.toThrow();
    await vault.set(OUTBOX_KEY, "[]");
    expect(() => vault.ensureUpdateSafe()).toThrow("lançamentos no cofre offline");
    await vault.remove(OUTBOX_KEY);
    vault.lock();
    expect(() => vault.ensureUpdateSafe()).toThrow("Desbloqueie o cofre");
  });

  it("gravações seguidas não se perdem", async () => {
    const dir = tempDir();
    const vault = vaultIn(dir);
    await vault.unlock("pin-do-posto");
    await Promise.all(Array.from({ length: 20 }, (_, i) => vault.set(`k${i}`, String(i))));
    const reopened = vaultIn(dir);
    await reopened.unlock("pin-do-posto");
    for (let i = 0; i < 20; i++) expect(reopened.get(`k${i}`)).toBe(String(i));
  });
});
