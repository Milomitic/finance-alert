import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { usePatchAlert } from "./useAlertMutations";

vi.mock("@/api/alerts", async (orig) => {
  const vero = await orig<Record<string, unknown>>();
  return { ...vero, alerts: { ...(vero.alerts as Record<string, unknown>), patch: async () => ({}) } };
});

describe("usePatchAlert", () => {
  it("invalida anche il dettaglio per id, che il segnale nell'indirizzo rilegge", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["alert", 5], { id: 5 });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => usePatchAlert(), { wrapper });
    act(() => result.current.mutate({ id: 5, archived: true }));
    await waitFor(() => expect(qc.getQueryState(["alert", 5])?.isInvalidated).toBe(true));
  });
});
