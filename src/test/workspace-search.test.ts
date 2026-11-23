import { describe, it, expect } from "vitest";
import { searchWorkspace, isCheckInDue } from "../lib/workspace-search";
describe("Workspace discovery", () => {
  it("finds the 5x2 module by its everyday terms", () => {
    expect(searchWorkspace([{ view: "scale", label: "Escala" }], "férias")).toEqual([
      { view: "scale", label: "Escala" },
    ]);
  });
  it("never introduces destinations absent from the available menu", () => {
    expect(searchWorkspace([{ view: "bolso", label: "Bolso" }], "escala")).toEqual([]);
  });
  it("matches every search word", () => {
    expect(searchWorkspace([{ view: "scale", label: "Escala" }], "escala seguros")).toEqual([]);
  });
});
describe("Quiet opt-in check-ins", () => {
  const day = 86_400_000;
  it("does not invite users who have not opted in", () => {
    expect(isCheckInDue("off", 0, 100 * day)).toBe(false);
  });
  it("waits 3 full days for ordinary follow-ups", () => {
    expect(isCheckInDue("every-three-days", 0, 2 * day)).toBe(false);
    expect(isCheckInDue("every-three-days", 0, 3 * day - 1)).toBe(false);
    expect(isCheckInDue("every-three-days", 0, 3 * day)).toBe(true);
  });
  it("waits 2 full days when important follow-ups are selected", () => {
    expect(isCheckInDue("important-two-days", 0, day)).toBe(false);
    expect(isCheckInDue("important-two-days", 0, 2 * day - 1)).toBe(false);
    expect(isCheckInDue("important-two-days", 0, 2 * day)).toBe(true);
  });
  it("waits a full week rather than inviting every day", () => {
    expect(isCheckInDue("weekly", 0, day)).toBe(false);
    expect(isCheckInDue("weekly", 0, 7 * day - 1)).toBe(false);
    expect(isCheckInDue("weekly", 0, 7 * day)).toBe(true);
  });
  it("waits a full fortnight for the quieter choice", () => {
    expect(isCheckInDue("fortnightly", 0, 7 * day)).toBe(false);
    expect(isCheckInDue("fortnightly", 0, 14 * day)).toBe(true);
  });
});
