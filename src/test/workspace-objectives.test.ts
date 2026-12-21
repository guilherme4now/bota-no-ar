import { describe, it, expect } from "vitest";
import { workspaceAreas, validSection, workspaceViewFromLocation } from "../lib/module-destinations";
import { searchWorkspace } from "../lib/workspace-search";
import { walletSnapshot, scaleSnapshot } from "../lib/workspace-snapshot";

describe("Direct module destinations", () => {
  it("preserves the NFS-e destination after refresh and leaves unrelated hashes invalid", () => {
    expect(workspaceViewFromLocation('/', '#/nfse/invoices')).toBe('nfse');
    expect(workspaceViewFromLocation('/', '#/nfse/config')).toBe('nfse');
    expect(workspaceViewFromLocation('/protege', '#/protege/central')).toBe('protege');
    expect(workspaceViewFromLocation('/', '#/unknown')).toBeNull();
  });
  it("finds the included tax reform guidance only for the scale manager", () => {
    const items = [{ view: 'scale', label: 'Escala' }];
    expect(searchWorkspace(workspaceAreas(items, true), 'reforma tributária').some(item => item.section === 'fiscal')).toBe(true);
    expect(searchWorkspace(workspaceAreas(items, false), 'reforma tributária')).toEqual([]);
    expect(searchWorkspace(workspaceAreas([{ view: 'bolso', label: 'Bolso' }], true), 'reforma tributária')).toEqual([]);
  });
  it("search resolves férias directly to its area", () => {
    const items = workspaceAreas([{ view: "scale", label: "Escala" }], true);
    expect(
      searchWorkspace(items, "férias").some(
        (item) => item.section === "vacations" && item.view === "scale",
      ),
    ).toBe(true);
  });
  it("does not add manager destinations for an employee", () => {
    const items = workspaceAreas([{ view: "scale", label: "Escala" }], false);
    expect(items.filter((item) => item.section)).toEqual([]);
  });
  it("never introduces a disabled module", () => {
    const items = workspaceAreas([{ view: "protege", label: "Protege" }], true);
    expect(items.some((item) => item.view === "scale" || item.view === "bolso")).toBe(false);
  });
  it("opens insurance in the central and validates unknown sections", () => {
    const items = workspaceAreas([{ view: "protege", label: "Protege" }], false);
    expect(
      searchWorkspace(items, "apólice").some((item) => item.section === "central:policy"),
    ).toBe(true);
    expect(validSection([{ key: "transactions" }], "transactions", "home")).toBe("transactions");
    expect(validSection([{ key: "transactions" }], "unsafe", "home")).toBe("home");
  });
});
describe("Factual macro summaries", () => {
  it("reports the exact recorded income, expenses and monthly result", () => {
    expect(walletSnapshot(500000, 120000).metrics).toEqual([
      ["Entradas", "R$ 5.000,00"],
      ["Saídas", "R$ 1.200,00"],
      ["Resultado do mês", "R$ 3.800,00"],
    ]);
  });
  it("preserves zero instead of inventing financial records", () => {
    expect(walletSnapshot(0, 0).metrics.map((row) => row[1])).toEqual([
      "R$ 0,00",
      "R$ 0,00",
      "R$ 0,00",
    ]);
  });
  it("preserves the organization counts and pending decisions", () => {
    expect(scaleSnapshot(10, 30, 2).metrics).toEqual([
      ["Equipe ativa", "10"],
      ["Turnos publicados", "30"],
      ["Pedidos pendentes", "2"],
    ]);
  });
});
