// @ts-nocheck
import { Deno } from "../_shim";
import { BOLSO_PROMPT, ESCALA_PROMPT } from "../shared/agent-prompts";
import { generateResponse, GatewayError } from "@lovable.dev/ai-gateway";
import { createClient } from "../_shim";
import { normalizeAgentText } from '../../../lib/agent-text';
import { relationRows } from '../../../lib/agent-context';
import { TokenBalanceError, withPrepaidTokens } from '../shared/prepaid-tokens';
import { processScaleAgentActions } from '../shared/scale-agent-actions';
import { processBolsoAgentActions } from '../shared/bolso-agent-actions';
import { LEGAL_BASE_UPDATED_AT } from '../../../lib/scale/scale-transition-rules';
import { routeSmartAiInference } from '../shared/smart-ai-router';
import { isFiscalReformQuestion, loadFiscalReformSnapshot, fiscalReformInstructions, fiscalReformReply } from '../shared/fiscal-reform-context';
import { buildSmartSwapAdviceForAgent } from '../shared/scale-notifications';
import { buildStrategicContextBrief } from '../../../lib/scale-strategy';
import { setupAnswersSchema } from '../../../lib/scale-setup';
import { corsHeadersFor } from '../_cors';

const corsHeaders = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
  Vary: "Origin",
};

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatMinutes(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}h${m}min` : `${h}h`;
}

async function buildScaleContext(client: any, userId: string, requestedUnitId?: string | null): Promise<{ text: string; companyId: string | null; unitId: string | null; isManager: boolean }> {
  // Find the user's company memberships
  const { data: memberships, error: mbrError } = await client
    .from("company_members")
    .select("company_id, role, companies(name), company_units(id, name)")
    .eq("user_id", userId);

  if (mbrError || !memberships || memberships.length === 0) {
    return {
      text: "DADOS DE ESCALA: não foi possível identificar a organização do usuário. Não invente turnos nem funcionários; diga que não há dados de escala disponíveis no momento.\n\n",
      companyId: null,
      unitId: null,
      isManager: false,
    };
  }

  const membership = requestedUnitId
    ? memberships.find((m: any) => relationRows(m.company_units).some((u: any) => u.id === requestedUnitId))
    : memberships.length === 1 ? memberships[0] : null;
  if (!membership) return {
    text: "DADOS DE ESCALA: selecione uma unidade autorizada antes de consultar ou gravar. Não invente setores, turnos ou colaboradores.\n\n",
    companyId: null, unitId: null, isManager: false,
  };
  const companyId = membership.company_id;
  const isManager = ["owner", "admin", "manager"].includes(membership.role);
  const companyName = membership.companies?.name ?? "Organização";
  const units = relationRows(membership.company_units);
  const matchedUnit = requestedUnitId ? units.find((u: any) => u.id === requestedUnitId) : null;
  const activeUnitId: string | null = matchedUnit?.id ?? (!requestedUnitId && units.length === 1 ? units[0]?.id : null) ?? null;
  if (!activeUnitId) return {
    text: "DADOS DE ESCALA: selecione a unidade correta antes de consultar ou gravar. Não invente setores, turnos ou colaboradores.\n\n",
    companyId: null, unitId: null, isManager: false,
  };

  // Fetch employees for this company/unit
  let empQuery = client
    .from("scale_employees")
    .select("id, display_name, active, unit_id")
    .eq("company_id", companyId)
    .limit(50);
  if (activeUnitId) empQuery = empQuery.eq("unit_id", activeUnitId);
  const { data: employees } = await empQuery;

  const employeeList = (employees ?? []).map((e: any) =>
    `- ${e.display_name}${e.active ? "" : " (inativo)"}`
  ).join("\n") || "- nenhum funcionário cadastrado";

  // Fetch upcoming shifts (next 7 days)
  const now = new Date();
  const weekEnd = new Date(now);
  weekEnd.setDate(now.getDate() + 7);
  let shiftQuery = client
    .from("scale_shifts")
    .select("starts_at, ends_at, status, break_minutes, scale_employees(display_name)")
    .eq("company_id", companyId)
    .gte("starts_at", now.toISOString())
    .lte("starts_at", weekEnd.toISOString())
    .order("starts_at", { ascending: true })
    .limit(30);
  if (activeUnitId) shiftQuery = shiftQuery.eq("unit_id", activeUnitId);
  const { data: shifts } = await shiftQuery;

  const shiftList = (shifts ?? []).map((s: any) => {
    const start = new Date(s.starts_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const end = new Date(s.ends_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const brk = s.break_minutes > 0 ? ` · pausa ${s.break_minutes}min` : "";
    return `- ${s.scale_employees?.display_name ?? "Funcionário"}: ${start}–${end} (${s.status}${brk})`;
  }).join("\n") || "- nenhum turno agendado para os próximos 7 dias";

  // Fetch current journey rules, setup config, and vacations
  let rulesQuery = client
    .from("scale_rules")
    .select("daily_max_minutes, weekly_max_minutes, min_rest_minutes, min_intrajourney_break_minutes, min_coverage, effective_from")
    .eq("company_id", companyId)
    .order("effective_from", { ascending: false })
    .limit(1);
  if (activeUnitId) rulesQuery = rulesQuery.eq("unit_id", activeUnitId);

  let setupQuery = client
    .from("scale_setup_configs")
    .select("status, answers")
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .limit(1);
  if (activeUnitId) setupQuery = setupQuery.eq("unit_id", activeUnitId);

  let vacQuery = client
    .from("scale_vacations")
    .select("start_date, end_date, status, scale_employees(display_name)")
    .eq("company_id", companyId)
    .in("status", ["approved", "pending"])
    .order("start_date", { ascending: true })
    .limit(20);
  if (activeUnitId) vacQuery = vacQuery.eq("unit_id", activeUnitId);

  const [{ data: rules }, { data: setupConfig }, { data: vacations }] = await Promise.all([
    rulesQuery.maybeSingle(),
    setupQuery.maybeSingle(),
    vacQuery,
  ]);

  const rulesText = rules
    ? `Regras de jornada ativas: jornada diária máx ${formatMinutes(rules.daily_max_minutes)}, jornada semanal máx ${formatMinutes(rules.weekly_max_minutes)}, intervalo mínimo entre jornadas ${formatMinutes(rules.min_rest_minutes)}, pausa intrajornada mínima ${formatMinutes(rules.min_intrajourney_break_minutes)}, cobertura mínima ${rules.min_coverage} pessoa(s).`
    : "Regras de jornada: não configuradas para esta organização.";

  const answers = setupConfig?.answers ?? {};
  const setupShifts = Array.isArray(answers.shifts)
    ? answers.shifts.map((s: any) => `${s.name} (${s.sector}: ${s.start}-${s.end}, pausa ${s.pause}min)`).join("; ")
    : "";
  const sectorSchedules = answers.sector_schedules && typeof answers.sector_schedules === "object"
    ? Object.entries(answers.sector_schedules as Record<string, any[]>)
        .map(([sec, rows]) => {
          const is24h = Array.isArray(rows) && rows.some((r: any) => r?.is_24h || (r?.open === "00:00" && r?.close === "23:59"));
          return `${sec}: ${is24h ? "24h" : "horário específico"}`;
        })
        .join("; ")
    : "";
  const employeeRegimesSummary = answers.employees_config && typeof answers.employees_config === "object"
    ? Object.entries(answers.employees_config as Record<string, any>)
        .map(([empId, cfg]) => {
          const empName = (employees ?? []).find((e: any) => e.id === empId)?.display_name ?? empId;
          return `${empName} (${cfg?.sector ?? "Geral"}, ${cfg?.regime ?? "5x2_8h24"}, ${cfg?.weekly_hours ?? 42}h/sem)`;
        })
        .join("; ")
    : "";
  const setupText = setupConfig
    ? `Configuração (${setupConfig.status}): segmento=${answers.segment ?? "não definido"}, abertura=${answers.opening_time ?? "-"}, fechamento=${answers.closing_time ?? "-"}, pico=${answers.peak_hours_start ?? "-"}-${answers.peak_hours_end ?? "-"}, setores=${Array.isArray(answers.sectors) ? answers.sectors.join(", ") : "-"}, operação por setor=${sectorSchedules || "conforme horários configurados"}, turnos=${setupShifts || "nenhum"}${employeeRegimesSummary ? `, jornadas cadastradas=${employeeRegimesSummary}` : ""}.`
    : "Configuração guiada: ainda não iniciada.";

  let strategicBrief = "";
  if (isManager && setupConfig?.answers) {
    try {
      const parsed = setupAnswersSchema.safeParse(setupConfig.answers);
      if (parsed.success) {
        strategicBrief = buildStrategicContextBrief(
          parsed.data,
          (employees ?? []).map((e: any) => ({
            id: e.id,
            display_name: e.display_name,
            active: Boolean(e.active),
          })),
        );
      }
    } catch {
      strategicBrief = "";
    }
  }

  const vacationList = (vacations ?? []).map((v: any) =>
    `- ${v.scale_employees?.display_name ?? "Colaborador"}: ${v.start_date} até ${v.end_date} (${v.status})`
  ).join("\n") || "- nenhuma férias registrada";

  const unitsText = units.map((u: any) => u.name).join(", ") || "sem unidades";
  const activeUnitLabel = matchedUnit?.name ?? units[0]?.name ?? "";

  return {
    companyId,
    unitId: activeUnitId,
    isManager,
    text: `DADOS REAIS DA ESCALA DO USUÁRIO (PAPEL: ${isManager ? "GESTOR" : "FUNCIONÁRIO"}):\n` +
      `Organização: ${companyName} · Unidades: ${unitsText}${activeUnitLabel ? ` · Unidade ativa: ${activeUnitLabel}` : ""}\n` +
      `${setupText}\n` +
      (strategicBrief ? `${strategicBrief}\n` : "") +
      `Funcionários:\n${employeeList}\n` +
      `Férias:\n${vacationList}\n` +
      `Turnos dos próximos 7 dias:\n${shiftList}\n` +
      `${rulesText}\n` +
      `DIRETRIZES OPERACIONAIS OBRIGATÓRIAS: prioridade absoluta é aproveitar ao máximo a equipe cadastrada, reorganizar horários/turnos/folgas de forma inteligente e minimizar novas contratações respeitando a CLT; explique sempre por que a distribuição recomendada é a mais adequada; se o gestor optar por não contratar, encontre a melhor configuração possível exclusivamente com os colaboradores cadastrados; organize propostas de escala por colaborador (entrada, saída, intervalo, dias trabalhados e folgas) com diagnóstico claro de capacidade; nunca presuma 24h em setores que não estão configurados como 24h; nunca altere automaticamente escalas já aprovadas ou histórico.\n\n`,
  };
}

async function buildMonthlyFinanceContext(client: any): Promise<string> {
  const now = new Date();
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const { data, error } = await client
    .from("wallet_entries")
    .select("kind, amount_cents, wallet_categories(name)")
    .is("deleted_at", null)
    .gte("entry_date", monthStart);

  if (error || !Array.isArray(data)) {
    return "DADOS DO MÊS: não foi possível consultar os lançamentos agora. Não informe valores; diga que a consulta falhou.\n\n";
  }

  let income = 0;
  let expense = 0;
  const expenseByCategory = new Map<string, number>();
  for (const row of data as any[]) {
    if (row.kind === "income") {
      income += row.amount_cents;
      continue;
    }
    expense += row.amount_cents;
    const name = row.wallet_categories?.name ?? "Sem categoria";
    expenseByCategory.set(name, (expenseByCategory.get(name) ?? 0) + row.amount_cents);
  }

  const topCategories = [...expenseByCategory.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, cents]) => `- ${name}: ${formatBRL(cents)}`)
    .join("\n") || "- nenhum gasto registrado neste mês";

  return `DADOS REAIS DO USUÁRIO NO MÊS ATUAL (use estes números, não estime):\n` +
    `- Entradas: ${formatBRL(income)}\n` +
    `- Saídas: ${formatBRL(expense)}\n` +
    `- Saldo do mês: ${formatBRL(income - expense)}\n` +
    `Maiores categorias de gasto:\n${topCategories}\n\n`;
}

function serviceClient() {
  return createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
}

async function releaseClaim(requestId: string) {
  if (!requestId) return;
  const { error } = await serviceClient().from("agent_request_claims").delete().eq("request_id", requestId);
  if (error) console.error("Failed to release request claim", { message: error.message });
}

export const handler = (async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeadersFor(req, "GET, POST, OPTIONS") });
  }

  let claimedRequestId = "";

  try {
    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Authentication required" }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return json({ error: "Service unavailable" }, 500);

    const client = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });

    const { data: authData, error: authError } = await client.auth.getUser();
    if (authError || !authData.user) return json({ error: "Authentication required" }, 401);
    const userId = authData.user.id;

    const body = await req.json();
    const agentSlug = typeof body.agent_slug === "string" ? body.agent_slug.trim() : "";
    const moduleContext = body.module_context === "bolso" || body.module_context === "escala" ? body.module_context : "";
    const requestedUnitId = typeof body.unit_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.unit_id.trim())
      ? body.unit_id.trim()
      : null;
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const conversationHistory: Array<{ role: "user" | "assistant"; content: string }> = Array.isArray(body.history)
      ? body.history.slice(-10).filter((h: any) => h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string")
        .map((h: any) => ({ role: h.role, content: h.content.slice(0, 4000) }))
      : [];
    const requestId = typeof body.request_id === "string" ? body.request_id.trim() : "";
    if (requestId.length > 200) return json({ error: "Invalid request id" }, 400);

    if (!agentSlug || agentSlug.length > 120) return json({ error: "Invalid agent" }, 400);
    if (!moduleContext) return json({ error: "Invalid module context" }, 400);
    if (!message || message.length > 4000) return json({ error: "Invalid message" }, 400);

    // 1. Load ONLY the selected agent's instructions from the registry
    const { data: agent, error: agentError } = await client
      .from("agent_registry")
      .select("slug, display_name, category, instructions, license_notice")
      .eq("slug", agentSlug)
      .eq("is_enabled", true)
      .maybeSingle();

    if (agentError || !agent) return json({ error: "Agent not found or not enabled" }, 404);
    const allowedCategories = moduleContext === "bolso" ? ["accounting"] : ["support", "whatsapp"];
    if (!allowedCategories.includes(agent.category)) return json({ error: "Agent unavailable for this module" }, 400);

    // Prepaid balance is authoritative; an old monthly quota must not block a recharge.
    const { data: tokenBalance, error: balanceError } = await client
      .from("user_token_balances")
      .select("balance_tokens, is_suspended, suspended_reason")
      .eq("user_id", userId)
      .maybeSingle();
    if (balanceError) return json({ error: "Nao foi possivel verificar o saldo agora. Tente novamente." }, 503);
    if (tokenBalance?.is_suspended) {
      return json({ error: `Conta suspensa${tokenBalance.suspended_reason ? `: ${tokenBalance.suspended_reason}` : ""}` }, 403);
    }
    if (!tokenBalance || tokenBalance.balance_tokens <= 0) {
      return json({ error: "Saldo de tokens insuficiente. Solicite uma recarga ao administrador." }, 402);
    }

    // 4. Resolve active AI provider from Admin Hub (OpenAI, Gemini, Claude, Groq, OpenRouter) or fallback to Lovable Gateway
    const { data: activeProvider } = await serviceClient()
      .from("platform_ai_providers")
      .select("provider_key, api_key, default_model, base_url, markup_multiplier")
      .eq("is_enabled", true)
      .eq("is_default", true)
      .maybeSingle()
      .then((r: any) => r, () => ({ data: null }));

    const hasAdminProvider = Boolean(activeProvider?.api_key && activeProvider?.base_url);
    if (!hasAdminProvider && !process.env.LOVABLE_API_KEY) {
      return json({ error: "Modelo de IA nao configurado. Conecte uma IA no painel Admin." }, 503);
    }

    const nowBr = new Date().toLocaleString("sv-SE", { timeZone: "America/Sao_Paulo" });
    const { data: userProfile } = await client
      .from("bolso_profiles")
      .select("display_name")
      .eq("user_id", userId)
      .maybeSingle()
      .then((r: any) => r, () => ({ data: null }));
    const rawName = String(
      userProfile?.display_name ||
      authData.user.user_metadata?.full_name ||
      authData.user.user_metadata?.name ||
      ""
    ).trim();
    const firstName = rawName ? rawName.split(/\s+/)[0] : "";
    const userNameLine = firstName ? `NOME DO USUÁRIO: ${firstName} (chame-o pelo primeiro nome de forma natural).\n` : "";

    const rawModuleInstructions = moduleContext === "bolso" ? BOLSO_PROMPT : ESCALA_PROMPT;
    const moduleInstructions = rawModuleInstructions
      .replace(/\{DATA_DE_REFERENCIA\}/g, nowBr.slice(0, 10))
      .replace(/\{DATA_DA_BASE_LEGAL\}/g, LEGAL_BASE_UPDATED_AT);
    const fiscalSnapshot = isFiscalReformQuestion(message, conversationHistory) ? await loadFiscalReformSnapshot() : null;
    const financeContext = !fiscalSnapshot && moduleContext === "bolso" ? await buildMonthlyFinanceContext(client) : "";
    const scaleInfo = !fiscalSnapshot && moduleContext === "escala" ? await buildScaleContext(client, userId, requestedUnitId) : { text: "", companyId: null, unitId: null, isManager: false };
    const swapAdvice =
      moduleContext === "escala" && scaleInfo.isManager && scaleInfo.companyId
        ? await buildSmartSwapAdviceForAgent(serviceClient(), scaleInfo.companyId, scaleInfo.unitId, null, message)
        : "";
    const systemPrompt = `${userNameLine}Especialidade auxiliar: ${agent.display_name}.\nDATA E HORA ATUAL (Brasília): ${nowBr}\n${moduleInstructions}\n\n${financeContext}${scaleInfo.text}${swapAdvice}\nLicense: ${agent.license_notice}` + (fiscalSnapshot ? fiscalReformInstructions(fiscalSnapshot) : "");
    const messages = [
      { role: "system", content: systemPrompt },
      ...conversationHistory.slice(-10).map((h: any) => ({
        role: h.role === "user" ? "user" : "assistant",
        content: String(h.content).slice(0, 4000),
      })),
      { role: "user", content: message },
    ];

    if (requestId) {
      const { error: claimError } = await serviceClient().from("agent_request_claims").insert({ request_id: requestId, channel: "app", user_id: userId });
      if (claimError?.code === "23505") return json({ error: "Este pedido já foi processado." }, 409);
      if (claimError) return json({ error: "Nao foi possivel iniciar o pedido. Tente novamente." }, 503);
      claimedRequestId = requestId;
    }

    // Reserve both input and output before inference, across simultaneous requests.
    let aiData: any;
    try {
      const input = messages.slice(1).map((m) => ({ role: m.role, content: m.content }));
      const metered = await withPrepaidTokens({
        client: serviceClient(), userId, agentSlug,
        inputText: systemPrompt + JSON.stringify(input), maxOutputTokens: 1000,
        generate: async (outputBudget) => {
          const routed = await routeSmartAiInference({
            adminClient: serviceClient(),
            systemPrompt,
            messages: input,
            outputBudget,
          });
          return {
            data: {
              output_text: routed.reply,
              usage: { input_tokens: routed.inputTokens, output_tokens: routed.outputTokens },
            },
            inputTokens: routed.inputTokens,
            outputTokens: routed.outputTokens,
          };
        },
      });
      aiData = metered.data;
    } catch (err) {
      if (err instanceof TokenBalanceError) {
        await releaseClaim(claimedRequestId);
        return json({ error: err.message }, err.status);
      }
      console.error("AI gateway error", err instanceof GatewayError ? { code: err.code, status: err.httpStatus } : String(err));
      if (err instanceof GatewayError && err.outcome === 'not_started') await releaseClaim(claimedRequestId);
      return json({ error: "Não foi possível concluir a resposta. Se ela já começou, o saldo fica reservado para conferência. Não reenvie automaticamente." }, 502);
    }

    const rawReply = (aiData?.output ?? [])
      .filter((o: any) => o.type === "message")
      .flatMap((o: any) => o.content ?? [])
      .filter((c: any) => c.type === "output_text")
      .map((c: any) => c.text)
      .join("") || aiData?.output_text || "";
    const reply = fiscalSnapshot ? fiscalReformReply(rawReply, fiscalSnapshot) : moduleContext === "escala"
      ? await processScaleAgentActions(client, scaleInfo.companyId, scaleInfo.isManager, rawReply, scaleInfo.unitId)
      : await processBolsoAgentActions(serviceClient(), userId, rawReply);
    const promptTokens = aiData?.usage?.input_tokens ?? 0;
    const completionTokens = aiData?.usage?.output_tokens ?? 0;
    const totalTokens = promptTokens + completionTokens;

    // 5. Log usage (per user, per agent)
    const { error: logError } = await client.from("agent_usage").insert({
      user_id: userId,
      agent_slug: agentSlug,
      tokens_used: totalTokens,
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
    });

    if (logError) console.error("Failed to log agent usage", { message: logError.message });

    const { data: currentBalance } = await client.from('user_token_balances')
      .select('balance_tokens').eq('user_id', userId).maybeSingle();
    return json({
      reply: normalizeAgentText(reply),
      agent: agent.display_name,
      agent_slug: agentSlug,
      tokens_used: totalTokens,
      remaining_tokens: Math.max(0, Number(currentBalance?.balance_tokens ?? 0)),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    console.error("run-agent error", { message });
    return json({ error: "Unable to process request" }, 500);
  }
});

