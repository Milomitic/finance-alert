import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { auth } from "@/api/auth";
import { useLogout, useMe } from "./useAuth";

afterEach(() => vi.restoreAllMocks());

const CONTO = "home:etoro/vivo";
const salvaConto = () => localStorage.setItem(CONTO, JSON.stringify({ v: "v1", t: Date.now(), d: { valore: 1 } }));

describe("logout clears private data", () => {
  it("removes other financial queries and prevents a late request from repopulating them", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(["me"], { username: "test" });
    qc.setQueryData(["positions"], [{ price: 123 }]);
    let finish: (data: string[]) => void = () => {};
    const pending = qc.fetchQuery({
      queryKey: ["slow-private"],
      queryFn: () => new Promise<string[]>((resolve) => { finish = resolve; }),
    }).catch(() => undefined);
    salvaConto();
    vi.spyOn(auth, "logout").mockResolvedValue(undefined);
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useLogout(), { wrapper });
    await act(async () => { await result.current.mutateAsync(); });
    await waitFor(() => expect(qc.getQueryData(["me"])).toBeNull());
    expect(qc.getQueryData(["positions"])).toBeUndefined();
    // Anche la copia sul dispositivo: rientrava in cache all'avvio dopo.
    expect(localStorage.getItem(CONTO)).toBeNull();
    finish(["sensitive result"]);
    await pending;
    expect(qc.getQueryData(["slow-private"])).toBeUndefined();
    qc.clear();
  });

  it("preserves the session and data when server logout fails", async () => {
    const qc = new QueryClient();
    qc.setQueryData(["me"], { username: "test" });
    qc.setQueryData(["positions"], ["saved"]);
    salvaConto();
    vi.spyOn(auth, "logout").mockRejectedValue(new Error("offline"));
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useLogout(), { wrapper });
    await act(async () => { await expect(result.current.mutateAsync()).rejects.toThrow("offline"); });
    expect(qc.getQueryData(["positions"])).toEqual(["saved"]);
    expect(qc.getQueryData(["me"])).toEqual({ username: "test" });
    expect(localStorage.getItem(CONTO)).not.toBeNull();
    qc.clear();
  });

  it("a logout from another tab clears this device copy too", async () => {
    const qc = new QueryClient();
    vi.spyOn(auth, "me").mockResolvedValue({ username: "test" } as Awaited<ReturnType<typeof auth.me>>);
    const wrapper = ({ children }: { children: ReactNode }) =>
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    renderHook(() => useMe(), { wrapper });
    await waitFor(() => expect(qc.getQueryData(["me"])).toBeTruthy());
    salvaConto();
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "un-altra-chiave" })));
    expect(localStorage.getItem(CONTO)).not.toBeNull();
    act(() => void window.dispatchEvent(new StorageEvent("storage", { key: "finance-alert-logout" })));
    expect(localStorage.getItem(CONTO)).toBeNull();
    qc.clear();
  });
});
