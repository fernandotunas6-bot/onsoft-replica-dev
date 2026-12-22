// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthGate } from "@/components/auth/AuthGate";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

function renderGate(children: ReactNode) {
  return render(<QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>);
}

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));
vi.mock("@/components/auth/AuthBackgroundVideo", () => ({ AuthBackgroundVideo: () => null }));
vi.mock("@/components/auth/AuthHeroSlides", () => ({ AuthHeroSlides: () => null }));
vi.mock("@/components/auth/AuthCaptcha", () => ({ AuthCaptcha: () => null }));

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn(() => ({ matches: false })),
  });
});
afterEach(cleanup);

describe("login e registo no mesmo painel", () => {
  it("troca por links, mantém o painel e os dados do login, e move o foco para o formulário activo", async () => {
    const { container } = renderGate(<AuthGate sessionHint={false}>Área da escola</AuthGate>);
    // O título do formulário é o h1 da página (análise 23, P3-7).
    await screen.findByRole("heading", { level: 1, name: "Iniciar sessão" });
    const panel = container.querySelector("[data-auth-panel]");
    const email = screen.getByLabelText("Email ou Nº de BI / NIF") as HTMLInputElement;
    const password = screen.getByLabelText("Senha", { exact: true }) as HTMLInputElement;
    fireEvent.change(email, { target: { value: "teste@example.ao" } });
    fireEvent.change(password, { target: { value: "Senha-local-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(password.type).toBe("text");

    fireEvent.click(screen.getByRole("link", { name: "Criar conta" }));
    expect(screen.getByRole("heading", { level: 1, name: "Criar conta SIGA Plus" })).toBeTruthy();
    expect(container.querySelector("[data-auth-panel]")).toBe(panel);
    expect(document.activeElement).toBe(screen.getByLabelText("Nome completo"));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByAltText(/SIGA Plus/i)).toBeNull();

    fireEvent.click(screen.getByRole("link", { name: "Iniciar sessão" }));
    await waitFor(() => expect(document.activeElement).toBe(email));
    expect(email.value).toBe("teste@example.ao");
    expect(password.value).toBe("Senha-local-123");
    expect(password.type).toBe("password");
    expect(container.querySelector("[data-auth-panel]")).toBe(panel);
  });

  it("mantém a recuperação de senha acessível ao toque e teclado", async () => {
    renderGate(<AuthGate sessionHint={false}>Área da escola</AuthGate>);
    const recover = await screen.findByRole("button", { name: "Esqueceu a senha?" });
    expect(recover.getAttribute("type")).toBe("button");
    expect(recover.classList.contains("min-h-[44px]")).toBe(true);
    expect(recover.classList.contains("focus-visible:ring-2")).toBe(true);
  });

  it("mantém os campos e métodos de autenticação no registo", () => {
    renderGate(<AuthGate sessionHint={false}>Área da escola</AuthGate>);
    fireEvent.click(screen.getByRole("link", { name: "Criar conta" }));
    const form = screen.getByRole("button", { name: "Criar conta" }).closest("form");
    expect(form?.querySelectorAll("input[required]")).toHaveLength(4);
    expect(screen.getByLabelText("Confirmar senha").getAttribute("autocomplete")).toBe(
      "new-password",
    );
    expect(screen.getByRole("button", { name: "Continuar com Google" })).toBeTruthy();
    expect(screen.getByText(/Criar conta não dá acesso a nenhuma escola/)).toBeTruthy();
    expect(screen.queryByText("Área da escola")).toBeNull();
  });
});
