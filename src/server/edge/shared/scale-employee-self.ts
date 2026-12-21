import type { SupabaseClient } from "@supabase/supabase-js";

/** Reads only the signed-in employee's records, within the selected company.
 * Uses the caller's RLS client, never the service role. */
export async function readEmployeeScale(
  client: SupabaseClient,
  userId: string,
  companyId: string,
  kind: "shifts" | "requests",
) {
  const { data: employees, error: employeeError } = await client
    .from("scale_employees").select("id").eq("user_id", userId).eq("company_id", companyId);
  if (employeeError) throw employeeError;
  if (!employees?.length) return [];
  const employeeIds = employees.map((employee) => employee.id);
  const result = kind === "requests"
    ? await client.from("scale_shift_requests")
      .select("id, unit_id, request_type, reason, status, created_at, reviewed_at")
      .eq("company_id", companyId).in("requester_employee_id", employeeIds)
      .order("created_at", { ascending: false })
    : await client.from("scale_shifts")
      .select("id, company_id, unit_id, employee_id, starts_at, ends_at, break_minutes, status, company_units!scale_shifts_unit_id_fkey(timezone), scale_employees(display_name), scale_shift_confirmations(response, message)")
      .eq("company_id", companyId).in("employee_id", employeeIds)
      .in("status", ["published", "pending_confirmation"])
      .order("starts_at", { ascending: false }).limit(50);
  if (result.error) throw result.error;
  return result.data ?? [];
}
