import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useTestataNascosta } from "./useTestataNascosta";

function scorri(el: HTMLElement, y: number) {
  act(() => {
    el.scrollTop = y;
    el.dispatchEvent(new Event("scroll"));
  });
}

/** jsdom non fa layout: le due altezze del contenitore si dichiarano. */
function contenitore(scorribile = 2000) {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientHeight", { value: 700, configurable: true });
  Object.defineProperty(el, "scrollHeight", { value: 700 + scorribile, configurable: true });
  return el;
}

describe("useTestataNascosta", () => {
  it("si nasconde scorrendo in giu', riappare scorrendo in su", () => {
    const el = contenitore();
    const ref = { current: el };
    const { result } = renderHook(() => useTestataNascosta(ref));
    expect(result.current).toBe(false);
    scorri(el, 300);
    expect(result.current).toBe(true);
    scorri(el, 304); // tremolio sotto soglia: niente
    expect(result.current).toBe(true);
    scorri(el, 250);
    expect(result.current).toBe(false);
    scorri(el, 400);
    expect(result.current).toBe(true);
  });

  it("vicino alla cima resta visibile, anche scendendo", () => {
    const el = contenitore();
    const { result } = renderHook(() => useTestataNascosta({ current: el }));
    scorri(el, 40);
    expect(result.current).toBe(false);
  });

  it("cambiando pagina torna visibile", () => {
    const el = contenitore();
    const ref = { current: el };
    const { result, rerender } = renderHook(({ k }) => useTestataNascosta(ref, { chiave: k }), {
      initialProps: { k: "/a" },
    });
    scorri(el, 500);
    expect(result.current).toBe(true);
    rerender({ k: "/b" });
    expect(result.current).toBe(false);
  });

  /* FA-222: uscendo, la testata allunga il contenitore di ~60px. Se sotto ne
   * restano meno, il browser riporta indietro lo scorrimento e le due cose si
   * rincorrono. */
  it("non si nasconde se sotto resta meno di quanto libera uscendo", () => {
    const el = contenitore(400);
    const { result } = renderHook(() => useTestataNascosta({ current: el }));
    scorri(el, 340); // restano 60px
    expect(result.current).toBe(false);
  });

  it("si nasconde finche' ne resta di piu', e in fondo resta nascosta", () => {
    const el = contenitore(400);
    const { result } = renderHook(() => useTestataNascosta({ current: el }));
    scorri(el, 300); // restano 100px
    expect(result.current).toBe(true);
    scorri(el, 400);
    expect(result.current).toBe(true);
  });
});
