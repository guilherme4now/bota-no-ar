import { afterEach, describe, expect, it, vi } from "vitest";
import { readSidebarPreferences, sidebarPreferenceKey, writeSidebarPreferences } from "@/lib/sidebar-preferences";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });
describe("Sidebar preferences", () => {
  it("uses independent keys per authenticated user and organization", () => {
    const first = sidebarPreferenceKey("user-1", "org-1");
    writeSidebarPreferences(first, { collapsed: true, groups: { tools: true } });
    expect(readSidebarPreferences(first)).toEqual({ collapsed: true, groups: { tools: true } });
    for (const key of [sidebarPreferenceKey("user-1", "org-2"), sidebarPreferenceKey("user-2", "org-1"), sidebarPreferenceKey("user-1")]) {
      expect(readSidebarPreferences(key)).toEqual({ collapsed: false, groups: {} });
    }
  });
  it("does not persist anonymous state or store permission information", () => {
    expect(sidebarPreferenceKey(undefined, "org-1")).toBeUndefined();
    writeSidebarPreferences(undefined, { collapsed: true, groups: { admin: true } });
    expect(localStorage.length).toBe(0);
    const key = sidebarPreferenceKey("user-1", "org-1")!;
    localStorage.setItem(key, JSON.stringify({ collapsed: "true", groups: { admin: true, tools: 1, unknown: true }, role: "admin", permissions: ["everything"] }));
    expect(readSidebarPreferences(key)).toEqual({ collapsed: false, groups: { admin: true } });
  });
  it("recovers from corrupt storage and restricted browser storage", () => {
    const key = sidebarPreferenceKey("user", "org")!;
    localStorage.setItem(key, "not-json");
    expect(readSidebarPreferences(key)).toEqual({ collapsed: false, groups: {} });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(readSidebarPreferences(key)).toEqual({ collapsed: false, groups: {} });
    expect(() => writeSidebarPreferences(key, { collapsed: true, groups: {} })).not.toThrow();
  });
});
