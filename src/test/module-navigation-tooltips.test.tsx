import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ModuleNavigation } from "@/legacy/ModuleNavigation";
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Contextual navigation across all products", () => {
  it.each([
    ["Bolso", "dashboard", "Resumo & Reserva", "saldo e reserva"],
    ["Escala", "planning", "Planejar escala", "revise a cobertura"],
    ["Protege", "scams", "Antigolpe & Emergência", "orientações para emergências"],
    ["NFSe", "issue", "Emitir nota", "ambiente fiscal disponível"],
  ])("explains %s before navigating", async (label, key, name, description) => {
    const select = vi.fn();
    render(<ModuleNavigation label={label} value={key} items={[{ key, label: name }]} onSelect={select} />);
    const target = screen.getByRole("button", { name });
    fireEvent.focus(target);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(description);
    expect(select).not.toHaveBeenCalled();
    fireEvent.click(target);
    expect(select).toHaveBeenCalledWith(key);
  });

  it("lists only available areas, supports search and returns keyboard focus", () => {
    const select = vi.fn();
    render(<ModuleNavigation label="Protege" value="overview" items={[
      { key: "overview", label: "Início" }, { key: "scams", label: "Antigolpe" },
      { key: "assets", label: "Meus bens" }, { key: "family", label: "Família" },
    ]} onSelect={select} />);
    const nav = screen.getByRole("navigation", { name: "Protege" });
    const more = within(nav).getByRole("button", { name: "Todas as áreas de Protege" });
    fireEvent.click(more);
    const search = within(nav).getByRole("textbox", { name: "Buscar área de Protege" });
    fireEvent.change(search, { target: { value: "família" } });
    expect(within(nav).queryByRole("button", { name: /WhatsApp/ })).toBeNull();
    fireEvent.click(within(nav).getByRole("button", { name: /Família/ }));
    expect(select).toHaveBeenCalledWith("family");
    expect(more).toHaveFocus();
    fireEvent.click(more);
    const reopened = within(nav).getByRole("textbox", { name: "Buscar área de Protege" });
    fireEvent.keyDown(reopened, { key: "Escape" });
    expect(more).toHaveFocus();
    expect(more).toHaveAttribute("aria-expanded", "false");
  });
});
