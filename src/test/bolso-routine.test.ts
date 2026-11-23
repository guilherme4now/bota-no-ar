import { describe, expect, it } from "vitest";
import {
  matchingShortcuts,
  readRoutine,
  routineStorageKey,
  toggleShoppingItem,
} from "../lib/bolso-shortcuts";
import { expenseCents } from "../lib/bolso-entry";

describe("Bolso personal routine", () => {
  it("finds the requested supermarket, insurance and gym shortcuts", () => {
    expect(matchingShortcuts("supermercado").map((s) => s.id)).toEqual(["market"]);
    expect(matchingShortcuts("seguro").map((s) => s.id)).toEqual(["insurance"]);
    expect(matchingShortcuts("academia").map((s) => s.id)).toEqual(["gym"]);
  });
  it("includes Netflix and Spotify in paid app shortcuts", () => {
    expect(matchingShortcuts("aplicativos").map((s) => s.id)).toEqual([
      "netflix",
      "spotify",
      "apps",
    ]);
  });
  it("keeps shopping checkmarks after saving and restoring the list", () => {
    const before = {
      favorites: ["market"],
      items: [
        { id: "rice", name: "Arroz", done: false },
        { id: "milk", name: "Leite", done: false },
      ],
    };
    const after = readRoutine(JSON.stringify(toggleShoppingItem(before, "rice")));
    expect(after.items.find((i) => i.id === "rice")?.done).toBe(true);
    expect(after.items.find((i) => i.id === "milk")?.done).toBe(false);
    expect(toggleShoppingItem(after, "rice").items.find((i) => i.id === "rice")?.done).toBe(false);
  });
  it("isolates browser preferences by authenticated user", () => {
    expect(routineStorageKey("samara")).not.toEqual(routineStorageKey("other"));
  });
  it("restores selected shortcuts and tolerates invalid browser records", () => {
    expect(readRoutine(JSON.stringify({ favorites: ["gym"], items: [] })).favorites).toEqual([
      "gym",
    ]);
    expect(readRoutine("broken").items).toEqual([]);
    expect(readRoutine('{"items":"invalid"}').items).toEqual([]);
  });
});
describe("Expense shortcuts use integer cents", () => {
  it("converts decimal values without silently rounding excess precision", () => {
    expect(expenseCents("49,90")).toBe(4990);
    expect(() => expenseCents("49,999")).toThrow();
    expect(() => expenseCents("0")).toThrow();
    expect(() => expenseCents("NaN")).toThrow();
  });
});
