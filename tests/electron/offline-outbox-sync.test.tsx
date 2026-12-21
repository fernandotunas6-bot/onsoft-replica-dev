/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  flush: vi.fn(async () => undefined),
  waiting: 1,
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/offline/outbox", () => ({
  discardOutboxItem: vi.fn(),
  flushOutbox: mocks.flush,
  useOutbox: () => ({ waiting: mocks.waiting, failed: [], legacy: [] }),
}));
vi.mock("@/lib/offline/outbox-session", () => ({ currentUserId: async () => "prof-1" }));
vi.mock("@/lib/offline/desktop-offline", () => ({ enableDesktopPagesOffline: async () => {} }));
vi.mock("@/features/auth/active-school", () => ({
  ACTIVE_SCHOOL_CHANGED_EVENT: "siga:active-school-changed",
  readStoredActiveSchool: () => "school-a",
}));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

import { OfflineOutboxSync } from "@/components/layout/OfflineOutboxSync";

function setOnline(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => value });
}

async function flushPromises() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

afterEach(cleanup);

beforeEach(() => {
  mocks.flush.mockClear();
  mocks.waiting = 1;
  setOnline(true);
});

describe("quando a rede volta, a fila vai para a base", () => {
  it("sem rede não envia; com o evento `online` envia e actualiza os ecrãs", async () => {
    setOnline(false);
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    render(
      <QueryClientProvider client={client}>
        <OfflineOutboxSync />
      </QueryClientProvider>,
    );
    await act(flushPromises);
    expect(mocks.flush).not.toHaveBeenCalled();

    setOnline(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await flushPromises();
    });
    expect(mocks.flush).toHaveBeenCalledWith("prof-1", "school-a");
    const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["attendance-sheet"],
        ["teacher-attendance-sessions"],
        ["academic", "assessments"],
        ["academic", "pedagogical-workspace"],
      ]),
    );
  });

  it("sem nada à espera não faz pedidos", async () => {
    mocks.waiting = 0;
    render(
      <QueryClientProvider client={new QueryClient()}>
        <OfflineOutboxSync />
      </QueryClientProvider>,
    );
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await flushPromises();
    });
    expect(mocks.flush).not.toHaveBeenCalled();
  });
});
