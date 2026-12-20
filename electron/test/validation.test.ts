import { describe, expect, it } from "vitest";
import {
  bridgeRequest,
  externalUrl,
  payflowExchangeUrl,
  payflowRedirect,
  percentDecode,
  privateHardwareAddress,
  safeFileName,
  thermalReceiptBuffer,
  turnstilePayload,
  validKey,
  zoomFactor,
} from "../src/validation";

describe("regras iguais às da app Tauri", () => {
  it("chaves não levam caminhos nem caracteres de controlo", () => {
    for (const key of ["siga-desktop-settings", "auth.session", "a:b_c-1"]) {
      expect(validKey(key)).toBe(key);
    }
    for (const key of ["", "../x", "a/b", "a\\b", "a b", "ç", "x".repeat(129), 7, null]) {
      expect(() => validKey(key)).toThrow("Chave inválida.");
    }
  });

  it("hardware recusa simulação e redes públicas", () => {
    for (const ip of ["127.0.0.1", "localhost", "8.8.8.8", "::1", "not-an-ip", "172.32.0.1"]) {
      expect(() => privateHardwareAddress(ip)).toThrow();
    }
    for (const ip of ["192.168.1.20", "10.0.0.5", "172.16.4.1", "172.31.255.254", "fd00::20"]) {
      expect(privateHardwareAddress(ip)).toBe(ip);
    }
  });

  it("pacote do relé: entrada/saída e catraca 1-255", () => {
    expect([...turnstilePayload(3, "Entry")]).toEqual([0x55, 0xaa, 0x01, 3, 0x03]);
    expect([...turnstilePayload(255, "exit")]).toEqual([0x55, 0xaa, 0x02, 255, 0x03]);
    expect(() => turnstilePayload(0, "entry")).toThrow("entre 1 e 255");
    expect(() => turnstilePayload(256, "entry")).toThrow("entre 1 e 255");
    expect(() => turnstilePayload(1.5, "entry")).toThrow();
    expect(() => turnstilePayload(1, "abrir")).toThrow("Direção inválida");
  });

  it("um recibo vazio, enorme ou com comandos de controlo não sai", () => {
    expect(() => thermalReceiptBuffer(" ")).toThrow();
    expect(() => thermalReceiptBuffer("a".repeat(65537))).toThrow();
    expect(() => thermalReceiptBuffer("Total\u001b@corte")).toThrow();
    const buffer = thermalReceiptBuffer("Recibo nº 1\nTotal: 10 Kz\r\n\tObrigado");
    expect([...buffer.subarray(0, 5)]).toEqual([0x1b, 0x40, 0x1b, 0x61, 0x01]);
    expect([...buffer.subarray(-7)]).toEqual([0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x41, 0x03]);
    expect(buffer.toString("utf8")).toContain("Recibo nº 1");
  });

  it("os nomes guardados não saem da pasta escolhida", () => {
    expect(safeFileName("alunos%2010%C2%AA%20A.csv")).toBe("alunos 10ª A.csv");
    expect(safeFileName("..%2F..%2Fetc%2Fpasswd")).toBe("-..-etc-passwd");
    expect(safeFileName("C:\\Windows\\x.exe")).toBe("C--Windows-x.exe");
    expect(safeFileName(" ... ")).toBe("exportacao-siga");
    expect(safeFileName(undefined)).toBe("exportacao-siga");
    expect(percentDecode("fim%4")).toBe("fim%4");
    expect(percentDecode("%aé%é")).toBe("%aé%é");
  });

  it("ligações externas: só http(s), mailto e tel, sem credenciais", () => {
    expect(externalUrl("https://exemplo.ao/a")).toBe("https://exemplo.ao/a");
    expect(externalUrl("mailto:secretaria@escola.ao")).toBe("mailto:secretaria@escola.ao");
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "https://u:p@x.ao", "nada"]) {
      expect(() => externalUrl(url)).toThrow();
    }
  });

  it("daemon local: lista fechada de pedidos", () => {
    expect(bridgeRequest("/health", "GET", null)).toEqual({
      path: "/health",
      method: "GET",
      body: null,
    });
    expect(bridgeRequest("/hardware/turnstile/open", "POST", '{"gate":1}').body).toBe('{"gate":1}');
    expect(() => bridgeRequest("/health", "GET", "{}")).toThrow("não permitida");
    expect(() => bridgeRequest("/admin", "GET", null)).toThrow("não permitida");
    expect(() => bridgeRequest("/hardware/allowlist", "DELETE", null)).toThrow("não permitida");
    expect(() => bridgeRequest("/hardware/allowlist", "POST", "[]")).toThrow("objecto JSON");
    expect(() => bridgeRequest("/hardware/allowlist", "POST", "x")).toThrow("JSON inválido");
    expect(() => bridgeRequest("/hardware/allowlist", "POST", null)).toThrow("objecto JSON");
    expect(() =>
      bridgeRequest("/hardware/allowlist", "POST", JSON.stringify({ a: "x".repeat(262144) })),
    ).toThrow("demasiado grande");
  });

  it("a sessão do PayFlow só vai para a troca SSO oficial", () => {
    expect(
      payflowExchangeUrl("https://payflow.portal-siga.com/api/v1/sso/exchange", false).href,
    ).toBe("https://payflow.portal-siga.com/api/v1/sso/exchange");
    for (const bad of [
      "http://payflow.portal-siga.com/api/v1/sso/exchange",
      "https://payflow.portal-siga.com.mal.example/api/v1/sso/exchange",
      "https://payflow.portal-siga.com/api/v1/sso/exchange?x=1",
      "https://payflow.portal-siga.com/outra",
      "http://localhost:3000/api/v1/sso/exchange",
    ]) {
      expect(() => payflowExchangeUrl(bad, false)).toThrow();
    }
    expect(payflowExchangeUrl("http://localhost:3000/api/v1/sso/exchange", true).host).toBe(
      "localhost:3000",
    );
    expect(payflowRedirect("/admin/pagamentos")).toBe("/admin/pagamentos");
    for (const bad of ["//mal.example", "https://x", "/a\\b", "x".repeat(201), 3]) {
      expect(payflowRedirect(bad)).toBe("/admin");
    }
  });

  it("zoom dentro dos passos do SIGA web", () => {
    expect(zoomFactor(0.67)).toBe(0.67);
    expect(zoomFactor(2)).toBe(2);
    expect(() => zoomFactor(5)).toThrow();
    expect(() => zoomFactor("1")).toThrow();
  });
});
