/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  status: null as null | { available: true; deviceId: string; outboxCount: number },
  prepared: null as null | Record<string, unknown>,
  prepare: vi.fn(),
  online: true,
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/features/auth/active-school", () => ({ readStoredActiveSchool: () => "school-a" }));
vi.mock("@/features/auth/use-school-settings", () => ({
  useSchoolSettings: () => ({ selectedYearId: "ano-2026" }),
}));
vi.mock("@/hooks/use-breakpoint", () => ({
  useOnlineStatus: () => ({ online: mocks.online, wasOffline: false }),
}));
vi.mock("@/lib/offline/outbox-session", () => ({ currentUserId: async () => "prof-1" }));
vi.mock("@/lib/offline/local-sync-store", () => ({ localSyncStatus: async () => mocks.status }));
vi.mock("@/features/offline-sync/prepare-offline", () => ({
  prepareOfflineWork: mocks.prepare,
  readPreparedWork: async () => mocks.prepared,
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

import { todayInLuanda } from "@/features/calendar/dates";
import { PrepareOfflineButton } from "@/features/offline-sync/PrepareOfflineButton";

function renderButton() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <PrepareOfflineButton />
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

beforeEach(() => {
  mocks.status = null;
  mocks.prepared = null;
  mocks.online = true;
  mocks.prepare.mockReset();
});

describe("botão «Preparar sem rede»", () => {
  it("fora da app com base local não aparece", async () => {
    const { container } = renderButton();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(container.innerHTML).toBe("");
  });

  it("prepara hoje, com o ano escolhido, e mostra que está pronto", async () => {
    mocks.status = { available: true, deviceId: "d", outboxCount: 0 };
    const today = todayInLuanda();
    mocks.prepare.mockResolvedValue({
      preparedAt: "2026-12-21T07:12:00.000Z",
      date: today,
      lessons: 4,
      sheets: 4,
      failed: 0,
      saved: 9,
    });
    renderButton();
    fireEvent.click(await screen.findByRole("button", { name: /Descarrega as aulas/ }));
    await waitFor(() => expect(screen.getByText(/Pronto sem rede · 08:12/)).toBeTruthy());
    expect(mocks.prepare).toHaveBeenCalledWith(expect.anything(), {
      schoolId: "school-a",
      actorId: "prof-1",
      date: today,
      academicYearId: "ano-2026",
    });
  });

  it("sem rede fica desactivado", async () => {
    mocks.status = { available: true, deviceId: "d", outboxCount: 0 };
    mocks.online = false;
    renderButton();
    const button = (await screen.findByRole("button", {
      name: /Precisa de rede/,
    })) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});
