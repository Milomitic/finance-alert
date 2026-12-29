import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";

import MiniTrendChart from "./MiniTrendChart";

/* TSM: ricavi in dollari taiwanesi, EPS in dollari. Un simbolo solo per i due
 * assi scriveva «TWD» davanti a un EPS in dollari (FA-217). */
it("ricavi ed EPS portano ciascuno la sua valuta, sull'asse e nel riquadro", () => {
  const { container } = render(
    <MiniTrendChart
      data={[
        { label: "Jul 25", revenue: 934e9, revenue_est: null, eps: 2.47, eps_est: 2.3 },
        { label: "Oct 25", revenue: 990e9, revenue_est: null, eps: 2.92, eps_est: 2.6 },
      ]}
      hasEstimate
      currency="TWD"
      epsCurrency="USD"
    />,
  );
  const scritte = Array.from(container.querySelectorAll("svg text")).map((t) => t.textContent ?? "");
  expect(scritte.some((s) => /^\$\d/.test(s)), scritte.join(" | ")).toBe(true);
  expect(scritte.some((s) => /TWD/.test(s))).toBe(false);

  fireEvent.keyDown(container.querySelector("[tabindex='0']")!, { key: "End" });
  expect(container.textContent).toContain("Revenue: TWD 990.0B");
  expect(container.textContent).toContain("EPS: $2.92");
  expect(container.textContent).toContain("EPS est: $2.60");
});

it("la legenda nomina solo le serie disegnate", () => {
  const legenda = (revenue_est: number | null, eps_est: number | null, revenue: number | null = 89e9) => {
    const { container, unmount } = render(
      <MiniTrendChart data={[{ label: "FY25", revenue, revenue_est, eps: 3, eps_est }]} hasEstimate />,
    );
    const voci = Array.from(container.querySelectorAll(".pointer-events-none span"))
      .map((s) => s.textContent).filter((s) => s);
    unmount();
    return voci;
  };
  expect(legenda(90e9, 3.1)).toEqual(["EPS", "EPS est", "Revenue", "Revenue est"]);
  // PBR: la stima dei ricavi e' in un'altra valuta, e non si disegna.
  expect(legenda(null, 3.1)).toEqual(["EPS", "EPS est", "Revenue"]);
  expect(legenda(0, null)).toEqual(["EPS", "Revenue"]);
  // Le trimestrali di quasi tutti: nessun ricavo pubblicato.
  expect(legenda(null, 3.1, null)).toEqual(["EPS", "EPS est"]);
});

it("un anno senza stime non dice «Revenue est: $0.0B»", () => {
  const { container } = render(
    <MiniTrendChart
      data={[
        { label: "FY25", revenue: 416e9, revenue_est: 0, eps: 7.5, eps_est: 7.4 },
        { label: "FY26", revenue: null, revenue_est: 440e9, eps: null, eps_est: 8 },
      ]}
      hasEstimate
      currency="USD"
      epsCurrency="USD"
    />,
  );
  const svg = container.querySelector("[tabindex='0']")!;
  fireEvent.keyDown(svg, { key: "Home" });
  expect(container.textContent).toContain("Revenue: $416.0B");
  expect(container.textContent).not.toContain("Revenue est: $0.0B");
  fireEvent.keyDown(svg, { key: "End" });
  expect(container.textContent).toContain("Revenue est: $440.0B");
});
