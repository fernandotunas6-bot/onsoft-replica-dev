import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Análise 23, P3-3: duas leituras de presenças criavam sessões na base com a guarda de
 * leitura. Uma escola suspensa, ou uma conta só com «Leitura» em Pedagógica, gravava.
 */
const source = readFileSync(
  resolve(process.cwd(), "src/features/pedagogica/attendance-server.ts"),
  "utf8",
);

function body(name: string) {
  const start = source.indexOf(`export const ${name} = createServerFn`);
  expect(start, name).toBeGreaterThan(-1);
  const next = source.indexOf("export const ", start + 1);
  return source.slice(start, next === -1 ? undefined : next);
}

describe("presenças: criar sessões pede a guarda de escrita", () => {
  it("folha de chamada: a guarda de escrita vem antes do insert da sessão", () => {
    const fn = body("getAttendanceCallSheet");
    const guard = fn.indexOf('requireSgaWriterForWrite("pedagogica"');
    const insert = fn.search(/\.from\("siga_attendance_sessions"\)\s*\.insert\(/);
    expect(guard).toBeGreaterThan(-1);
    expect(insert).toBeGreaterThan(guard);
  });

  it("aulas do dia: o upsert das sessões só corre com a guarda de escrita", () => {
    const fn = body("listTeacherAttendanceSessions");
    const guard = fn.indexOf('requireSgaWriterForWrite("pedagogica"');
    const upsert = fn.indexOf('.from("siga_attendance_sessions").upsert(');
    expect(guard).toBeGreaterThan(-1);
    expect(upsert).toBeGreaterThan(guard);
    expect(fn).toMatch(/if \(canOpenSessions\) \{\s*const \{ error: createError \}/);
  });
});
