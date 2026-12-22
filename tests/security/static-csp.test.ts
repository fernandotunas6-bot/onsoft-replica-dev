import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  APPS,
  applyStaticCsp,
  inlineHandlers,
  inlineScriptHashes,
  withStaticCsp,
} from "../../scripts/siga/static-csp.mjs";

/**
 * WEB, ADMIN e DOC partilham o domínio do cookie de sessão do SIGA e não tinham
 * `script-src`: um XSS numa delas lia a sessão (análise 23, P1-3). O build de cada uma
 * termina a escrever em cada página uma CSP com os hashes dos seus scripts em linha.
 */
const hash = (text: string) =>
  `'sha256-${createHash("sha256").update(text, "utf8").digest("base64")}'`;
const page = (body: string, head = '<meta charset="utf-8">') =>
  `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const policyOf = (html: string) =>
  /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1] ?? "";

const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function outDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "siga-csp-"));
  temporary.push(dir);
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

describe("CSP de scripts das apps estáticas", () => {
  it("dá um hash a cada script em linha; ficheiros e blocos de dados não precisam", () => {
    const html = page(
      `<script>a()</script><script async src="/x.js"></script><script type="module">b()</script>` +
        `<script type="application/ld+json">{"a":1}</script><script id="a>b">a()</script>` +
        `<script>c()\r\nd()</script>`,
    );
    // Repetido uma vez só; CRLF conta como LF, que é o que o browser vê.
    expect(inlineScriptHashes(html)).toEqual([hash("a()"), hash("b()"), hash("c()\nd()")]);
  });

  it("a política vem antes de qualquer script e nunca abre 'unsafe-inline' nem tudo", () => {
    const html = withStaticCsp(page("<script>a()</script>"), ["https://hcaptcha.com"]);
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"));
    expect(html).toMatch(/<head><meta charset="utf-8"><meta http-equiv/);
    expect(policyOf(html)).toBe(
      `script-src 'self' https://static.cloudflareinsights.com https://hcaptcha.com ${hash("a()")}; object-src 'none'; base-uri 'self'`,
    );
    expect(policyOf(html)).not.toMatch(/unsafe-|\s\*[\s;]|https:[\s;]|data:/);
  });

  it("repetir o passo não acumula políticas", () => {
    const once = withStaticCsp(page("<script>a()</script>"));
    expect(withStaticCsp(once)).toBe(once);
  });

  it("um script antes do <head> escapava à política: falha", () => {
    expect(() => withStaticCsp("<script>a()</script><head></head>")).toThrow(/antes do <head>/);
    expect(() => withStaticCsp("<p>sem cabeça</p>")).toThrow(/sem <head>/);
  });

  it("acusa on…= e javascript:, que a política bloqueava em silêncio", () => {
    expect(inlineHandlers(page('<button onclick="a()">x</button>'))).toHaveLength(1);
    expect(inlineHandlers(page('<a href="javascript:a()">x</a>'))).toHaveLength(1);
    // Texto sobre onclick e atributos parecidos não são código.
    expect(
      inlineHandlers(page('<p title="usa onclick=x">onclick=</p><div data-on="1"></div>')),
    ).toEqual([]);
  });

  it("escreve em todas as páginas, com hashes de cada uma", () => {
    const dir = outDir({
      "index.html": page("<script>um()</script>"),
      "site/blog.html": page("<script>dois()</script>"),
      "app.js": "1",
    });
    expect(applyStaticCsp(dir)).toBe(2);
    expect(policyOf(readFileSync(join(dir, "index.html"), "utf8"))).toContain(hash("um()"));
    const blog = policyOf(readFileSync(join(dir, "site/blog.html"), "utf8"));
    expect(blog).toContain(hash("dois()"));
    expect(blog).not.toContain(hash("um()"));
  });

  it("sem páginas, ou com uma página má, falha e não deixa a pasta a meio", () => {
    expect(() => applyStaticCsp(outDir({ "app.js": "1" }))).toThrow(/nenhuma página/);
    const good = page("<p>ok</p>");
    const dir = outDir({ "a.html": good, "b.html": page('<img onerror="x()" src="y">') });
    expect(() => applyStaticCsp(dir)).toThrow(/b\.html/);
    expect(readFileSync(join(dir, "a.html"), "utf8")).toBe(good);
  });

  it("o Google Tag Manager só entra quando o build leva um identificador", () => {
    const without = outDir({ "index.html": page(""), "app.js": 'const id = "";' });
    const withId = outDir({ "index.html": page(""), "app.js": 'const id="GTM-ABC1234";' });
    applyStaticCsp(without);
    applyStaticCsp(withId);
    expect(policyOf(readFileSync(join(without, "index.html"), "utf8"))).not.toContain("google");
    expect(policyOf(readFileSync(join(withId, "index.html"), "utf8"))).toContain(
      "https://www.googletagmanager.com",
    );
  });

  it("o build de cada app acaba neste passo, seja qual for a via de publicação", () => {
    for (const app of Object.keys(APPS)) {
      const { scripts } = JSON.parse(
        readFileSync(resolve(process.cwd(), `painel/${app}/package.json`), "utf8"),
      ) as { scripts: Record<string, string> };
      expect(scripts["build"], app).toMatch(
        new RegExp(` && node \\.\\./\\.\\./scripts/siga/static-csp\\.mjs ${app}$`),
      );
    }
  });

  it("os scripts externos que o WEB injecta estão na política dele", () => {
    const captcha = readFileSync(
      resolve(process.cwd(), "painel/web/src/components/signup-captcha.tsx"),
      "utf8",
    );
    expect(captcha).toContain('script.src = "https://js.hcaptcha.com/');
    expect(APPS.web.scripts).toContain("https://*.hcaptcha.com");
    // O excerto em linha da Google não teria hash: o GTM carrega-se como ficheiro.
    const analytics = readFileSync(
      resolve(process.cwd(), "painel/web/src/utils/analytics.ts"),
      "utf8",
    );
    expect(analytics).not.toMatch(/gtmScript\.(innerHTML|text)/);
    expect(analytics).toContain("gtmScript.src = `https://www.googletagmanager.com/gtm.js");
  });
});
