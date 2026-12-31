import { render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Dopo } from "./dopo";

describe("Dopo — fuori dal primo disegno", () => {
  const nodo = <Dopo riserva={<i>riservato</i>}><b>contenuto</b></Dopo>;

  it("il primo disegno porta solo lo spazio riservato", () => {
    const html = renderToStaticMarkup(nodo);
    expect(html).toContain("riservato");
    expect(html).not.toContain("contenuto");
  });

  it("poi il contenuto arriva da solo", () => {
    render(nodo);
    expect(screen.getByText("contenuto")).toBeInTheDocument();
    expect(screen.queryByText("riservato")).toBeNull();
  });
});
