import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  OFFICIAL_SUPABASE_HOST,
  isAllowedNavigation,
  isAllowedPopup,
  resolvePortalUrl,
  resolveSupabaseHost,
} from "../src/config";

const PORTAL = "https://portal-siga.com";

describe("endereços e navegação da janela", () => {
  it("na versão instalada o portal é sempre o oficial", () => {
    expect(resolvePortalUrl("https://ensaio.exemplo.ao", true).href).toBe(
      "https://portal-siga.com/",
    );
    expect(resolvePortalUrl(undefined, false).href).toBe("https://portal-siga.com/");
    expect(resolvePortalUrl("http://localhost:3006", false).origin).toBe("http://localhost:3006");
    expect(resolvePortalUrl("http://mal.example", false).href).toBe("https://portal-siga.com/");
    expect(resolvePortalUrl("lixo", false).href).toBe("https://portal-siga.com/");
  });

  it("dentro da janela: o portal e o login Google pelo Supabase", () => {
    expect(isAllowedNavigation("https://portal-siga.com/alunos", PORTAL)).toBe(true);
    expect(isAllowedNavigation("https://accounts.google.com/o/oauth2/v2/auth?x=1", PORTAL)).toBe(
      true,
    );
    expect(
      isAllowedNavigation(
        "https://xodgfmxiaunpamctfeea.supabase.co/auth/v1/authorize?provider=google",
        PORTAL,
      ),
    ).toBe(true);
  });

  it("o resto abre fora da app", () => {
    for (const url of [
      "https://xodgfmxiaunpamctfeea.supabase.co/rest/v1/students",
      "https://portal-siga.com.mal.example/",
      "http://portal-siga.com/",
      "https://u:p@accounts.google.com/",
      "https://exemplo.ao/",
      "file:///etc/passwd",
      "lixo",
    ]) {
      expect(isAllowedNavigation(url, PORTAL)).toBe(false);
    }
    expect(isAllowedPopup("https://accounts.google.com/gsi/select")).toBe(true);
    expect(isAllowedPopup("https://exemplo.ao/")).toBe(false);
  });

  it("só o login do projecto Supabase do SIGA abre na janela (análise 23, P3-2)", () => {
    // O /auth/v1/verify de outro projecto, com redirect_to para um site falso, era phishing
    // dentro da janela principal, sem barra de endereço.
    for (const url of [
      "https://atacante0000000000000.supabase.co/auth/v1/verify?type=magiclink&redirect_to=https://falso.ao",
      "https://xodgfmxiaunpamctfeea.supabase.co.mal.example/auth/v1/authorize",
      "https://xodgfmxiaunpamctfeea.supabase.co:8443/auth/v1/authorize",
    ]) {
      expect(isAllowedNavigation(url, PORTAL), url).toBe(false);
    }
    expect(
      isAllowedNavigation(`https://${OFFICIAL_SUPABASE_HOST}/auth/v1/callback?code=x`, PORTAL),
    ).toBe(true);
  });

  it("o login do Google passa pelas páginas da conta, não pelo que qualquer pessoa publica", () => {
    for (const url of [
      "https://accounts.google.com/v3/signin/identifier",
      "https://accounts.youtube.com/accounts/SetSID?continue=https://accounts.google.com/",
      "https://myaccount.google.com/interstitials/birthday",
      "https://gds.google.com/web/recoveryoptions",
    ]) {
      expect(isAllowedNavigation(url, PORTAL), url).toBe(true);
    }
    for (const url of [
      "https://docs.google.com/forms/d/e/x/viewform",
      "https://sites.google.com/view/siga-entrada",
      "https://script.google.com/macros/s/x/exec",
      "https://www.google.com/url?q=https://falso.ao",
      "http://accounts.google.com/v3/signin/identifier",
    ]) {
      expect(isAllowedNavigation(url, PORTAL), url).toBe(false);
    }
  });

  it("o projecto Supabase só muda em desenvolvimento", () => {
    const outro = "abcdefghijklmnopqrst.supabase.co";
    expect(resolveSupabaseHost(outro, true)).toBe(OFFICIAL_SUPABASE_HOST);
    expect(resolveSupabaseHost(outro, false)).toBe(outro);
    expect(resolveSupabaseHost("mal.example", false)).toBe(OFFICIAL_SUPABASE_HOST);
    expect(resolveSupabaseHost(undefined, false)).toBe(OFFICIAL_SUPABASE_HOST);
    expect(
      isAllowedNavigation(
        `https://${outro}/auth/v1/authorize`,
        PORTAL,
        resolveSupabaseHost(outro, false),
      ),
    ).toBe(true);
  });

  it("navegar e redireccionar passam pela mesma regra, também na janela do Google", () => {
    const main = readFileSync(resolve(__dirname, "../src/main.ts"), "utf8");
    const guard = main.slice(main.indexOf("function guardNavigation("));
    expect(guard).toMatch(
      /on\("will-navigate", \(details\) => \{\s+if \(allowed\(details\.url\)\) return;/,
    );
    // Só a moldura principal: um iframe que redirecciona não abre o navegador do sistema.
    expect(guard).toMatch(
      /on\("will-redirect", \(details\) => \{\s+if \(!details\.isMainFrame \|\| allowed\(details\.url\)\) return;/,
    );
    expect(main).toMatch(/guardNavigation\(contents, allowedHere\)/);
    expect(main).toMatch(/guardNavigation\(child\.webContents, allowedHere\)/);
    expect(main).toMatch(
      /allowedHere = \(url: string\) => isAllowedNavigation\(url, portalOrigin, supabaseHost\)/,
    );
  });
});
