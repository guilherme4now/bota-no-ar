import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveIntroModule } from "@/lib/module-introduction";
import { formatUnitShift, resolveShiftTimezone } from "@/lib/scale/shift-display";
import { createScaleEmployee } from "@/server/edge/shared/scale-employee-create";

describe("Homologation: role-restricted introductory flows", () => {
  it.each(["owner", "admin", "manager"])("allows the scale guide for %s", (role) => {
    expect(resolveIntroModule("scale", role)).toBe("scale");
  });
  it.each(["employee", "member", undefined, null])("hides management onboarding for %s", (role) => {
    expect(resolveIntroModule("scale", role)).toBeNull();
  });
  it("preserves personal module introductions", () => {
    expect(resolveIntroModule("bolso", "employee")).toBe("wallet");
    expect(resolveIntroModule("protege")).toBe("protege");
  });
});

describe("Homologation: shift times use the unit timezone", () => {
  it("renders the same instant in the selected unit's zone, not the device's zone", () => {
    expect(formatUnitShift("2026-12-21T11:00:00Z", "America/Sao_Paulo")).toContain("08:00");
    expect(formatUnitShift("2026-12-21T11:00:00Z", "America/Manaus")).toContain("07:00");
  });
  it("preserves the local date at midnight", () => {
    expect(formatUnitShift("2026-12-21T03:00:00Z", "America/Sao_Paulo")).toContain("21/12");
    expect(formatUnitShift("2026-12-21T03:00:00Z", "America/Manaus")).toContain("20/12");
  });
  it("does not silently invent a unit zone", () => {
    expect(resolveShiftTimezone(undefined).label).toContain("indisponível");
    expect(resolveShiftTimezone("invalid").timeZone).toBe("UTC");
    expect(formatUnitShift("2026-12-21T11:00:00Z", null)).toContain("11:00");
    expect(formatUnitShift("bad date", "America/Sao_Paulo")).toBe("Horário indisponível");
  });
});

function mockClient(allowed: boolean, dbError?: { code: string }, accessError?: {code:string}) {
  const rpc = vi.fn().mockResolvedValue({data: allowed, error: accessError ?? null});
  const maybeSingle = vi.fn().mockResolvedValue({data: dbError ? null : {id: "employee-a"}, error: dbError ?? null});
  const select = vi.fn().mockReturnValue({maybeSingle});
  const insert = vi.fn().mockReturnValue({select});
  const from = vi.fn().mockReturnValue({insert});
  return {client: {rpc, from} as unknown as SupabaseClient, rpc, from, insert};
}

describe("Homologation: permission errors on employee creation", () => {
  it("rejects an unauthorized manager before attempting a write", async () => {
    const m = mockClient(false);
    expect((await createScaleEmployee(m.client, "org-a", "unit-b", "Demo")).status).toBe(403);
    expect(m.rpc).toHaveBeenCalledWith("has_company_access", {
      p_company_id: "org-a", p_unit_id: "unit-b", p_manager_only: true,
    });
    expect(m.from).not.toHaveBeenCalled();
  });
  it("returns 403 if RLS independently refuses the write", async () => {
    const m = mockClient(true, { code: "42501" });
    expect((await createScaleEmployee(m.client, "org-a", "unit-b", "Demo")).status).toBe(403);
    expect(m.insert).toHaveBeenCalledWith({company_id: "org-a", unit_id: "unit-b", display_name: "Demo"});
  });
  it("returns 201 for a permitted and persisted employee", async () => {
    const m = mockClient(true);
    expect(await createScaleEmployee(m.client, "org-a", "unit-b", "Demo")).toEqual({status: 201, body:{data:{id:"employee-a"}}});
  });
  it("does not misreport unrelated database failures as permission denial or success", async () => {
    const error = {code:"XX000"};
    await expect(createScaleEmployee(mockClient(true,error).client, "org-a", "unit-b", "Demo")).rejects.toEqual(error);
    await expect(createScaleEmployee(mockClient(false,undefined,error).client, "org-a", "unit-b", "Demo")).rejects.toEqual(error);
  });
});
