import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RecentAlertsFeed } from "./RecentAlertsFeed";

/* FA-228: un indirizzo copiato dalla home apre il segnale anche col feed vuoto. */
vi.mock("@/hooks/useSegnaleAperto", () => ({
  useSegnaleAperto: () => ({ alert: { id: 7 }, chiudi() {}, lascia() {}, sostituisci() {}, apri() {} }),
}));
vi.mock("@/components/AlertDetailDialog", () => ({
  AlertDetailDialog: ({ alert }: { alert: { id: number } | null }) => <div>finestra {alert?.id}</div>,
}));

describe("RecentAlertsFeed", () => {
  it("col feed vuoto la finestra del segnale dell'indirizzo c'è lo stesso", () => {
    render(<RecentAlertsFeed alerts={[]} />);
    expect(screen.getByText(/Nessun segnale recente/)).toBeInTheDocument();
    expect(screen.getByText("finestra 7")).toBeInTheDocument();
  });
});
