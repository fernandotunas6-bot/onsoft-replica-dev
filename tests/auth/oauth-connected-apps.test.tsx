// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConnectedAppsPanel } from "@/features/auth/ConnectedAppsPanel";
import { describeReturnAddress, grantedOn } from "@/features/auth/oauth-consent";

const oauth = vi.hoisted(() => ({ listGrants: vi.fn(), revokeGrant: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { oauth } } }));
vi.mock("@/lib/toast", () => ({ toast }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const grant = (id: string, name: string) => ({
  client: { id, name, uri: "https://portal-siga.com", logo_uri: "" },
  scopes: ["openid"],
  granted_at: "2026-12-20T10:00:00Z",
});

describe("aplicações ligadas por OAuth (análise 23, P1-2)", () => {
  it("o endereço de regresso diz para onde vai o acesso, e recusa o inseguro", () => {
    expect(describeReturnAddress("https://claude.ai/api/mcp/auth_callback")).toEqual({
      kind: "web",
      label: "claude.ai",
    });
    expect(describeReturnAddress("http://localhost:33418/callback")).toEqual({
      kind: "local",
      label: "localhost:33418",
    });
    expect(describeReturnAddress("http://127.0.0.1:8080/cb").kind).toBe("local");
    expect(describeReturnAddress("cursor://anysphere.cursor-retrieval/oauth/cb")).toEqual({
      kind: "app",
      label: "cursor://anysphere.cursor-retrieval",
    });
    for (const unsafe of [
      "http://falso.ao/cb",
      "https://user:pass@falso.ao/cb",
      "javascript:alert(1)",
      "data:text/html,x",
      "file:///etc/passwd",
      "não é endereço",
      "",
      undefined,
      42,
    ]) {
      expect(describeReturnAddress(unsafe).kind, String(unsafe)).toBe("invalid");
    }
    expect(grantedOn("2026-12-20T10:00:00Z")).toBe(
      new Date("2026-12-20T10:00:00Z").toLocaleDateString("pt-PT"),
    );
    expect(grantedOn("ontem")).toBeNull();
  });

  it("o consentimento diz que a aplicação lê e altera, mostra o destino e não aprova o inválido", () => {
    const consent = readFileSync(
      resolve(__dirname, "../../src/routes/[.]lovable.oauth.consent.tsx"),
      "utf8",
    );
    expect(consent).toContain("describeReturnAddress(details?.redirect_uri)");
    expect(consent).toMatch(/ler e alterar o que a sua conta pode ler e\s+alterar/);
    expect(consent).not.toMatch(/poderá consultar/);
    expect(consent).toContain("O acesso vai para");
    expect(consent).toMatch(/disabled=\{busy \|\| returnAddress\.kind === "invalid"\}/);
    // O SDK não redirecciona sozinho: a página decide para onde e se.
    expect(consent.match(/skipBrowserRedirect: true/g)).toHaveLength(2);
  });

  it("lista as aplicações e revoga a escolhida", async () => {
    oauth.listGrants
      .mockResolvedValueOnce({ data: [grant("c1", "Assistente A"), grant("c2", "")], error: null })
      .mockResolvedValueOnce({ data: [grant("c2", "")], error: null });
    oauth.revokeGrant.mockResolvedValue({ data: {}, error: null });
    render(<ConnectedAppsPanel />);

    expect(await screen.findByText("Assistente A")).toBeTruthy();
    expect(screen.getByText("Aplicação sem nome")).toBeTruthy();
    expect(screen.getAllByText(/^Ligada desde /)).toHaveLength(2);
    // O site da aplicação escolhe-o quem a regista: não se mostra.
    expect(screen.queryByText(/portal-siga\.com/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Revogar o acesso de Assistente A" }));
    await waitFor(() => expect(oauth.revokeGrant).toHaveBeenCalledWith({ clientId: "c1" }));
    await waitFor(() => expect(screen.queryByText("Assistente A")).toBeNull());
    expect(toast.success).toHaveBeenCalledWith("Assistente A já não tem acesso à sua conta.");
  });

  it("sem aplicações, com erro a listar, ou a revogar, diz-o", async () => {
    oauth.listGrants.mockResolvedValueOnce({ data: [], error: null });
    render(<ConnectedAppsPanel />);
    expect(await screen.findByText("Nenhuma aplicação tem acesso à sua conta.")).toBeTruthy();
    cleanup();

    oauth.listGrants.mockResolvedValueOnce({ data: null, error: { message: "404" } });
    render(<ConnectedAppsPanel />);
    expect(
      await screen.findByText("Não foi possível ver as aplicações ligadas agora."),
    ).toBeTruthy();
    cleanup();

    oauth.listGrants.mockResolvedValue({ data: [grant("c1", "Assistente A")], error: null });
    oauth.revokeGrant.mockResolvedValue({ data: null, error: { message: "falhou" } });
    render(<ConnectedAppsPanel />);
    fireEvent.click(await screen.findByRole("button", { name: /Revogar o acesso/ }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Não foi possível revogar o acesso. Tente de novo."),
    );
    expect(screen.getByText("Assistente A")).toBeTruthy();
  });
});
