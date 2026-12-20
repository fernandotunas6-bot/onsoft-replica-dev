import { describe, expect, it } from "vitest";
import { isAllowedNavigation, isAllowedPopup, resolvePortalUrl } from "../src/config";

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
});
