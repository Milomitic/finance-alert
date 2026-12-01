import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { dimensione, livello } from "@/lib/dimensioni";

import { RiempimentoDb } from "./RiempimentoDb";

const GB = 1024 ** 3;

describe("RiempimentoDb (2026-12-01)", () => {
  it("anello sulla capacità dichiarata, tabelle e disco del nodo", () => {
    render(<RiempimentoDb db={{
      motore: "postgresql", byte: 1.25 * GB, capacita_byte: 5 * GB,
      tabelle: [{ nome: "ohlcv_daily", byte: 0.75 * GB }, { nome: "alerts", byte: 0.25 * GB }],
      disco: { totale_byte: 83 * GB, usato_byte: 26 * GB },
    }} />);
    expect(screen.getByText("PostgreSQL")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /25% della capacità dichiarata: 1,3 GB su 5 GB/ })).toBeInTheDocument();
    expect(screen.getByText("Dimensione massima")).toBeInTheDocument();
    expect(screen.getByText("3,8 GB")).toBeInTheDocument();                 // libero
    expect(screen.getByText("ohlcv_daily")).toBeInTheDocument();
    expect(screen.getByText("altro")).toBeInTheDocument();                   // 0,25 GB non nelle tabelle
    expect(screen.getByText(/26 GB \/ 83 GB · 31,3%/)).toBeInTheDocument();
  });

  it("un payload vecchio (solo size_mb) non inventa una capacità", () => {
    render(<RiempimentoDb db={{ size_mb: 387.5 }} />);
    expect(screen.getByText("387,5 MB")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByText("Dimensione massima")).toBeNull();
  });

  it("senza misura lo dice", () => {
    render(<RiempimentoDb db={{ motore: null, byte: null }} />);
    expect(screen.getByText(/Dimensione non disponibile/)).toBeInTheDocument();
  });

  it("unità e soglie", () => {
    expect(dimensione(512)).toBe("512 B");
    expect(dimensione(1536)).toBe("1,5 KB");
    expect([livello(0.5), livello(0.7), livello(0.9)]).toEqual(["ok", "attenzione", "pericolo"]);
  });
});
