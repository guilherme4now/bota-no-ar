import type { SupabaseClient } from "@supabase/supabase-js";

const denied = () => ({ status: 403, body: { error: "Você não tem permissão para cadastrar funcionários nesta unidade." } });

/** Keep both the manager access check and the database's own RLS enforcement. */
export async function createScaleEmployee(client: SupabaseClient, companyId: string, unitId: string, displayName: string) {
  const access = await client.rpc("has_company_access", { p_company_id: companyId, p_unit_id: unitId, p_manager_only: true });
  if (access.error?.code === "42501") return denied();
  if (access.error) throw access.error;
  if (access.data !== true) return denied();
  const { data, error } = await client.from("scale_employees")
    .insert({ company_id: companyId, unit_id: unitId, display_name: displayName })
    .select("id, company_id, unit_id, user_id, display_name, active, created_at").maybeSingle();
  if (error?.code === "42501") return denied();
  if (error) throw error;
  if (!data) throw new Error("Employee creation did not return a record");
  return { status: 201, body: { data } };
}
