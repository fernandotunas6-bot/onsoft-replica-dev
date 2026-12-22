import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Análise 22 (P2-2) e 23 (P3-7): as acções do GitHub iam por etiqueta (`@v4`), que o dono da
 * acção pode mover para outro código. O job de publicação corre com os segredos da Cloudflare
 * e da Supabase: uma acção trocada por baixo da etiqueta lia-os. Cada `uses:` fica no SHA do
 * commit, com a versão em comentário para quem a actualizar (docs/SECURITY.md, secção 5).
 */
const dir = join(process.cwd(), ".github/workflows");
const workflows = readdirSync(dir)
  .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
  .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") }));

describe("acções do GitHub fixadas por SHA", () => {
  it("todos os uses: apontam para um commit, com a versão em comentário", () => {
    const loose: string[] = [];
    for (const { name, text } of workflows) {
      for (const line of text.split("\n")) {
        const match = line.match(/^\s*(?:-\s*)?uses:\s*(\S+)(.*)$/);
        if (!match) continue;
        const [, target, rest] = match;
        if (target!.startsWith("./")) continue;
        if (!/^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@[0-9a-f]{40}$/.test(target!)) {
          loose.push(`${name}: ${target}`);
        } else if (!/^\s+#\s+\S+/.test(rest ?? "")) {
          loose.push(`${name}: ${target} (sem a versão em comentário)`);
        }
      }
    }
    expect(loose).toEqual([]);
  });

  it("o rust-toolchain diz a toolchain, que deixou de vir do nome da referência", () => {
    for (const { name, text } of workflows) {
      const blocks = text.split(/\n(?=\s*- )/).filter((b) => b.includes("dtolnay/rust-toolchain@"));
      for (const block of blocks) expect(block, name).toMatch(/\n\s+toolchain: \S+/);
    }
  });
});
