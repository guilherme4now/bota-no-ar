import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readEmployeeScale } from "@/server/edge/shared/scale-employee-self";

function query(data: unknown, error: Error | null = null) {
  const result = { data, error };
  const promise = Promise.resolve(result);
  return {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    then: promise.then.bind(promise),
  };
}
function setup(employees: unknown, records: unknown, employeeError: Error | null = null) {
  const first = query(employees, employeeError);
  const second = query(records);
  const from = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
  return { client: { from } as unknown as SupabaseClient, from, first, second };
}
describe("Employee personal scale", () => {
  it("scopes shifts to employee IDs in the chosen organization and excludes draft or cancelled shifts", async () => {
    const mock = setup([{ id: "employee-a" }], [{ id: "shift-a" }]);
    expect(await readEmployeeScale(mock.client, "user-a", "company-a", "shifts")).toEqual([{ id: "shift-a" }]);
    expect(mock.first.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(mock.first.eq).toHaveBeenCalledWith("company_id", "company-a");
    expect(mock.second.eq).toHaveBeenCalledWith("company_id", "company-a");
    expect(mock.second.select).toHaveBeenCalledWith(expect.stringContaining("company_units!scale_shifts_unit_id_fkey(timezone)"));
    expect(mock.second.in).toHaveBeenCalledWith("employee_id", ["employee-a"]);
    expect(mock.second.in).toHaveBeenCalledWith("status", ["published", "pending_confirmation"]);
  });
  it("reads only the employee's requests, without requiring a unit in the membership", async () => {
    const mock = setup([{ id: "employee-a" }], [{ id: "request-a", status: "approved" }]);
    expect(await readEmployeeScale(mock.client, "user-a", "company-a", "requests")).toEqual([{ id: "request-a", status: "approved" }]);
    expect(mock.from).toHaveBeenCalledWith("scale_shift_requests");
    expect(mock.second.eq).toHaveBeenCalledWith("company_id", "company-a");
    expect(mock.second.in).toHaveBeenCalledWith("requester_employee_id", ["employee-a"]);
  });
  it("does not consult any shifts or requests when the user has no matching employee record", async () => {
    const mock = setup([], []);
    expect(await readEmployeeScale(mock.client, "user-a", "company-b", "shifts")).toEqual([]);
    expect(mock.from).toHaveBeenCalledTimes(1);
  });
  it("does not silently report an empty scale when the employee lookup fails", async () => {
    const mock = setup(null, [], new Error("network"));
    await expect(readEmployeeScale(mock.client, "user-a", "company-a", "shifts")).rejects.toThrow("network");
    expect(mock.from).toHaveBeenCalledTimes(1);
  });
});
