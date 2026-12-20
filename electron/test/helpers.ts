import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";
import type { DeviceProtection } from "../src/vault";

const dirs: string[] = [];

export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "siga-electron-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * Imitação da protecção do sistema: XOR com a «conta» do computador. Outra conta
 * (outro `owner`) não abre o que esta protegeu.
 */
export function fakeDevice(owner = "conta-a", available = true): DeviceProtection {
  const mask = Buffer.from(owner.padEnd(32, "#"));
  const xor = (data: Buffer) => Buffer.from(data.map((byte, i) => byte ^ mask[i % mask.length]));
  return {
    available: () => available,
    protect: (data) => Buffer.concat([Buffer.from(`${owner}:`), xor(data)]),
    unprotect: (data) => {
      const prefix = Buffer.from(`${owner}:`);
      if (!data.subarray(0, prefix.length).equals(prefix)) throw new Error("outra conta");
      return xor(data.subarray(prefix.length));
    },
  };
}
