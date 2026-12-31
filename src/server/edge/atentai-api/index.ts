// @ts-nocheck
import { Deno } from "../_shim";
// Atentai API - updated for /me email + display_name
import { createClient } from "../_shim";
import { handleScaleCrm, handleScaleEmployeeDelete } from '../shared/scale-crm';
import { handleScaleSetup } from '../shared/scale-setup';
import { handleScalePlanning } from '../shared/scale-planning-api';
import { handleScaleVacations } from '../shared/scale-vacations-api';
import { readEmployeeScale } from '../shared/scale-employee-self';
import { createScaleEmployee } from '../shared/scale-employee-create';
import { canActForScaleEmployee, isScopedPublishedShift } from '../shared/scale-unit-access';
import {
  handleReviewPublishedSwap, handleExecutePublishedSwap,
  handleNotifyPublishedScale,
  handleScaleConfirmationsSummary,
} from '../shared/scale-notifications';
import { manualShiftIssue } from '../../../lib/scale/manual-validation';
import { formatInTimeZone } from 'date-fns-tz';
import { SCALE_PLANNING_START } from '../../../lib/scale-planning-period';
import { ruleInputSchema } from '../../../lib/scale/rule-input';
import { corsHeadersFor } from '../_cors';

const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  Vary: "Origin",
};

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

type JsonRecord = Record<string, unknown>;

type RequestContext = {
  client: ReturnType<typeof createClient>;
  userId: string;
  email: string;
};

function response(body: JsonRecord, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function badRequest(message: string): Response {
  return response({ error: message }, 400);
}

function getString(value: unknown, field: string, maxLength = 160): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > maxLength) {
    throw new Error(`Invalid ${field}`);
  }
  return value.trim();
}

function getPositiveCents(value: unknown): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Invalid amount");
  return value;
}

async function authenticate(req: Request): Promise<RequestContext> {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) throw new Error("Unauthorized");

  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !key) throw new Error("Service unavailable");

  const client = createClient(url, key, { global: { headers: { Authorization: authorization } } });
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new Error("Unauthorized");
  return { client, userId: data.user.id, email: data.user.email || "" };
}

async function parseBody(req: Request, allowEmpty = false): Promise<JsonRecord> {
  const raw = await req.text();
  if (!raw.trim()) {
    if (allowEmpty) return {};
    throw new Error("Invalid request body");
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new Error("Invalid request body");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid request body");
  return body as JsonRecord;
}

async function requireManagerRole(context: RequestContext, companyId: string): Promise<Response | null> {
  const { data: membership, error } = await context.client
    .from("company_members")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", context.userId)
    .maybeSingle();
  if (error || !membership || !["owner", "admin", "manager"].includes(membership.role)) {
    return response({ error: "Apenas gestores podem gerenciar a instância do WhatsApp." }, 403);
  }
  return null;
}

async function walletSummary(context: RequestContext, url: URL): Promise<Response> {
  const start = url.searchParams.get("start");
  const end = url.searchParams.get("end");
  let query = context.client.from("wallet_entries").select("kind, amount_cents").is("deleted_at", null);
  if (start) query = query.gte("entry_date", start);
  if (end) query = query.lte("entry_date", end);
  const { data: entries, error } = await query;
  if (error) throw error;
  const { data: accounts, error: accountsError } = await context.client.from("wallet_accounts").select("opening_balance_cents");
  if (accountsError) throw accountsError;

  let income = 0;
  let expense = 0;
  let openingBalance = 0;
  for (const account of accounts ?? []) {
    openingBalance += Number(account.opening_balance_cents);
  }
  if (!Number.isSafeInteger(openingBalance)) throw new Error("Summary exceeds supported precision");
  for (const entry of entries ?? []) {
    const cents = Number(entry.amount_cents);
    if (!Number.isSafeInteger(cents)) throw new Error("Amount exceeds supported precision");
    if (entry.kind === "income") income += cents;
    if (entry.kind === "expense") expense += cents;
  }
  if (![income, expense].every(Number.isSafeInteger)) throw new Error("Summary exceeds supported precision");
  return response({ income_cents: income, expense_cents: expense, opening_balance_cents: openingBalance, balance_cents: openingBalance + income - expense });
}

async function handle(context: RequestContext, req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/(?:functions\/v1\/)?atentai-api/, "").replace(/\/$/, "") || "/";
  if (path === '/scale/crm') return handleScaleCrm(req, context.client, context.userId);
  if (path === '/scale/automation-status') {
    if(req.method!=='GET') return response({error:'Método não permitido'},405);
    const companyId=url.searchParams.get('company_id') || '';
    const unitId=url.searchParams.get('unit_id') || '';
    if(!/^[0-9a-f-]{36}$/i.test(companyId)||!/^[0-9a-f-]{36}$/i.test(unitId)) return response({error:'Escopo inválido'},400);
    const access=await context.client.rpc('has_company_access',{p_company_id:companyId,p_unit_id:unitId,p_manager_only:true});
    if(access.error||access.data!==true) return response({error:'Acesso restrito ao gestor'},403);
    const {getAdminClient}=await import('../evolution-api/common');
    const {restRemindersEnabled}=await import('../shared/scale-rest-reminders');
    try {
      const admin=getAdminClient();
      const status=await admin.rpc('get_scale_automation_status',{p_company_id:companyId,p_unit_id:unitId,p_actor_id:context.userId});
      const data=status.data;
      const ready=!status.error && data?.reminders_ready===true && data?.scheduler_recent===true && data?.channel_ready===true;
      return response({data:{reminders_active:restRemindersEnabled()&&ready,swap_ready:!status.error&&data?.swap_ready===true,consented_count:!status.error&&Number.isSafeInteger(data?.consented_count)&&data.consented_count>=0?data.consented_count:null}});
    } catch { return response({data:{reminders_active:false,swap_ready:false,consented_count:null}}); }
  }
  if (path === '/scale/notify-published') {
    const { supabaseAdmin } = await import('../../../integrations/supabase/client.server');
    return handleNotifyPublishedScale(req, context.client, supabaseAdmin, context.userId);
  }
  if (path === '/scale/confirmations-summary') {
    return handleScaleConfirmationsSummary(req, context.client);
  }
  if (path === '/scale/review-swap') {
    const { supabaseAdmin } = await import('../../../integrations/supabase/client.server');
    return handleReviewPublishedSwap(req, context.client, supabaseAdmin);
  }
  if (path === '/scale/execute-swap') {
    const { supabaseAdmin } = await import('../../../integrations/supabase/client.server');
    return handleExecutePublishedSwap(req, context.client, supabaseAdmin, context.userId);
  }
  if (path === '/scale/setup') return handleScaleSetup(req, context.client);
  if (path === '/scale/planning') return handleScalePlanning(req, context.client, context.userId);
  if (path === '/scale/vacations') return handleScaleVacations(req, context.client);
  const body = req.method === "GET" || req.method === "HEAD" ? {} : await parseBody(req, req.method === "DELETE");

  if (req.method === "GET" && path === "/me") {
    const { data: memberships, error: membershipError } = await context.client.from("company_members").select("id, company_id, unit_id, role, companies(id, name), company_units(id, name, timezone)").eq("user_id", context.userId);
    if (membershipError) throw membershipError;
    const companyIds = (memberships ?? []).map((membership) => membership.company_id);
    const { data: modules, error: moduleError } = companyIds.length === 0 ? { data: [], error: null } : await context.client.from("organization_modules").select("company_id, module_key, enabled").in("company_id", companyIds);
    if (moduleError) throw moduleError;
    const { data: isPlatformAdmin, error: adminError } = await context.client.rpc("is_platform_admin");
    if (adminError) throw adminError;
    const { data: bolsoProfile } = await context.client.from("bolso_profiles").select("display_name").eq("user_id", context.userId).maybeSingle();
    return response({ user_id: context.userId, email: context.email, display_name: bolsoProfile?.display_name || "", memberships: memberships ?? [], modules: modules ?? [], is_platform_admin: !!isPlatformAdmin });
  }

  if (req.method === "GET" && path === "/org/modules") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data, error } = await context.client.from("organization_modules").select("id, company_id, module_key, enabled, updated_at").eq("company_id", companyId);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/org/modules") {
    const companyId = getString(body.company_id, "company_id", 64);
    const moduleKey = getString(body.module_key, "module_key", 20);
    if (!["wallet", "scale"].includes(moduleKey) || typeof body.enabled !== "boolean") return badRequest("Invalid module settings");
    const { data, error } = await context.client.rpc("set_company_module", { p_company_id: companyId, p_module_key: moduleKey, p_enabled: body.enabled });
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/org/invites") {
    const companyId = getString(body.company_id, "company_id", 64);
    const email = getString(body.email, "email", 320);
    const role = getString(body.role, "role", 20);
    const unitId = body.unit_id === null || body.unit_id === undefined ? null : getString(body.unit_id, "unit_id", 64);
    if (!["admin", "manager", "employee"].includes(role)) return badRequest("Invalid invite role");
    const { data, error } = await context.client.rpc("create_company_invite", { p_company_id: companyId, p_email: email, p_role: role, p_unit_id: unitId });
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "GET" && path === "/org/members") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data, error } = await context.client.from("company_members").select("id, company_id, unit_id, role, user_id, created_at").eq("company_id", companyId).order("created_at");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/org/members/role") {
    const memberId = getString(body.member_id, "member_id", 64);
    const newRole = getString(body.new_role, "new_role", 20);
    if (!["owner", "admin", "manager", "employee"].includes(newRole)) return badRequest("Invalid role");
    const { data, error } = await context.client.rpc("set_member_role", { p_member_id: memberId, p_new_role: newRole });
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/org/members/remove") {
    const memberId = getString(body.member_id, "member_id", 64);
    const { error } = await context.client.rpc("remove_company_member", { p_member_id: memberId });
    if (error) throw error;
    return response({ success: true });
  }

  if (req.method === "GET" && path === "/org/invites") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data, error } = await context.client.from("organization_invites").select("id, company_id, unit_id, email, role, expires_at, accepted_at, created_at").eq("company_id", companyId).order("created_at", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/org/invites/revoke") {
    const inviteId = getString(body.invite_id, "invite_id", 64);
    const { error } = await context.client.rpc("revoke_invite", { p_invite_id: inviteId });
    if (error) throw error;
    return response({ success: true });
  }

  if (req.method === "POST" && path === "/org/units") {
    const companyId = getString(body.company_id, "company_id", 64);
    const name = getString(body.name, "name", 160);
    const timezone = body.timezone === undefined ? "America_Sao_Paulo" : getString(body.timezone, "timezone", 80);
    const { data, error } = await context.client.rpc("create_company_unit", { p_company_id: companyId, p_name: name, p_timezone: timezone });
    // Unit names are unique per company; explain the conflict instead of a generic 500.
    if (error?.code === "23505") return response({ error: "Já existe uma empresa/unidade com esse nome. Escolha outro nome ou abra a existente na lista abaixo." }, 409);
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "GET" && path === "/org/units") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data, error } = await context.client.from("company_units").select("id, company_id, name, timezone, created_at").eq("company_id", companyId).order("name");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "DELETE" && path === "/org/units") {
    const unitId = url.searchParams.get("id");
    const companyIdParam = url.searchParams.get("company_id");
    if (!unitId) return badRequest("id is required");

    const { data: unit, error: unitError } = await context.client
      .from("company_units")
      .select("id, company_id, name")
      .eq("id", unitId)
      .maybeSingle();
    if (unitError) throw unitError;
    if (!unit || (companyIdParam && unit.company_id !== companyIdParam)) {
      return response({ error: "Empresa/unidade não encontrada ou sem permissão." }, 404);
    }

    const { data: memberships, error: memError } = await context.client
      .from("company_members")
      .select("role, unit_id")
      .eq("company_id", unit.company_id)
      .eq("user_id", context.userId);
    if (memError) throw memError;

    const canDelete = (memberships ?? []).some(
      (m) => ["owner", "admin", "manager"].includes(m.role) && (!m.unit_id || m.unit_id === unitId),
    );
    if (!canDelete) {
      return response({ error: "Apenas administradores ou gestores podem excluir uma empresa/unidade." }, 403);
    }

    const directAttempt = await context.client
      .from("company_units")
      .delete()
      .eq("id", unitId)
      .eq("company_id", unit.company_id)
      .select("id")
      .maybeSingle();

    if (!directAttempt.error && directAttempt.data) {
      return response({ success: true, deleted_id: unitId });
    }

    const serviceUrl = Deno.env.get("SUPABASE_URL") || Deno.env.get("VITE_SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
    const adminClient = serviceUrl && serviceKey ? createClient(serviceUrl, serviceKey) : null;
    if (!adminClient) {
      if (directAttempt.error?.code === "23503") {
        return response({ error: "Esta unidade possui registros vinculados que impedem a exclusão direta." }, 409);
      }
      if (directAttempt.error) {
        return response({ error: `Não foi possível excluir a unidade (${directAttempt.error.message || directAttempt.error.code || "erro de permissão"}).` }, 409);
      }
      return response({ error: "Sem permissão no banco para excluir esta unidade." }, 403);
    }

    // Clean up nullable references and unit-scoped scale child tables in strict FK dependency order
    // BEFORE deleting company_units so FK NO ACTION / audit triggers never block deletion.
    const cleanupErrors: string[] = [];
    const safeRun = async (label: string, op: () => PromiseLike<{ error?: { code?: string; message?: string; details?: string } | null }>) => {
      try {
        const res = await op();
        if (res?.error) {
          cleanupErrors.push(`${label}: ${res.error.code || ""} ${res.error.message || ""}`.trim());
        }
      } catch (err) {
        cleanupErrors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
      }
    };

    const [{ data: empRows }, { data: shiftRows }, { data: ruleRows }, { data: pubRows }, { data: planRows }] = await Promise.all([
      adminClient.from("scale_employees").select("id").eq("unit_id", unitId),
      adminClient.from("scale_shifts").select("id").eq("unit_id", unitId),
      adminClient.from("scale_rules").select("id").eq("unit_id", unitId),
      adminClient.from("scale_publications").select("id").eq("unit_id", unitId),
      adminClient.from("scale_weekly_plans").select("id").eq("unit_id", unitId),
    ]);
    const empIds = (empRows ?? []).map((r) => r.id);
    const shiftIds = (shiftRows ?? []).map((r) => r.id);
    const ruleIds = (ruleRows ?? []).map((r) => r.id);
    const pubIds = (pubRows ?? []).map((r) => r.id);
    const planIds = (planRows ?? []).map((r) => r.id);

    await safeRun("company_members", () => adminClient.from("company_members").update({ unit_id: null }).eq("unit_id", unitId));
    await safeRun("audit_events", () => adminClient.from("audit_events").update({ unit_id: null }).eq("unit_id", unitId));
    await safeRun("organization_invites", () => adminClient.from("organization_invites").delete().eq("unit_id", unitId));

    await safeRun("scale_shift_confirmations", () => adminClient.from("scale_shift_confirmations").delete().eq("unit_id", unitId));
    if (shiftIds.length > 0) {
      await safeRun("scale_shift_confirmations_by_shift", () => adminClient.from("scale_shift_confirmations").delete().in("shift_id", shiftIds));
    }
    if (empIds.length > 0) {
      await safeRun("scale_shift_confirmations_by_emp", () => adminClient.from("scale_shift_confirmations").delete().in("employee_id", empIds));
    }

    await safeRun("scale_shift_requests", () => adminClient.from("scale_shift_requests").delete().eq("unit_id", unitId));
    if (shiftIds.length > 0) {
      await safeRun("scale_shift_requests_by_shift", () => adminClient.from("scale_shift_requests").delete().in("target_shift_id", shiftIds));
    }
    if (empIds.length > 0) {
      await safeRun("scale_shift_requests_by_emp", () => adminClient.from("scale_shift_requests").delete().in("requester_employee_id", empIds));
    }

    await safeRun("scale_vacations", () => adminClient.from("scale_vacations").delete().eq("unit_id", unitId));
    if (empIds.length > 0) {
      await safeRun("scale_vacations_by_emp", () => adminClient.from("scale_vacations").delete().in("employee_id", empIds));
    }

    await safeRun("scale_shifts", () => adminClient.from("scale_shifts").delete().eq("unit_id", unitId));
    if (planIds.length > 0) {
      await safeRun("scale_shifts_by_plan", () => adminClient.from("scale_shifts").delete().in("plan_id", planIds));
    }
    if (empIds.length > 0) {
      await safeRun("scale_shifts_by_emp", () => adminClient.from("scale_shifts").delete().in("employee_id", empIds));
    }

    // scale_schedule_versions references scale_publications(id): must be deleted BEFORE scale_publications.
    await safeRun("scale_schedule_versions", () => adminClient.from("scale_schedule_versions").delete().eq("unit_id", unitId));
    if (pubIds.length > 0) {
      await safeRun("scale_schedule_versions_by_pub", () => adminClient.from("scale_schedule_versions").delete().in("publication_id", pubIds));
    }
    await safeRun("scale_publications", () => adminClient.from("scale_publications").delete().eq("unit_id", unitId));
    await safeRun("scale_weekly_plans", () => adminClient.from("scale_weekly_plans").delete().eq("unit_id", unitId));
    await safeRun("scale_employee_availability", () => adminClient.from("scale_employee_availability").delete().eq("unit_id", unitId));
    if (empIds.length > 0) {
      await safeRun("scale_employee_availability_by_emp", () => adminClient.from("scale_employee_availability").delete().in("employee_id", empIds));
      await safeRun("scale_crm_records", () => adminClient.from("scale_crm_records").delete().in("employee_id", empIds));
    }
    await safeRun("scale_employees", () => adminClient.from("scale_employees").delete().eq("unit_id", unitId));
    // Delete scale_setup_configs BEFORE scale_setup_audit so any ON DELETE audit trigger row is also cleared.
    await safeRun("scale_setup_configs", () => adminClient.from("scale_setup_configs").delete().eq("unit_id", unitId));
    await safeRun("scale_setup_audit", () => adminClient.from("scale_setup_audit").delete().eq("unit_id", unitId));
    if (ruleIds.length > 0) {
      await safeRun("scale_rule_versions", () => adminClient.from("scale_rule_versions").delete().in("rule_id", ruleIds));
    }
    await safeRun("scale_rules", () => adminClient.from("scale_rules").delete().eq("unit_id", unitId));
    // Re-null audit_events in case any child delete trigger inserted a unit-scoped audit record.
    await safeRun("audit_events_recheck", () => adminClient.from("audit_events").update({ unit_id: null }).eq("unit_id", unitId));

    const adminDelete = await adminClient
      .from("company_units")
      .delete()
      .eq("id", unitId)
      .eq("company_id", unit.company_id)
      .select("id")
      .maybeSingle();

    if (adminDelete.error) {
      console.error("delete unit failed", {
        unitId,
        code: adminDelete.error.code,
        message: adminDelete.error.message,
        details: adminDelete.error.details,
        cleanupErrors,
      });
      const detailHint = adminDelete.error.details || adminDelete.error.message || cleanupErrors[0] || "";
      return response(
        {
          error:
            adminDelete.error.code === "23503"
              ? `Não foi possível excluir: existem registros protegidos vinculados a esta unidade${detailHint ? ` (${detailHint})` : ""}.`
              : `Não foi possível excluir esta unidade (${detailHint || "erro no banco"}).`,
        },
        409,
      );
    }
    if (!adminDelete.data) {
      return response({ error: "Empresa/unidade não encontrada." }, 404);
    }

    await safeRun("audit_events_insert", () =>
      adminClient.from("audit_events").insert({
        company_id: unit.company_id,
        unit_id: null,
        actor_user_id: context.userId,
        event_type: "unit_deleted",
        entity_type: "company_units",
        entity_id: unitId,
        details: { name: unit.name },
      }),
    );

    return response({ success: true, deleted_id: unitId });
  }

  if (req.method === "GET" && path === "/org/audit") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data, error } = await context.client.from("audit_events").select("id, company_id, unit_id, event_type, entity_type, entity_id, details, created_at").eq("company_id", companyId).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/platform/suspend") {
    const companyId = getString(body.company_id, "company_id", 64);
    const reason = getString(body.reason, "reason", 500);
    if (typeof body.suspend !== "boolean") return badRequest("suspend is required");
    const { data, error } = await context.client.rpc("suspend_organization", { p_company_id: companyId, p_reason: reason, p_suspend: body.suspend });
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "GET" && path === "/platform/audit") {
    const { data: isAdmin, error: adminError } = await context.client.rpc("is_platform_admin");
    if (adminError) throw adminError;
    if (!isAdmin) return response({ error: "Platform administrator access required" }, 403);
    const { data, error } = await context.client.from("audit_events").select("id, company_id, unit_id, event_type, entity_type, entity_id, details, created_at").order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/org/invites/accept") {
    const token = getString(body.token, "token", 128);
    const { data, error } = await context.client.rpc("accept_company_invite", { p_token: token });
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "GET" && path === "/platform/organizations") {
    const { data: isAdmin, error: adminError } = await context.client.rpc("is_platform_admin");
    if (adminError) throw adminError;
    if (!isAdmin) return response({ error: "Platform administrator access required" }, 403);
    const { data, error } = await context.client.from("companies").select("id, name, created_at, company_units(id, name, timezone), organization_modules(module_key, enabled)").order("created_at", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/platform/users") {
    const { data, error } = await context.client.rpc("admin_list_users");
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/platform/tokens/recharge") {
    const userId = getString(body.user_id, "user_id", 64);
    const tokens = body.tokens;
    if (typeof tokens !== "number" || !Number.isInteger(tokens) || tokens <= 0 || tokens > 1_000_000_000) return badRequest("tokens must be a positive integer");
    const note = body.note === undefined ? "" : getString(body.note, "note", 500);
    const { data, error } = await context.client.rpc("admin_recharge_tokens", { p_user: userId, p_tokens: tokens, p_note: note });
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ balance_tokens: data }, 201);
  }

  if (req.method === "POST" && path === "/platform/users/suspend") {
    const userId = getString(body.user_id, "user_id", 64);
    if (typeof body.suspend !== "boolean") return badRequest("suspend is required");
    const reason = body.suspend ? getString(body.reason, "reason", 500) : "";
    const { error } = await context.client.rpc("admin_set_user_suspended", { p_user: userId, p_suspended: body.suspend, p_reason: reason });
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ ok: true });
  }

  if (req.method === "GET" && path === "/platform/whatsapp-messages") {
    const { data: isAdmin } = await context.client.rpc("is_platform_admin");
    // Platform admins see every organization; owners/admins see only their own organizations.
    let companyIds: string[] | null = null;
    if (!isAdmin) {
      const { data: own, error: ownError } = await context.client.from("company_members").select("company_id").eq("user_id", context.userId).in("role", ["owner", "admin", "manager"]);
      if (ownError) return response({ error: 'Access denied' }, 403);
      companyIds = (own ?? []).map((r: any) => r.company_id);
      if (companyIds.length === 0) return response({ error: "Access denied" }, 403);
    }
    const serviceUrl = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!serviceUrl || !serviceKey) throw new Error('Service unavailable');
    const svc = createClient(serviceUrl, serviceKey);
    let q = svc
      .from("whatsapp_messages")
      .select("id, instance_id, direction, remote_phone, body, status, created_at, whatsapp_instances!inner(instance_name, connection_status, module_key), companies(name)")
      .order("created_at", { ascending: false })
      .limit(500);
    if (companyIds) q = q.in("tenant_id", companyIds);
    const companyFilter = url.searchParams.get('company_id');
    const moduleFilter = url.searchParams.get('module_key');
    const phoneFilter = url.searchParams.get('phone');
    if (companyFilter) q = q.eq('tenant_id', companyFilter);
    if (moduleFilter) q = q.eq('whatsapp_instances.module_key', moduleFilter);
    if (phoneFilter) q = q.eq('remote_phone', phoneFilter);
    const { data, error } = await q;
    if (error) return response({ error: "Could not load messages" }, 500);
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/platform/errors") {
    const { data, error } = await context.client.rpc("admin_list_errors");
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/platform/ledger") {
    const userId = url.searchParams.get("user_id");
    if (!userId) return badRequest("user_id is required");
    const { data, error } = await context.client.from("token_ledger").select("id, user_id, kind, tokens, balance_after, note, agent_slug, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/platform/token-pool") {
    const { data, error } = await context.client.rpc("admin_get_token_pool");
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ data: data?.[0] ?? { total_tokens: 0, reserved_tokens: 0, consumed_tokens: 0, updated_at: null } });
  }

  if (req.method === "POST" && path === "/platform/token-pool/adjust") {
    const kind = getString(body.kind, "kind", 20);
    if (!["recharge", "reserve", "adjustment"].includes(kind)) return badRequest("Invalid kind");
    const tokens = Number(body.tokens);
    if (!Number.isInteger(tokens) || tokens === 0) return badRequest("tokens must be a non-zero integer");
    const note = body.note === undefined ? "" : getString(body.note, "note", 500);
    const { data, error } = await context.client.rpc("admin_adjust_token_pool", { p_kind: kind, p_tokens: tokens, p_note: note });
    if (error) return response({ error: error.message.includes("platform admin") ? "Platform administrator access required" : error.message }, error.message.includes("platform admin") ? 403 : 400);
    return response({ data: data?.[0] ?? null });
  }

  if (req.method === "GET" && path === "/platform/token-pool/history") {
    const { data, error } = await context.client.rpc("admin_list_pool_history");
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/platform/consumption") {
    const { data, error } = await context.client.rpc("admin_global_consumption");
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/platform/coupons") {
    const { data, error } = await context.client.rpc("admin_list_coupons");
    if (error) return response({ error: "Platform administrator access required" }, 403);
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/platform/coupons") {
    const code = getString(body.code, "code", 50);
    const description = body.description === undefined ? null : getString(body.description, "description", 500);
    const discountPercent = Number(body.discount_percent);
    if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) return badRequest("discount_percent must be 0-100");
    const maxRedemptions = Number(body.max_redemptions);
    if (!Number.isInteger(maxRedemptions) || maxRedemptions < 1) return badRequest("max_redemptions must be >= 1");
    const expiresAt = body.expires_at === undefined || body.expires_at === null ? null : getString(body.expires_at, "expires_at", 40);
    const { data, error } = await context.client.rpc("admin_create_coupon", { p_code: code, p_description: description, p_discount_percent: discountPercent, p_max_redemptions: maxRedemptions, p_expires_at: expiresAt });
    if (error) return response({ error: error.message.includes("platform admin") ? "Platform administrator access required" : error.message }, error.message.includes("platform admin") ? 403 : 400);
    return response({ data: { id: data } }, 201);
  }

  if (req.method === "POST" && path === "/platform/coupons/update") {
    const couponId = getString(body.coupon_id, "coupon_id", 64);
    const isActive = body.is_active === undefined ? undefined : typeof body.is_active === "boolean" ? body.is_active : undefined;
    const description = body.description === undefined ? undefined : getString(body.description, "description", 500);
    const discountPercent = body.discount_percent === undefined ? undefined : Number(body.discount_percent);
    if (discountPercent !== undefined && (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100)) return badRequest("discount_percent must be 0-100");
    const maxRedemptions = body.max_redemptions === undefined ? undefined : Number(body.max_redemptions);
    if (maxRedemptions !== undefined && (!Number.isInteger(maxRedemptions) || maxRedemptions < 1)) return badRequest("max_redemptions must be >= 1");
    const expiresAt = body.expires_at === undefined ? undefined : body.expires_at === null ? null : getString(body.expires_at, "expires_at", 40);
    const { error } = await context.client.rpc("admin_update_coupon", { p_coupon_id: couponId, p_is_active: isActive ?? null, p_description: description ?? null, p_discount_percent: discountPercent ?? null, p_max_redemptions: maxRedemptions ?? null, p_expires_at: expiresAt ?? null });
    if (error) return response({ error: error.message.includes("platform admin") ? "Platform administrator access required" : error.message }, error.message.includes("platform admin") ? 403 : 400);
    return response({ success: true });
  }

  if (req.method === "GET" && path === "/wallet/summary") return walletSummary(context, url);

  if (req.method === "GET" && path === "/wallet/categories") {
    const { data, error } = await context.client.from("wallet_categories").select("id, name, kind, created_at").order("name");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/wallet/accounts") {
    const { data, error } = await context.client.from("wallet_accounts").select("id, name, opening_balance_cents, currency, created_at").order("name");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/wallet/budgets") {
    const { data, error } = await context.client.from("wallet_budgets").select("id, category_id, period_start, period_end, limit_cents, alert_percent, created_at").order("period_start", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/wallet/budgets") {
    const categoryId = body.category_id === null || body.category_id === undefined ? null : getString(body.category_id, "category_id", 64);
    const periodStart = getString(body.period_start, "period_start", 10);
    const periodEnd = getString(body.period_end, "period_end", 10);
    const limitCents = getPositiveCents(body.limit_cents);
    const alertPercent = body.alert_percent === undefined ? 80 : Number(body.alert_percent);
    if (!Number.isInteger(alertPercent) || alertPercent < 1 || alertPercent > 100) return badRequest("Invalid alert percentage");
    const { data, error } = await context.client.from("wallet_budgets").insert({ category_id: categoryId, period_start: periodStart, period_end: periodEnd, limit_cents: limitCents, alert_percent: alertPercent }).select("id, category_id, period_start, period_end, limit_cents, alert_percent, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "GET" && path === "/wallet/entries") {
    let query = context.client.from("wallet_entries").select("id, category_id, account_id, kind, amount_cents, entry_date, description, recurrence, created_at").is("deleted_at", null).order("entry_date", { ascending: false });
    const kind = url.searchParams.get("kind");
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    if (kind === "income" || kind === "expense") query = query.eq("kind", kind);
    if (start) query = query.gte("entry_date", start);
    if (end) query = query.lte("entry_date", end);
    const { data, error } = await query;
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "DELETE" && path === "/wallet/entries") {
    const entryId = url.searchParams.get("id");
    if (!entryId) return badRequest("id is required");
    const { error } = await context.client.from("wallet_entries").update({ deleted_at: new Date().toISOString() }).eq("id", entryId);
    if (error) throw error;
    return response({ success: true });
  }

  if (req.method === "DELETE" && path === "/wallet/categories") {
    const categoryId = url.searchParams.get("id");
    if (!categoryId) return badRequest("id is required");
    const { error } = await context.client.from("wallet_categories").delete().eq("id", categoryId);
    if (error) throw error;
    return response({ success: true });
  }

  if (req.method === "DELETE" && path === "/wallet/accounts") {
    const accountId = url.searchParams.get("id");
    if (!accountId) return badRequest("id is required");
    const { error } = await context.client.from("wallet_accounts").delete().eq("id", accountId);
    if (error) throw error;
    return response({ success: true });
  }

  if (req.method === "DELETE" && path === "/wallet/budgets") {
    const budgetId = url.searchParams.get("id");
    if (!budgetId) return badRequest("id is required");
    const { error } = await context.client.from("wallet_budgets").delete().eq("id", budgetId);
    if (error) throw error;
    return response({ success: true });
  }

  if (req.method === "POST" && path === "/wallet/categories") {
    const name = getString(body.name, "name", 80);
    const kind = body.kind === undefined ? "both" : getString(body.kind, "kind", 10);
    if (!["income", "expense", "both"].includes(kind)) return badRequest("Invalid category kind");
    const { data, error } = await context.client.from("wallet_categories").insert({ name, kind }).select("id, name, kind, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "POST" && path === "/wallet/accounts") {
    const name = getString(body.name, "name", 100);
    const openingBalance = body.opening_balance_cents === undefined ? 0 : Number(body.opening_balance_cents);
    if (!Number.isSafeInteger(openingBalance)) return badRequest("Invalid opening balance");
    const { data, error } = await context.client.from("wallet_accounts").insert({ name, opening_balance_cents: openingBalance }).select("id, name, opening_balance_cents, currency, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "POST" && path === "/wallet/entries") {
    const categoryId = getString(body.category_id, "category_id", 64);
    const accountId = getString(body.account_id, "account_id", 64);
    const kind = getString(body.kind, "kind", 10);
    const entryDate = getString(body.entry_date, "entry_date", 10);
    const amountCents = getPositiveCents(body.amount_cents);
    if (!["income", "expense"].includes(kind)) return badRequest("Invalid entry kind");
    const description = body.description === undefined ? null : getString(body.description, "description", 500);
    const recurrence = body.recurrence === undefined ? "none" : getString(body.recurrence, "recurrence", 10);
    if (!["none", "monthly", "weekly"].includes(recurrence)) return badRequest("Invalid recurrence");
    const { data, error } = await context.client.from("wallet_entries").insert({ category_id: categoryId, account_id: accountId, kind, entry_date: entryDate, amount_cents: amountCents, description, recurrence }).select("id, category_id, account_id, kind, amount_cents, entry_date, description, recurrence, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "POST" && path === "/scale/employees") {
    const companyId = getString(body.company_id, "company_id", 64);
    const unitId = getString(body.unit_id, "unit_id", 64);
    const displayName = getString(body.display_name, "display_name", 160);
    const result = await createScaleEmployee(context.client, companyId, unitId, displayName);
    return response(result.body, result.status);
  }

  if (req.method === "DELETE" && path === "/scale/shifts") {
    const shiftId = url.searchParams.get("id");
    if (!shiftId) return badRequest("id is required");
    const { data, error } = await context.client.from("scale_shifts").delete().eq("id", shiftId).eq("status","draft").select("id").maybeSingle();
    if (error) throw error;
    if (!data) return response({ error: "Turno não encontrado ou sem permissão." }, 404);
    return response({ success: true });
  }

  if (req.method === "DELETE" && path === "/scale/employees") {
    return handleScaleEmployeeDelete(req, context.client, context.userId);
  }

  if (req.method === "POST" && path === "/scale/companies") {
    const companyName = getString(body.company_name, "company_name", 160);
    const unitName = getString(body.unit_name, "unit_name", 160);
    const timezone = body.timezone === undefined ? "America/Sao_Paulo" : getString(body.timezone, "timezone", 80);
    const { data, error } = await context.client.rpc("create_company_with_unit", { p_company_name: companyName, p_unit_name: unitName, p_timezone: timezone }).single();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "GET" && path === "/scale/employees") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data, error } = await context.client.from("scale_employees").select("id, company_id, unit_id, user_id, display_name, active, created_at").eq("unit_id", unitId).order("display_name");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/scale/shifts") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data, error } = await context.client.from("scale_shifts").select("id, unit_id, employee_id, starts_at, ends_at, break_minutes, status, scale_employees(display_name, user_id)").eq("unit_id", unitId).order("starts_at");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/scale/requests") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data, error } = await context.client.from("scale_shift_requests").select("id, unit_id, requester_employee_id, target_shift_id, request_type, requested_starts_at, requested_ends_at, reason, status, reviewed_at, created_at, scale_employees(display_name, user_id)").eq("unit_id", unitId).order("created_at", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/scale/shifts") {
    const companyId = getString(body.company_id, "company_id", 64);
    const unitId = getString(body.unit_id, "unit_id", 64);
    const employeeId = getString(body.employee_id, "employee_id", 64);
    const startsAt = getString(body.starts_at, "starts_at", 40);
    const endsAt = getString(body.ends_at, "ends_at", 40);
    const breakMinutes = body.break_minutes === undefined ? 0 : Number(body.break_minutes);
    if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(startsAt)||!/(?:Z|[+-]\d{2}:\d{2})$/i.test(endsAt)) return badRequest("Informe horários com fuso horário explícito.");
    const issue=manualShiftIssue(startsAt,endsAt,breakMinutes);
    if(issue)return badRequest(issue);
    const access=await context.client.rpc("has_company_access",{p_company_id:companyId,p_unit_id:unitId,p_manager_only:true});
    if(access.error||access.data!==true)return response({error:"Apenas gestores desta unidade."},403);
    const employee=await context.client.from("scale_employees").select("id").eq("id",employeeId).eq("company_id",companyId).eq("unit_id",unitId).eq("active",true).maybeSingle();
    if(employee.error||!employee.data)return badRequest("Selecione um funcionário ativo desta unidade.");
    const unit=await context.client.from("company_units").select("timezone").eq("company_id",companyId).eq("id",unitId).maybeSingle();
    if(unit.error||!unit.data?.timezone)return response({error:"Não foi possível verificar o fuso horário da unidade."},503);
    if(formatInTimeZone(startsAt,unit.data.timezone,"yyyy-MM-dd")<SCALE_PLANNING_START)return badRequest("Não são permitidos novos turnos anteriores a 16/12/2026.");
    const overlaps=await context.client.from("scale_shifts").select("id").eq("employee_id",employeeId).eq("company_id",companyId).eq("unit_id",unitId).neq("status","cancelled").lt("starts_at",endsAt).gt("ends_at",startsAt).limit(1);
    if(overlaps.error)return response({error:"Não foi possível validar os conflitos de turno."},503);
    if(overlaps.data?.length)return response({error:"Já existe um turno deste funcionário no período."},409);
    const { data, error } = await context.client.from("scale_shifts").insert({ company_id: companyId, unit_id: unitId, employee_id: employeeId, starts_at: startsAt, ends_at: endsAt, break_minutes: breakMinutes }).select("id, company_id, unit_id, employee_id, starts_at, ends_at, break_minutes, status, created_by").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "POST" && path === "/scale/requests") {
    const companyId = getString(body.company_id, "company_id", 64);
    const unitId = getString(body.unit_id, "unit_id", 64);
    const requesterEmployeeId = getString(body.requester_employee_id, "requester_employee_id", 64);
    const requestType = getString(body.request_type, "request_type", 20);
    if (!["time_off", "swap", "unavailability", "correction"].includes(requestType)) return badRequest("Invalid request type");
    const start=body.requested_starts_at??null,end=body.requested_ends_at??null;
    const needsPeriod=requestType==="time_off"||requestType==="unavailability";
    const validInstant=(v:unknown)=>typeof v==="string"&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(v)&&Number.isFinite(Date.parse(v));
    if(needsPeriod||start!==null||end!==null){
      if(!validInstant(start)||!validInstant(end)||Date.parse(end)<=Date.parse(start))return badRequest("Informe início e fim válidos, com fuso horário explícito.");
    }
    const requestScope={companyId,unitId,employeeId:requesterEmployeeId,userId:context.userId};
    if(!await canActForScaleEmployee(context.client,requestScope))return response({error:"Colaborador não pertence à unidade ou não está autorizado."},403);
    if(body.target_shift_id!=null){
      if(typeof body.target_shift_id!=="string"||!await isScopedPublishedShift(context.client,requestScope,body.target_shift_id))return badRequest("O turno solicitado deve estar publicado e pertencer ao colaborador desta unidade.");
    }
    const payload = { company_id: companyId, unit_id: unitId, requester_employee_id: requesterEmployeeId, target_shift_id: body.target_shift_id ?? null, request_type: requestType, requested_starts_at: body.requested_starts_at ?? null, requested_ends_at: body.requested_ends_at ?? null, reason: body.reason ?? null };
    const { data, error } = await context.client.from("scale_shift_requests").insert(payload).select("id, company_id, unit_id, requester_employee_id, target_shift_id, request_type, requested_starts_at, requested_ends_at, reason, status, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  const approvalMatch = path.match(/^\/scale\/requests\/([0-9a-f-]+)\/decision$/i);
  if (req.method === "POST" && approvalMatch) {
    if (typeof body.approved !== "boolean") return badRequest("approved is required");
    if (body.approved) {
      const {data: request, error: requestError} = await context.client.from('scale_shift_requests').select('request_type').eq('id',approvalMatch[1]).maybeSingle();
      if(requestError || !request)return response({error:'Pedido indisponível.'},404);
      if(request.request_type==='swap')return response({error:'A troca exige validação e atualização transacional da escala publicada.'},409);
    }
    const { data, error } = await context.client.rpc("approve_shift_request", { p_request_id: approvalMatch[1], p_approve: body.approved });
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/scale/publications") {
    return response({error:"Use Planejar escala para revisar e publicar a semana com todas as validações."},409);
  }

  // ============ TICKETS ============

  if (req.method === "GET" && path === "/tickets") {
    let query = context.client.from("support_tickets").select("id, company_id, requester_user_id, subject, description, category, priority, status, assignee_id, created_at, updated_at").order("created_at", { ascending: false }).limit(50);
    const status = url.searchParams.get("status");
    const category = url.searchParams.get("category");
    const priority = url.searchParams.get("priority");
    if (status) query = query.eq("status", status);
    if (category) query = query.eq("category", category);
    if (priority) query = query.eq("priority", priority);
    const { data, error } = await query;
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/tickets") {
    const subject = getString(body.subject, "subject", 200);
    const description = getString(body.description, "description", 5000);
    const category = body.category === undefined ? "general" : getString(body.category, "category", 20);
    const priority = body.priority === undefined ? "normal" : getString(body.priority, "priority", 10);
    const companyId = body.company_id === null || body.company_id === undefined ? null : getString(body.company_id, "company_id", 64);
    if (!["general", "billing", "technical", "agent", "feature_request"].includes(category)) return badRequest("Invalid category");
    if (!["low", "normal", "high", "urgent"].includes(priority)) return badRequest("Invalid priority");
    const { data, error } = await context.client.from("support_tickets").insert({ subject, description, category, priority, company_id: companyId, requester_user_id: context.userId }).select("id, subject, category, priority, status, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "PATCH" && path === "/tickets") {
    const ticketId = url.searchParams.get("id");
    if (!ticketId) return badRequest("id is required");
    const updates: Record<string, unknown> = {};
    if (body.status !== undefined) { const s = getString(body.status, "status", 20); if (!["open", "in_progress", "waiting_client", "resolved"].includes(s)) return badRequest("Invalid status"); updates.status = s; }
    if (body.priority !== undefined) { const p = getString(body.priority, "priority", 10); if (!["low", "normal", "high", "urgent"].includes(p)) return badRequest("Invalid priority"); updates.priority = p; }
    if (body.assignee_id !== undefined) updates.assignee_id = body.assignee_id;
    if (Object.keys(updates).length === 0) return badRequest("No fields to update");
    updates.updated_at = new Date().toISOString();
    const { data, error } = await context.client.from("support_tickets").update(updates).eq("id", ticketId).select("id, status, priority, assignee_id, updated_at").maybeSingle();
    if (error?.code === "42501") return response({ error: "Sem permissão para alterar este ticket." }, 403);
    if (error) throw error;
    if (!data) return response({ error: "Ticket não encontrado." }, 404);
    return response({ data });
  }

  if (req.method === "GET" && path === "/tickets/replies") {
    const ticketId = url.searchParams.get("ticket_id");
    if (!ticketId) return badRequest("ticket_id is required");
    const { data, error } = await context.client.from("ticket_replies").select("id, ticket_id, author_user_id, body, is_internal, created_at").eq("ticket_id", ticketId).order("created_at");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/tickets/replies") {
    const ticketId = getString(body.ticket_id, "ticket_id", 64);
    const replyBody = getString(body.body, "body", 5000);
    const isInternal = body.is_internal === true;
    const { data, error } = await context.client.from("ticket_replies").insert({ ticket_id: ticketId, author_user_id: context.userId, body: replyBody, is_internal: isInternal }).select("id, ticket_id, body, is_internal, created_at").maybeSingle();
    if (error?.code === "42501") return response({ error: "Sem permissão para responder este ticket." }, 403);
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ CALL RECORDS ============

  if (req.method === "GET" && path === "/calls") {
    let query = context.client.from("call_records").select("id, company_id, caller_user_id, assignee_id, subject, notes, scheduled_at, duration_minutes, status, created_at, updated_at").order("created_at", { ascending: false }).limit(50);
    const status = url.searchParams.get("status");
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/calls") {
    const companyId = body.company_id === null || body.company_id === undefined ? null : getString(body.company_id, "company_id", 64);
    const subject = getString(body.subject, "subject", 200);
    const notes = body.notes === undefined ? null : getString(body.notes, "notes", 5000);
    const scheduledAt = body.scheduled_at === undefined ? null : getString(body.scheduled_at, "scheduled_at", 40);
    const status = body.status === undefined ? "scheduled" : getString(body.status, "status", 20);
    if (!["scheduled", "completed", "canceled", "no_answer"].includes(status)) return badRequest("Invalid call status");
    const { data, error } = await context.client.from("call_records").insert({ company_id: companyId, caller_user_id: context.userId, subject, notes, scheduled_at: scheduledAt, status }).select("id, subject, status, scheduled_at, created_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ PLANS ============

  if (req.method === "GET" && path === "/plans") {
    const { data, error } = await context.client.from("subscription_plans").select("id, name, price_cents, monthly_message_quota, monthly_token_quota, features, is_active").eq("is_active", true).order("price_cents");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/me/subscription") {
    const { data, error } = await context.client.from("user_subscriptions").select("id, plan_id, status, billing_period_start, billing_period_end, subscription_plans(name, price_cents, monthly_message_quota, monthly_token_quota, features)").eq("user_id", context.userId).maybeSingle();
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/me/subscription") {
    return response({ error: "Pagamentos ainda não estão configurados. Use o modo de homologação sem cobrança." }, 409);
  }

  if (req.method === "GET" && path === "/me/tokens") {
    const { data, error } = await context.client.from("user_token_balances").select("balance_tokens, is_suspended, updated_at").eq("user_id", context.userId).maybeSingle();
    if (error) throw error;
    return response({ data: data ?? { balance_tokens: 0, is_suspended: false, updated_at: null } });
  }

  if (req.method === "GET" && path === "/me/tokens/ledger") {
    const { data, error } = await context.client.from("token_ledger").select("id, kind, tokens, balance_after, note, agent_slug, created_at").eq("user_id", context.userId).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/me/tokens/purchase") {
    return response({ error: "Os pagamentos serão habilitados em breve. Procure o administrador para recargas manuais." }, 409);
  }

  if (req.method === "POST" && path === "/me/tokens/validate-coupon") {
    const code = getString(body.code, "code", 50);
    const { data, error } = await context.client.rpc("validate_token_coupon", { p_code: code });
    if (error) return response({ error: "Cupom inválido, expirado ou já utilizado." }, 400);
    if (!data || data.length === 0) return response({ error: "Cupom inválido, expirado ou já utilizado." }, 404);
    return response({ data: data[0] });
  }

  // ============ AGENTS ============

  if (req.method === "GET" && path === "/agents") {
    const { data, error } = await context.client.from("agent_registry").select("id, slug, display_name, category, description, is_enabled").eq("is_enabled", true).order("category");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/me/usage") {
    const periodStart = new Date(Date.now() - 30 * 86400000).toISOString();
    const { data, error } = await context.client.from("agent_usage").select("agent_slug, tokens_used, prompt_tokens, completion_tokens, created_at").eq("user_id", context.userId).gte("created_at", periodStart).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    const totalTokens = (data ?? []).reduce((sum: number, r: any) => sum + (r.tokens_used || 0), 0);
    const messageCount = data?.length ?? 0;
    return response({ data: data ?? [], summary: { total_tokens: totalTokens, message_count: messageCount } });
  }

  // ============ SUPER ADMIN ENDPOINTS ============

  if (req.method === "GET" && path === "/admin/stats") {
    const { data: isAdmin } = await context.client.rpc("is_platform_admin");
    if (!isAdmin) return response({ error: "Platform admin access required" }, 403);
    const [usersRes, orgsRes, ticketsRes, agentsRes, subsRes] = await Promise.all([
      context.client.from("company_members").select("user_id", { count: "exact", head: true }),
      context.client.from("companies").select("id", { count: "exact", head: true }),
      context.client.from("support_tickets").select("id", { count: "exact", head: true }),
      context.client.from("agent_usage").select("id", { count: "exact", head: true }),
      context.client.from("user_subscriptions").select("id, plan_id, subscription_plans(name, price_cents)", { count: "exact" }),
    ]);
    return response({
      total_users: usersRes.count ?? 0,
      total_organizations: orgsRes.count ?? 0,
      total_tickets: ticketsRes.count ?? 0,
      total_agent_calls: agentsRes.count ?? 0,
      subscriptions: subsRes.data ?? [],
    });
  }

  if (req.method === "GET" && path === "/admin/users") {
    const { data: isAdmin } = await context.client.rpc("is_platform_admin");
    if (!isAdmin) return response({ error: "Platform admin access required" }, 403);
    const { data, error } = await context.client.from("company_members").select("id, user_id, company_id, role, companies(name)").order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/admin/tickets") {
    const { data: isAdmin } = await context.client.rpc("is_platform_admin");
    if (!isAdmin) return response({ error: "Platform admin access required" }, 403);
    const { data, error } = await context.client.from("support_tickets").select("id, company_id, requester_user_id, subject, category, priority, status, assignee_id, created_at, updated_at").order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "GET" && path === "/admin/audit") {
    const { data: isAdmin } = await context.client.rpc("is_platform_admin");
    if (!isAdmin) return response({ error: "Platform admin access required" }, 403);
    const { data, error } = await context.client.from("audit_events").select("id, company_id, event_type, entity_type, entity_id, details, created_at").order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  // ============ BOLSO: PROFILE ============

  if (req.method === "GET" && path === "/bolso/profile") {
    const { data, error } = await context.client.from("bolso_profiles").select("id, user_id, display_name, phone, onboarding_step, onboarding_completed, created_at").maybeSingle();
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/bolso/profile") {
    const displayName = body.display_name === undefined ? undefined : getString(body.display_name, "display_name", 120);
    const phone = body.phone === undefined ? undefined : (body.phone === null ? null : getString(body.phone, "phone", 20));
    const onboardingStep = body.onboarding_step === undefined ? undefined : getString(body.onboarding_step, "onboarding_step", 30);
    const onboardingCompleted = body.onboarding_completed === undefined ? undefined : typeof body.onboarding_completed === "boolean" ? body.onboarding_completed : undefined;
    const updates: Record<string, unknown> = {};
    if (displayName !== undefined) updates.display_name = displayName;
    if (phone !== undefined) updates.phone = phone;
    if (onboardingStep !== undefined) updates.onboarding_step = onboardingStep;
    if (onboardingCompleted !== undefined) updates.onboarding_completed = onboardingCompleted;
    updates.updated_at = new Date().toISOString();
    const { data: existing } = await context.client.from("bolso_profiles").select("id").maybeSingle();
    if (existing) {
      const { data, error } = await context.client.from("bolso_profiles").update(updates).eq("id", existing.id).select("id, user_id, display_name, phone, onboarding_step, onboarding_completed").maybeSingle();
      if (error) throw error;
      return response({ data });
    }
    const insertPayload: Record<string, unknown> = { user_id: context.userId };
    if (displayName !== undefined) insertPayload.display_name = displayName;
    if (phone !== undefined) insertPayload.phone = phone;
    if (onboardingStep !== undefined) insertPayload.onboarding_step = onboardingStep;
    if (onboardingCompleted !== undefined) insertPayload.onboarding_completed = onboardingCompleted;
    const { data, error } = await context.client.from("bolso_profiles").insert(insertPayload).select("id, user_id, display_name, phone, onboarding_step, onboarding_completed").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ BOLSO: PERSONALITY ============

  if (req.method === "GET" && path === "/bolso/personality") {
    const { data, error } = await context.client.from("bolso_personality").select("id, user_id, tone, address_form, use_slang").maybeSingle();
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/bolso/personality") {
    const tone = body.tone === undefined ? undefined : getString(body.tone, "tone", 10);
    const addressForm = body.address_form === undefined ? undefined : getString(body.address_form, "address_form", 10);
    const useSlang = body.use_slang === undefined ? undefined : typeof body.use_slang === "boolean" ? body.use_slang : undefined;
    if (tone !== undefined && !["direct","consultant","funny"].includes(tone)) return badRequest("Invalid tone");
    if (addressForm !== undefined && !["voce","tu","senhor"].includes(addressForm)) return badRequest("Invalid address_form");
    const updates: Record<string, unknown> = {};
    if (tone !== undefined) updates.tone = tone;
    if (addressForm !== undefined) updates.address_form = addressForm;
    if (useSlang !== undefined) updates.use_slang = useSlang;
    updates.updated_at = new Date().toISOString();
    const { data: existing } = await context.client.from("bolso_personality").select("id").maybeSingle();
    if (existing) {
      const { data, error } = await context.client.from("bolso_personality").update(updates).eq("id", existing.id).select("id, tone, address_form, use_slang").maybeSingle();
      if (error) throw error;
      return response({ data });
    }
    const insertPayload: Record<string, unknown> = { user_id: context.userId };
    if (tone !== undefined) insertPayload.tone = tone;
    if (addressForm !== undefined) insertPayload.address_form = addressForm;
    if (useSlang !== undefined) insertPayload.use_slang = useSlang;
    const { data, error } = await context.client.from("bolso_personality").insert(insertPayload).select("id, tone, address_form, use_slang").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ BOLSO: NOTIFICATION PREFERENCES ============

  if (req.method === "GET" && path === "/bolso/notifications") {
    const { data, error } = await context.client.from("bolso_notification_prefs").select("id, user_id, frequency, alert_days, alert_time, quiet_start, quiet_end, max_messages_per_day, paused").maybeSingle();
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/bolso/notifications") {
    const frequency = body.frequency === undefined ? undefined : getString(body.frequency, "frequency", 10);
    const alertDays = body.alert_days === undefined ? undefined : getString(body.alert_days, "alert_days", 50);
    const alertTime = body.alert_time === undefined ? undefined : getString(body.alert_time, "alert_time", 5);
    const quietStart = body.quiet_start === undefined ? undefined : (body.quiet_start === null ? null : getString(body.quiet_start, "quiet_start", 5));
    const quietEnd = body.quiet_end === undefined ? undefined : (body.quiet_end === null ? null : getString(body.quiet_end, "quiet_end", 5));
    const maxMsgs = body.max_messages_per_day === undefined ? undefined : Number(body.max_messages_per_day);
    const paused = body.paused === undefined ? undefined : typeof body.paused === "boolean" ? body.paused : undefined;
    if (frequency !== undefined && !["daily","weekly","monthly"].includes(frequency)) return badRequest("Invalid frequency");
    if (maxMsgs !== undefined && (!Number.isInteger(maxMsgs) || maxMsgs < 0 || maxMsgs > 100)) return badRequest("Invalid max_messages_per_day");
    const updates: Record<string, unknown> = {};
    if (frequency !== undefined) updates.frequency = frequency;
    if (alertDays !== undefined) updates.alert_days = alertDays;
    if (alertTime !== undefined) updates.alert_time = alertTime;
    if (quietStart !== undefined) updates.quiet_start = quietStart;
    if (quietEnd !== undefined) updates.quiet_end = quietEnd;
    if (maxMsgs !== undefined) updates.max_messages_per_day = maxMsgs;
    if (paused !== undefined) updates.paused = paused;
    updates.updated_at = new Date().toISOString();
    const { data: existing } = await context.client.from("bolso_notification_prefs").select("id").maybeSingle();
    if (existing) {
      const { data, error } = await context.client.from("bolso_notification_prefs").update(updates).eq("id", existing.id).select("id, frequency, alert_days, alert_time, quiet_start, quiet_end, max_messages_per_day, paused").maybeSingle();
      if (error) throw error;
      return response({ data });
    }
    const insertPayload: Record<string, unknown> = { user_id: context.userId };
    Object.assign(insertPayload, updates);
    delete insertPayload.updated_at;
    const { data, error } = await context.client.from("bolso_notification_prefs").insert(insertPayload).select("id, frequency, alert_days, alert_time, quiet_start, quiet_end, max_messages_per_day, paused").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ BOLSO: CONSENTS ============

  if (req.method === "GET" && path === "/bolso/consents") {
    const { data, error } = await context.client.from("bolso_message_consents").select("id, consent_type, granted, granted_at, revoked_at, consent_text, created_at, updated_at").order("created_at");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/bolso/consents") {
    const consentType = getString(body.consent_type, "consent_type", 20);
    if (!["whatsapp","data_processing"].includes(consentType)) return badRequest("Invalid consent_type");
    const granted = typeof body.granted === "boolean" ? body.granted : undefined;
    if (granted === undefined) return badRequest("granted is required");
    const consentText = body.consent_text === undefined ? null : getString(body.consent_text, "consent_text", 2000);
    const now = new Date().toISOString();
    const { data: existing } = await context.client.from("bolso_message_consents").select("id").eq("consent_type", consentType).maybeSingle();
    if (existing) {
      const updates = { granted, granted_at: granted ? now : null, revoked_at: !granted ? now : null, consent_text: consentText, updated_at: now };
      const { data, error } = await context.client.from("bolso_message_consents").update(updates).eq("id", existing.id).select("id, consent_type, granted, granted_at, revoked_at").maybeSingle();
      if (error) throw error;
      await context.client.from("bolso_audit_events").insert({ user_id: context.userId, event_type: `consent_${consentType}_${granted ? 'granted' : 'revoked'}`, details: { consent_type: consentType } });
      return response({ data });
    }
    const { data, error } = await context.client.from("bolso_message_consents").insert({ user_id: context.userId, consent_type: consentType, granted, granted_at: granted ? now : null, revoked_at: !granted ? now : null, consent_text: consentText }).select("id, consent_type, granted, granted_at, revoked_at").maybeSingle();
    if (error) throw error;
    await context.client.from("bolso_audit_events").insert({ user_id: context.userId, event_type: `consent_${consentType}_${granted ? 'granted' : 'revoked'}`, details: { consent_type: consentType } });
    return response({ data }, 201);
  }

  // ============ BOLSO: BANK CONNECTIONS ============

  if (req.method === "GET" && path === "/bolso/connections") {
    const { data, error } = await context.client.from("bolso_bank_connections").select("id, institution_name, status, last_attempt_at, created_at, updated_at").order("created_at", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/bolso/connections") {
    const institutionName = getString(body.institution_name, "institution_name", 100);
    const { data, error } = await context.client.from("bolso_bank_connections").insert({ user_id: context.userId, institution_name: institutionName, status: "pending", last_attempt_at: new Date().toISOString() }).select("id, institution_name, status, last_attempt_at, created_at").maybeSingle();
    if (error) throw error;
    await context.client.from("bolso_audit_events").insert({ user_id: context.userId, event_type: "bank_connection_attempt", details: { institution_name: institutionName, status: "pending" } });
    return response({ data }, 201);
  }

  if (req.method === "DELETE" && path === "/bolso/connections") {
    const connectionId = url.searchParams.get("id");
    if (!connectionId) return badRequest("id is required");
    const { error } = await context.client.from("bolso_bank_connections").delete().eq("id", connectionId);
    if (error) throw error;
    return response({ success: true });
  }

  // ============ BOLSO: SUMMARY (computed server-side) ============

  if (req.method === "GET" && path === "/bolso/summary") {
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    let query = context.client.from("wallet_entries").select("kind, amount_cents, category_id, entry_date").is("deleted_at", null);
    if (start) query = query.gte("entry_date", start);
    if (end) query = query.lte("entry_date", end);
    const { data: entries, error } = await query;
    if (error) throw error;
    const { data: accounts } = await context.client.from("wallet_accounts").select("opening_balance_cents");
    let income = 0, expense = 0, openingBalance = 0;
    for (const a of accounts ?? []) { openingBalance += Number(a.opening_balance_cents); }
    const byCategory: Record<string, { income: number; expense: number }> = {};
    for (const e of entries ?? []) {
      const cents = Number(e.amount_cents);
      if (!Number.isSafeInteger(cents)) continue;
      const catKey = e.category_id || "uncategorized";
      if (!byCategory[catKey]) byCategory[catKey] = { income: 0, expense: 0 };
      if (e.kind === "income") { income += cents; byCategory[catKey].income += cents; }
      if (e.kind === "expense") { expense += cents; byCategory[catKey].expense += cents; }
    }
    return response({
      income_cents: income,
      expense_cents: expense,
      balance_cents: openingBalance + income - expense,
      opening_balance_cents: openingBalance,
      transaction_count: entries?.length ?? 0,
      by_category: byCategory,
      is_demo: (entries?.length ?? 0) === 0,
    });
  }

  // ============ BOLSO: ONBOARDING STATUS ============

  if (req.method === "GET" && path === "/bolso/onboarding") {
    const { data: profile } = await context.client.from("bolso_profiles").select("onboarding_step, onboarding_completed").maybeSingle();
    return response({ data: profile ?? { onboarding_step: "signup", onboarding_completed: false } });
  }

  // ============ ESCALA: SCHEDULE RULES ============

  if (req.method === "GET" && path === "/scale/rules") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data, error } = await context.client.from("scale_rules").select("id, company_id, unit_id, daily_max_minutes, weekly_max_minutes, min_rest_minutes, min_intrajourney_break_minutes, weekly_rest_minutes, rest_day, min_coverage, source, effective_from, effective_to, responsible_user_id, version_number, is_current, notes, created_at").eq("unit_id", unitId).eq("is_current", true).maybeSingle();
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/scale/rules") {
    const companyId = getString(body.company_id, "company_id", 64);
    const unitId = getString(body.unit_id, "unit_id", 64);
    const parsed=ruleInputSchema.safeParse(body);
    if(!parsed.success)return badRequest("Confira os limites, as folgas e a vigência das regras.");
    const fields=parsed.data;
    const access=await context.client.rpc("has_company_access",{p_company_id:companyId,p_unit_id:unitId,p_manager_only:true});
    if(access.error||access.data!==true)return response({error:"Apenas gestores desta unidade."},403);
    // Existing rules cannot be retired before their successor and history are durably recorded.
    // Lovable must provide a single manager-authorized versioning transaction.
    const current=await context.client.from("scale_rules").select("id").eq("unit_id",unitId).eq("company_id",companyId).eq("is_current",true).maybeSingle();
    if(current.error)return response({error:"Não foi possível consultar a regra atual."},503);
    if(current.data)return response({error:"A edição da regra vigente exige atualização transacional do histórico. Nenhuma regra foi alterada."},409);
    const { data, error } = await context.client.from("scale_rules").insert({
      company_id: companyId, unit_id: unitId, ...fields, effective_to:fields.effective_to??null,
      notes:fields.notes??null, responsible_user_id: context.userId, version_number: 1, is_current: true,
    }).select("id, daily_max_minutes, weekly_max_minutes, min_rest_minutes, min_intrajourney_break_minutes, weekly_rest_minutes, rest_day, min_coverage, source, effective_from, effective_to, version_number, is_current, notes").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ ESCALA: SHIFT CONFLICTS ============

  if (req.method === "GET" && path === "/scale/conflicts") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data: shifts, error:shiftError } = await context.client.from("scale_shifts").select("id, employee_id, starts_at, ends_at, break_minutes, status, scale_employees(display_name)").eq("unit_id", unitId).neq("status","cancelled").order("starts_at");
    const { data: rules, error:ruleError } = await context.client.from("scale_rules").select("daily_max_minutes, weekly_max_minutes, min_rest_minutes, min_intrajourney_break_minutes, weekly_rest_minutes, rest_day").eq("unit_id", unitId).eq("is_current", true).maybeSingle();
    if(shiftError||ruleError||!Array.isArray(shifts)||shifts.length>=1000)return response({error:"Não foi possível verificar todos os turnos e regras."},503);
    const conflicts: Record<string, unknown>[] = [];
    const shiftList = shifts.filter(s=>s.status!=="cancelled");
    const hasRules = !!rules;
    for (let i = 0; i < shiftList.length; i++) {
      const s = shiftList[i] as any;
      const start = new Date(s.starts_at);
      const end = new Date(s.ends_at);
      const durationMin = (end.getTime() - start.getTime()) / 60000;
      const workedMin = durationMin - s.break_minutes;
      // Overlap with same employee
      for (let j = i + 1; j < shiftList.length; j++) {
        const o = shiftList[j] as any;
        if (s.employee_id !== o.employee_id) continue;
        const oStart = new Date(o.starts_at);
        const oEnd = new Date(o.ends_at);
        if (start < oEnd && oStart < end) {
          conflicts.push({ shift_id: s.id, type: "overlap", detail: `Conflito de horário com outro turno de ${(s.scale_employees as any)?.display_name || 'funcionário'}`, severity: "error" });
        }
        // Min rest between shifts
        if (hasRules && rules.min_rest_minutes > 0) {
          const restMin = (oStart.getTime() - end.getTime()) / 60000;
          if (restMin >= 0 && restMin < rules.min_rest_minutes) {
            conflicts.push({ shift_id: o.id, type: "insufficient_rest", detail: `Intervalo entre jornadas (${Math.round(restMin)}min) menor que o mínimo configurado (${rules.min_rest_minutes}min)`, severity: "warning" });
          }
        }
      }
      // Daily max
      if (hasRules && rules.daily_max_minutes > 0 && workedMin > rules.daily_max_minutes) {
        conflicts.push({ shift_id: s.id, type: "daily_max_exceeded", detail: `Jornada diária líquida (${Math.round(workedMin)}min) excede o máximo configurado (${rules.daily_max_minutes}min)`, severity: "warning" });
      }
      // Break check
      if (hasRules && rules.min_intrajourney_break_minutes > 0 && durationMin > 360 && s.break_minutes < rules.min_intrajourney_break_minutes) {
        conflicts.push({ shift_id: s.id, type: "insufficient_break", detail: `Pausa intrajornada (${s.break_minutes}min) menor que o mínimo configurado (${rules.min_intrajourney_break_minutes}min)`, severity: "warning" });
      }
    }
    if (!hasRules) {
      conflicts.push({ shift_id: null, type: "rules_missing", detail: "Regras da jornada incompletas — revisão necessária", severity: "warning" });
    }
    return response({ data: conflicts, has_rules: hasRules });
  }

  // ============ ESCALA: SHIFT CONFIRMATIONS ============

  if (req.method === "GET" && path === "/scale/confirmations") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const {data:unit,error:unitError}=await context.client.from("company_units").select("company_id").eq("id",unitId).maybeSingle();
    if(unitError||!unit)return response({error:"Unidade indisponível."},404);
    const access=await context.client.rpc("has_company_access",{p_company_id:unit.company_id,p_unit_id:unitId,p_manager_only:true});
    if(access.error||access.data!==true)return response({error:"Apenas gestores desta unidade."},403);
    const { data, error } = await context.client.from("scale_shift_confirmations").select("id, shift_id, employee_id, response, message, responded_at").eq("company_id",unit.company_id).eq("unit_id", unitId).order("responded_at", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/scale/confirmations") {
    const shiftId = getString(body.shift_id, "shift_id", 64);
    const employeeId = getString(body.employee_id, "employee_id", 64);
    const companyId = getString(body.company_id, "company_id", 64);
    const unitId = getString(body.unit_id, "unit_id", 64);
    const resp = getString(body.response, "response", 15);
    if (!["available","unavailable","swap","talk_manager"].includes(resp)) return badRequest("Invalid response");
    const msg = body.message === undefined ? null : getString(body.message, "message", 500);
    const confirmationScope={companyId,unitId,employeeId,userId:context.userId};
    if(!await canActForScaleEmployee(context.client,confirmationScope)||!await isScopedPublishedShift(context.client,confirmationScope,shiftId))return response({error:"Confirmação inválida para o colaborador, turno ou unidade."},403);
    const { data, error } = await context.client.from("scale_shift_confirmations").upsert({ shift_id: shiftId, employee_id: employeeId, company_id: companyId, unit_id: unitId, response: resp, message: msg, responded_at: new Date().toISOString() }, { onConflict: "shift_id,employee_id" }).select("id, shift_id, employee_id, response, message, responded_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ ESCALA: SCHEDULE VERSIONS ============

  if (req.method === "GET" && path === "/scale/versions") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data, error } = await context.client.from("scale_schedule_versions").select("id, unit_id, version_label, period_start, period_end, published_by, published_at, cancelled_at, cancel_reason").eq("unit_id", unitId).order("published_at", { ascending: false }).limit(20);
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/scale/versions/publish") {
    return response({error:"Use Planejar escala para revisar e publicar a semana com todas as validações."},409);
  }

  if (req.method === "POST" && path === "/scale/versions/cancel") {
    return response({error:"O cancelamento integral de uma escala publicada exige uma operação transacional. Nenhum turno ou versão foi alterado."},409);
  }

  // ============ ESCALA: EMPLOYEE AVAILABILITY ============

  if (req.method === "GET" && path === "/scale/availability") {
    const employeeId = url.searchParams.get("employee_id");
    if (!employeeId) return badRequest("employee_id is required");
    const { data, error } = await context.client.from("scale_employee_availability").select("id, day_of_week, start_time, end_time, is_available, note").eq("employee_id", employeeId).order("day_of_week");
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  if (req.method === "POST" && path === "/scale/availability") {
    const companyId = getString(body.company_id, "company_id", 64);
    const unitId = getString(body.unit_id, "unit_id", 64);
    const employeeId = getString(body.employee_id, "employee_id", 64);
    const dayOfWeek = Number(body.day_of_week);
    if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) return badRequest("Invalid day_of_week");
    const startTime = getString(body.start_time, "start_time", 5);
    const endTime = getString(body.end_time, "end_time", 5);
    const isAvailable = typeof body.is_available === "boolean" ? body.is_available : true;
    const note = body.note === undefined ? null : getString(body.note, "note", 500);
    const { data: existing } = await context.client.from("scale_employee_availability").select("id").eq("employee_id", employeeId).eq("day_of_week", dayOfWeek).maybeSingle();
    if (existing) {
      const { data, error } = await context.client.from("scale_employee_availability").update({ start_time: startTime, end_time: endTime, is_available: isAvailable, note }).eq("id", existing.id).select("id, day_of_week, start_time, end_time, is_available, note").maybeSingle();
      if (error) throw error;
      return response({ data });
    }
    const { data, error } = await context.client.from("scale_employee_availability").insert({ company_id: companyId, unit_id: unitId, employee_id: employeeId, day_of_week: dayOfWeek, start_time: startTime, end_time: endTime, is_available: isAvailable, note }).select("id, day_of_week, start_time, end_time, is_available, note").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  // ============ ESCALA: EMPLOYEE MY SHIFTS ============

  if (req.method === "GET" && ["/scale/my-shifts", "/scale/my-requests"].includes(path)) {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const data = await readEmployeeScale(context.client, context.userId, companyId, path === "/scale/my-requests" ? "requests" : "shifts");
    return response({ data });
  }

  // ============ ESCALA: RULE VERSIONS HISTORY ============

  if (req.method === "GET" && path === "/scale/rule-versions") {
    const unitId = url.searchParams.get("unit_id");
    if (!unitId) return badRequest("unit_id is required");
    const { data: currentRule, error:ruleError } = await context.client.from("scale_rules").select("id").eq("unit_id", unitId).eq("is_current", true).maybeSingle();
    if(ruleError)return response({error:"Não foi possível consultar o histórico de regras."},503);
    if (!currentRule) return response({ data: [] });
    const { data, error } = await context.client.from("scale_rule_versions").select("id, version_number, daily_max_minutes, weekly_max_minutes, min_rest_minutes, min_intrajourney_break_minutes, weekly_rest_minutes, rest_day, min_coverage, source, effective_from, effective_to, notes, archived_at").eq("rule_id", currentRule.id).order("version_number", { ascending: false });
    if (error) throw error;
    return response({ data: data ?? [] });
  }

  // ============ WHATSAPP PROVIDER CONFIG ============

  if (req.method === "GET" && path === "/whatsapp/config") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data, error } = await context.client.from("whatsapp_provider_configs").select("id, company_id, provider, base_url, instance_name, phone_number_id, waba_id, whatsapp_number, environment, api_key_masked, access_token_masked, verify_token_masked, status, last_tested_at, last_test_result, webhook_validated, enabled, created_at, updated_at").eq("company_id", companyId).maybeSingle();
    if (error) throw error;
    return response({ data });
  }

  if (req.method === "POST" && path === "/whatsapp/config") {
    const companyId = getString(body.company_id, "company_id", 64);
    const provider = getString(body.provider, "provider", 20);
    if (!["evolution", "meta"].includes(provider)) return badRequest("Invalid provider");
    const baseUrl = body.base_url === undefined ? null : getString(body.base_url, "base_url", 500);
    const instanceName = body.instance_name === undefined ? null : getString(body.instance_name, "instance_name", 100);
    const phoneNumberId = body.phone_number_id === undefined ? null : getString(body.phone_number_id, "phone_number_id", 100);
    const wabaId = body.waba_id === undefined ? null : getString(body.waba_id, "waba_id", 100);
    const whatsappNumber = getString(body.whatsapp_number, "whatsapp_number", 30);
    const environment = body.environment === undefined ? "test" : getString(body.environment, "environment", 20);
    if (!["test", "production"].includes(environment)) return badRequest("Invalid environment");

    // Mask secrets — only store last 4 chars for display
    const apiKeyMasked = body.api_key ? `****${String(body.api_key).slice(-4)}` : undefined;
    const accessTokenMasked = body.access_token ? `****${String(body.access_token).slice(-4)}` : undefined;
    const verifyTokenMasked = body.verify_token ? `****${String(body.verify_token).slice(-4)}` : undefined;

    const status = "pending";
    const updates: Record<string, unknown> = {
      provider, base_url: baseUrl, instance_name: instanceName,
      phone_number_id: phoneNumberId, waba_id: wabaId,
      whatsapp_number: whatsappNumber, environment, status,
      updated_at: new Date().toISOString(),
    };
    if (apiKeyMasked !== undefined) updates.api_key_masked = apiKeyMasked;
    if (accessTokenMasked !== undefined) updates.access_token_masked = accessTokenMasked;
    if (verifyTokenMasked !== undefined) updates.verify_token_masked = verifyTokenMasked;

    const { data: existing } = await context.client.from("whatsapp_provider_configs").select("id").eq("company_id", companyId).maybeSingle();
    if (existing) {
      const { data, error } = await context.client.from("whatsapp_provider_configs").update(updates).eq("id", existing.id).select("id, provider, base_url, instance_name, phone_number_id, waba_id, whatsapp_number, environment, status, enabled, last_tested_at").maybeSingle();
      if (error) throw error;
      return response({ data });
    }
    const insertPayload = { ...updates, company_id: companyId, created_by: context.userId };
    const { data, error } = await context.client.from("whatsapp_provider_configs").insert(insertPayload).select("id, provider, base_url, instance_name, phone_number_id, waba_id, whatsapp_number, environment, status, enabled, last_tested_at").maybeSingle();
    if (error) throw error;
    return response({ data }, 201);
  }

  if (req.method === "DELETE" && path === "/whatsapp/config") {
    const companyId = getString(body.company_id, "company_id", 64);
    const { error } = await context.client.from("whatsapp_provider_configs").delete().eq("company_id", companyId);
    if (error) throw error;
    return response({ success: true });
  }

  // ============ WHATSAPP INSTANCE MANAGEMENT (Evolution API) ============

  // Helper: fetch Evolution API credentials from app_secrets or Deno.env
  async function getEvolutionCreds() {
    const serviceUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const serviceClient = serviceUrl && serviceKey ? createClient(serviceUrl, serviceKey) : null;
    const getSecret = async (key: string): Promise<string | undefined> => {
      const envVal = Deno.env.get(key);
      if (envVal) return envVal;
      if (!serviceClient) return undefined;
      const { data } = await serviceClient.from("app_secrets").select("value").eq("key", key).maybeSingle();
      return data?.value ?? undefined;
    };
    const url = await getSecret("EVOLUTION_API_URL");
    const apiKey = await getSecret("EVOLUTION_API_KEY");
    if (!url || !apiKey) return null;
    return { url: url.replace(/\/$/, ""), apiKey };
  }

  const WHATSAPP_INSTANCE_FIELDS = "id, company_id, module_key, instance_name, connection_status, qr_code_base64, phone_number, profile_name, last_connected_at, last_disconnected_at, webhook_configured, created_by, created_at, updated_at";

  // GET /whatsapp/instance?company_id=xxx — fetch instance status + QR
  if (req.method === "GET" && path === "/whatsapp/instance") {
    const companyId = url.searchParams.get("company_id");
    if (!companyId) return badRequest("company_id is required");
    const { data: instance, error } = await context.client.from("whatsapp_instances").select(WHATSAPP_INSTANCE_FIELDS).eq("company_id", companyId).maybeSingle();
    if (error) throw error;
    if (!instance) return response({ data: null });

    // Refresh connection status from Evolution API if we have an instance
    const creds = await getEvolutionCreds();
    if (creds && instance.instance_name) {
      try {
        const resp = await fetch(`${creds.url}/instance/connectionState/${instance.instance_name}`, {
          headers: { "apikey": creds.apiKey },
        });
        if (resp.ok) {
          const stateData = await resp.json();
          const state = stateData?.instance?.state || stateData?.status || "close";
          if (state !== instance.connection_status) {
            await context.client.from("whatsapp_instances").update({
              connection_status: state,
              updated_at: new Date().toISOString(),
            }).eq("id", instance.id);
            instance.connection_status = state;
          }
        }
      } catch { /* status refresh is best-effort */ }
    }

    return response({ data: instance });
  }

  // POST /whatsapp/instance/create — create a new Evolution instance for this org
  if (req.method === "POST" && path === "/whatsapp/instance/create") {
    const companyId = getString(body.company_id, "company_id", 64);
    const instanceName = getString(body.instance_name, "instance_name", 100);

    const roleCheck = await requireManagerRole(context, companyId);
    if (roleCheck) return roleCheck;

    // Check if instance already exists for this org
    const { data: existing } = await context.client.from("whatsapp_instances").select("*").eq("company_id", companyId).maybeSingle();
    if (existing) return response({ error: "Esta organização já possui uma instância do WhatsApp. Desconecte-a primeiro para criar uma nova." }, 409);

    const creds = await getEvolutionCreds();
    if (!creds) return response({ error: "Credenciais da Evolution API não configuradas no servidor." }, 500);

    // Create instance on Evolution API
    let evolutionToken: string | undefined;
    try {
      const createResp = await fetch(`${creds.url}/instance/create`, {
        method: "POST",
        headers: { "apikey": creds.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ instanceName, integration: "WHATSAPP-BAILEYS" }),
      });
      if (!createResp.ok) {
        const errBody = await createResp.json().catch(() => ({}));
        const errMsg = errBody?.response?.message || errBody?.error || `Erro ${createResp.status} ao criar instância`;
        return response({ error: `Evolution API: ${errMsg}. Verifique se a API key tem permissão para criar instâncias.` }, 502);
      }
      const createData = await createResp.json();
      evolutionToken = createData?.instance?.token || createData?.token;
    } catch {
      return response({ error: "Não foi possível conectar à Evolution API para criar a instância. Verifique a URL e a conectividade." }, 502);
    }

    // Insert into database
    const { data, error: insertError } = await context.client.from("whatsapp_instances").insert({
      company_id: companyId,
      instance_name: instanceName,
      evolution_api_token: evolutionToken || null,
      connection_status: "pending",
      created_by: context.userId,
    }).select(WHATSAPP_INSTANCE_FIELDS).maybeSingle();
    if (insertError) throw insertError;

    return response({ data }, 201);
  }

  // POST /whatsapp/instance/connect — get QR code to link WhatsApp
  if (req.method === "POST" && path === "/whatsapp/instance/connect") {
    const companyId = getString(body.company_id, "company_id", 64);

    const roleCheck = await requireManagerRole(context, companyId);
    if (roleCheck) return roleCheck;

    const { data: instance, error: instError } = await context.client.from("whatsapp_instances").select("*").eq("company_id", companyId).maybeSingle();
    if (instError) throw instError;
    if (!instance) return response({ error: "Nenhuma instância encontrada. Crie uma instância primeiro." }, 404);

    const creds = await getEvolutionCreds();
    if (!creds) return response({ error: "Credenciais da Evolution API não configuradas." }, 500);

    const apiKey = instance.evolution_api_token || creds.apiKey;
    try {
      // Request QR code — Evolution v2.x endpoint
      const qrResp = await fetch(`${creds.url}/instance/connect/${instance.instance_name}`, {
        headers: { "apikey": apiKey },
      });
      if (!qrResp.ok) {
        const errBody = await qrResp.json().catch(() => ({}));
        return response({ error: errBody?.response?.message || `Erro ${qrResp.status} ao gerar QR code` }, 502);
      }
      const qrData = await qrResp.json();

      await context.client.from("whatsapp_instances").update({
        connection_status: "connecting",
        qr_code: qrData?.code || null,
        qr_code_base64: qrData?.base64 || null,
        updated_at: new Date().toISOString(),
      }).eq("id", instance.id);

      return response({ data: { code: qrData?.code, base64: qrData?.base64, status: "connecting" } });
    } catch {
      return response({ error: "Não foi possível gerar o QR code. Verifique a conexão com a Evolution API." }, 502);
    }
  }

  // POST /whatsapp/instance/disconnect — logout from WhatsApp
  if (req.method === "POST" && path === "/whatsapp/instance/disconnect") {
    const companyId = getString(body.company_id, "company_id", 64);

    const roleCheck = await requireManagerRole(context, companyId);
    if (roleCheck) return roleCheck;

    const { data: instance, error: instError } = await context.client.from("whatsapp_instances").select("*").eq("company_id", companyId).maybeSingle();
    if (instError) throw instError;
    if (!instance) return response({ error: "Nenhuma instância encontrada." }, 404);

    const creds = await getEvolutionCreds();
    if (!creds) return response({ error: "Credenciais da Evolution API não configuradas." }, 500);

    const apiKey = instance.evolution_api_token || creds.apiKey;
    try {
      await fetch(`${creds.url}/instance/logout/${instance.instance_name}`, {
        method: "DELETE",
        headers: { "apikey": apiKey },
      });
    } catch { /* best effort */ }

    await context.client.from("whatsapp_instances").update({
      connection_status: "close",
      qr_code: null,
      qr_code_base64: null,
      last_disconnected_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", instance.id);

    return response({ success: true });
  }

  // DELETE /whatsapp/instance — remove instance entirely from Evolution + DB
  if (req.method === "DELETE" && path === "/whatsapp/instance") {
    const companyId = getString(body.company_id, "company_id", 64);

    const roleCheck = await requireManagerRole(context, companyId);
    if (roleCheck) return roleCheck;

    const { data: instance, error: instError } = await context.client.from("whatsapp_instances").select("*").eq("company_id", companyId).maybeSingle();
    if (instError) throw instError;
    if (!instance) return response({ error: "Nenhuma instância encontrada." }, 404);

    const creds = await getEvolutionCreds();
    if (creds) {
      const apiKey = instance.evolution_api_token || creds.apiKey;
      try {
        await fetch(`${creds.url}/instance/delete/${instance.instance_name}`, {
          method: "DELETE",
          headers: { "apikey": apiKey },
        });
      } catch { /* best effort */ }
    }

    await context.client.from("whatsapp_instances").delete().eq("id", instance.id);
    return response({ success: true });
  }

  if (req.method === "POST" && path === "/whatsapp/test") {
    const companyId = getString(body.company_id, "company_id", 64);
    const { data: instance, error: instError } = await context.client.from("whatsapp_instances").select("*").eq("company_id", companyId).maybeSingle();
    if (instError) throw instError;
    if (!instance) return response({ error: "Nenhuma instância do WhatsApp encontrada. Crie uma instância primeiro." }, 400);

    const creds = await getEvolutionCreds();
    if (!creds) return response({ error: "Credenciais da Evolution API não configuradas no servidor." }, 500);

    const apiKey = instance.evolution_api_token || creds.apiKey;
    let testOk = false;
    let testMsg = "";

    try {
      const resp = await fetch(`${creds.url}/instance/connectionState/${instance.instance_name}`, {
        headers: { "apikey": apiKey },
      });
      if (resp.ok) {
        const stateData = await resp.json();
        const state = stateData?.instance?.state || stateData?.status || "close";
        testOk = state === "open";
        testMsg = testOk ? "WhatsApp conectado e pronto para envio." : `Instância existe mas o WhatsApp não está conectado (status: ${state}). Escaneie o QR code para conectar.`;

        await context.client.from("whatsapp_instances").update({
          connection_status: state,
          updated_at: new Date().toISOString(),
        }).eq("id", instance.id);
      } else {
        testMsg = `Evolution API retornou status ${resp.status}.`;
      }
    } catch {
      testMsg = "Não foi possível conectar à Evolution API. Verifique a URL e a conectividade.";
    }

    return testOk
      ? response({ message: testMsg, status: "open" })
      : response({ error: testMsg, status: instance.connection_status }, 502);
  }

  return response({ error: "Route not found" }, 404);
}

export const handler = (async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 200, headers: corsHeadersFor(req) });
  try {
    const context = await authenticate(req);
    return await handle(context, req);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Unauthorized") return response({ error: "Authentication required" }, 401);
    if (message.startsWith("Invalid ") || message.endsWith("is required")) return response({ error: message }, 400);
    if (message === "Schedule conflict") return response({ error: "The requested schedule conflicts with another shift" }, 409);
    if (message === "Request unavailable" || message === "Publication unavailable") return response({ error: "The requested operation is not available" }, 403);
    console.error("atentai api request failed", { message });
    return response({ error: "Unable to process request" }, 500);
  }
});
