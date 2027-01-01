// Navigation preferences only. Never use this storage to grant access to modules.
type Group = "tools" | "account" | "admin";
export type SidebarPreferences = {
  collapsed: boolean;
  groups: Partial<Record<Group, boolean>>;
};
const groupIds: Group[] = ["tools", "account", "admin"];
const defaults = (): SidebarPreferences => ({ collapsed: false, groups: {} });

export function sidebarPreferenceKey(userId?: string, organizationId?: string | null): string | undefined {
  if (!userId) return undefined;
  return `atentai:sidebar:v1:${encodeURIComponent(userId)}:${encodeURIComponent(organizationId || "personal")}`;
}

export function readSidebarPreferences(key?: string): SidebarPreferences {
  if (!key) return defaults();
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (!value || typeof value !== "object" || Array.isArray(value)) return defaults();
    const groups: SidebarPreferences["groups"] = {};
    for (const id of groupIds) {
      if (typeof value.groups?.[id] === "boolean") groups[id] = value.groups[id];
    }
    return { collapsed: value.collapsed === true, groups };
  } catch {
    return defaults();
  }
}

export function writeSidebarPreferences(key: string | undefined, preferences: SidebarPreferences) {
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* private window or unavailable storage */ }
}
