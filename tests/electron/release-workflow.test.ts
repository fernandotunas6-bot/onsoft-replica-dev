import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const electronPackage = JSON.parse(readFileSync("electron/package.json", "utf8")) as {
  version: string;
  main: string;
};
const electronRelease = readFileSync(".github/workflows/release-electron.yml", "utf8");
const tauriRelease = readFileSync(".github/workflows/release-desktop.yml", "utf8");
const publish = readFileSync(".github/workflows/publish-desktop-release.yml", "utf8");
const builder = readFileSync("electron/electron-builder.yml", "utf8");

describe("versões da app de computador", () => {
  it("a 2.x é Electron e a 1.x continua Tauri, cada uma com as suas tags", () => {
    expect(Number(electronPackage.version.split(".")[0])).toBeGreaterThanOrEqual(2);
    expect(electronRelease).toContain('"v[2-9].*"');
    expect(tauriRelease).toContain('"v1.*"');
    expect(tauriRelease).not.toMatch(/-\s+"v\*"/);
  });

  it("a tag tem de ser a versão de electron/package.json", () => {
    expect(electronRelease).toContain("require('./electron/package.json').version");
    expect(electronRelease).toContain("--draft");
  });

  it("entrega os nomes fixos que o site e o publish-desktop-release.yml esperam", () => {
    for (const file of [
      "SIGA-Desktop-Windows-x64-setup.exe",
      "SIGA-Desktop-macOS-universal.dmg",
      "SIGA-Desktop-Linux-x86_64.AppImage",
      "SIGA-Desktop-Linux-amd64.deb",
      "SIGA-Desktop-Linux-x86_64.rpm",
    ]) {
      expect(publish).toContain(file);
      expect(electronRelease).toContain(file);
    }
  });

  it("os rascunhos não chegam às escolas e o cofre não sai na desinstalação", () => {
    expect(builder).toContain("releaseType: draft");
    expect(builder).toContain("deleteAppDataOnUninstall: false");
    expect(builder).toMatch(/asarUnpack:[\s\S]*better-sqlite3-multiple-ciphers/);
  });
});
