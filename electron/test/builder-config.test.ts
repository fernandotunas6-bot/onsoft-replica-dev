import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const builderYml = readFileSync(resolve(__dirname, "../electron-builder.yml"), "utf8");
const lines = builderYml.split("\n").filter((line) => !line.trimStart().startsWith("#"));

describe("instaladores e actualizações", () => {
  it("o editor do Windows vem do certificado, não fica escrito (análise 23, P2-3)", () => {
    // Fixo, o app-update.yml levava-o mesmo sem certificado e o electron-updater recusava
    // cada instalador seguinte (ERR_UPDATER_INVALID_SIGNATURE).
    expect(lines.some((line) => /^\s*publisherName\s*:/.test(line))).toBe(false);
    expect(lines.some((line) => /^\s*verifyUpdateCodeSignature\s*:\s*false/.test(line))).toBe(
      false,
    );
  });
});
