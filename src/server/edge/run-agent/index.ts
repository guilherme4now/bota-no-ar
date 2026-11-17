// @ts-nocheck
import { Deno } from "../_shim";
import { generateResponse, GatewayError } from "@lovable.dev/ai-gateway";
import { createClient } from "../_shim";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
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

async function buildScaleContext(client: any, userId: string): Promise<string> {
  // Find the user's company memberships
  const { data: memberships, error: mbrError } = await client
    .from("company_members")
    .select("company_id, role, companies(name), company_units(id, name)")
    .eq("user_id", userId);

  if (mbrError || !memberships || memberships.length === 0) {
    return "DADOS DE ESCALA: não foi possível identificar a organização do usuário. Não invente turnos nem funcionários; diga que não há dados de escala disponíveis no momento.\n\n";
  }

  const membership = memberships[0];
  const companyId = membership.company_id;
  const companyName = membership.companies?.name ?? "Organização";
  const units = membership.company_units ?? [];

  // Fetch employees for this company
  const { data: employees, error: empError } = await client
    .from("scale_employees")
    .select("display_name, active, unit_id")
    .eq("company_id", companyId)
    .limit(50);

  const employeeList = (employees ?? []).map((e: any) =>
    `- ${e.display_name}${e.active ? "" : " (inativo)"}`
  ).join("\n") || "- nenhum funcionário cadastrado";

  // Fetch upcoming shifts (next 7 days)
  const now = new Date();
  const weekEnd = new Date(now);
  weekEnd.setDate(now.getDate() + 7);
  const { data: shifts, error: shiftError } = await client
    .from("scale_shifts")
    .select("starts_at, ends_at, status, break_minutes, scale_employees(display_name)")
    .eq("company_id", companyId)
    .gte("starts_at", now.toISOString())
    .lte("starts_at", weekEnd.toISOString())
    .order("starts_at", { ascending: true })
    .limit(30);

  const shiftList = (shifts ?? []).map((s: any) => {
    const start = new Date(s.starts_at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    const end = new Date(s.ends_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const brk = s.break_minutes > 0 ? ` · pausa ${s.break_minutes}min` : "";
    return `- ${s.scale_employees?.display_name ?? "Funcionário"}: ${start}–${end} (${s.status}${brk})`;
  }).join("\n") || "- nenhum turno agendado para os próximos 7 dias";

  // Fetch current journey rules
  const { data: rules } = await client
    .from("scale_rules")
    .select("daily_max_minutes, weekly_max_minutes, min_rest_minutes, min_intrajourney_break_minutes, min_coverage, effective_from")
    .eq("company_id", companyId)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();

  const rulesText = rules
    ? `Regras de jornada ativas: jornada diária máx ${formatMinutes(rules.daily_max_minutes)}, jornada semanal máx ${formatMinutes(rules.weekly_max_minutes)}, intervalo mínimo entre jornadas ${formatMinutes(rules.min_rest_minutes)}, pausa intrajornada mínima ${formatMinutes(rules.min_intrajourney_break_minutes)}, cobertura mínima ${rules.min_coverage} pessoa(s).`
    : "Regras de jornada: não configuradas para esta organização.";

  const unitsText = units.map((u: any) => u.name).join(", ") || "sem unidades";

  return `DADOS REAIS DA ESCALA DO USUÁRIO (use estes dados, não invente):\n` +
    `Organização: ${companyName} · Unidades: ${unitsText}\n` +
    `Funcionários:\n${employeeList}\n` +
    `Turnos dos próximos 7 dias:\n${shiftList}\n` +
    `${rulesText}\n\n`;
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

async function releaseReservation(userId: string, tokens: number, agentSlug: string) {
  const { error } = await serviceClient().rpc("refund_agent_tokens", { p_user: userId, p_tokens: tokens, p_agent_slug: agentSlug });
  if (error) console.error("Failed to refund token reservation", { message: error.message });
}

async function releaseClaim(requestId: string) {
  if (!requestId) return;
  const { error } = await serviceClient().from("agent_request_claims").delete().eq("request_id", requestId);
  if (error) console.error("Failed to release request claim", { message: error.message });
}

export const handler = (async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  let reservation: { userId: string; tokens: number; agentSlug: string } | null = null;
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
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const conversationHistory = Array.isArray(body.history) ? body.history : [];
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

    // 2. Check user's subscription and quota
    const { data: subscription } = await client
      .from("user_subscriptions")
      .select("plan_id, status, billing_period_start, billing_period_end, subscription_plans(monthly_message_quota, monthly_token_quota)")
      .eq("user_id", userId)
      .eq("status", "active")
      .maybeSingle();

    const planData = (subscription as any)?.subscription_plans;
    const messageQuota = planData?.monthly_message_quota ?? 50;
    const tokenQuota = planData?.monthly_token_quota ?? 10000;
    const periodStart = (subscription as any)?.billing_period_start ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const periodEnd = (subscription as any)?.billing_period_end ?? new Date().toISOString().slice(0, 10);

    // 3. Count current period usage
    const { count: messageCount } = await client
      .from("agent_usage")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", periodStart);

    if ((messageCount ?? 0) >= messageQuota) {
      return json({ error: "Quota de mensagens excedida para este periodo" }, 429);
    }

    const { data: tokenUsage } = await client
      .from("agent_usage")
      .select("tokens_used")
      .eq("user_id", userId)
      .gte("created_at", periodStart);

    const totalTokensUsed = (tokenUsage ?? []).reduce((sum: number, row: any) => sum + (row.tokens_used || 0), 0);
    if (totalTokensUsed >= tokenQuota) {
      return json({ error: "Quota de tokens excedida para este periodo" }, 429);
    }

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

    // 4. Call OpenAI with the agent's instructions
    if (!process.env.LOVABLE_API_KEY) {
      return json({ error: "Modelo de IA nao configurado. Contate o administrador." }, 503);
    }

    const moduleInstructions = moduleContext === "bolso"
      ? "MÓDULO ATENTAI NO BOLSO: responda somente dentro de finanças pessoais, gastos, categorias, orçamento, metas, alertas e organização financeira. Não invente lançamentos nem diga que alterou dados. Quando a pergunta for sobre escalas, turnos ou equipe, explique que deve ser feita no módulo Atentai Escala 6×1."
      : "MÓDULO ATENTAI ESCALA 6×1: responda somente dentro de turnos, equipes, jornadas, regras, conflitos, solicitações, unidades e comunicação de escala. Não invente turnos, regras legais ou alterações realizadas. Quando a pergunta for sobre gastos ou finanças pessoais, explique que deve ser feita no módulo Atentai no Bolso.";
    const financeContext = moduleContext === "bolso" ? await buildMonthlyFinanceContext(client) : "";
    const scaleContext = moduleContext === "escala" ? await buildScaleContext(client, userId) : "";
    const systemPrompt = `${moduleInstructions}\n\n${financeContext}${scaleContext}${agent.instructions}\n\nLicense: ${agent.license_notice}`;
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

    const maxTokens = Math.min(1000, tokenBalance.balance_tokens);
    const { error: reserveError } = await serviceClient().rpc("reserve_agent_tokens", { p_user: userId, p_tokens: maxTokens, p_agent_slug: agentSlug });
    if (reserveError) {
      await releaseClaim(claimedRequestId);
      if (reserveError.code === "P0001") return json({ error: "Saldo de tokens insuficiente. Solicite uma recarga ao administrador." }, 402);
      return json({ error: "Nao foi possivel reservar o saldo agora. Tente novamente." }, 503);
    }
    reservation = { userId, tokens: maxTokens, agentSlug };

    // Lovable AI Gateway (Responses surface). System prompt goes in `instructions`.
    let aiData: any;
    try {
      aiData = await generateResponse({
        model: "openai/gpt-6-astra",
        instructions: systemPrompt,
        input: messages.slice(1).map((m) => ({ role: m.role, content: m.content })),
        max_output_tokens: maxTokens,
      } as any);
    } catch (err) {
      console.error("AI gateway error", err instanceof GatewayError ? { code: err.code, status: err.httpStatus } : String(err));
      await releaseReservation(userId, maxTokens, agentSlug);
      reservation = null;
      await releaseClaim(claimedRequestId);
      return json({ error: "Erro ao comunicar com o modelo de IA" }, 502);
    }

    const reply = (aiData?.output ?? [])
      .filter((o: any) => o.type === "message")
      .flatMap((o: any) => o.content ?? [])
      .filter((c: any) => c.type === "output_text")
      .map((c: any) => c.text)
      .join("") || aiData?.output_text || "";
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

    if (reservation) {
      const delta = reservation.tokens - totalTokens;
      if (delta > 0) {
        await releaseReservation(userId, delta, agentSlug);
      } else if (delta < 0) {
        const { error: chargeError } = await serviceClient().rpc("reserve_agent_tokens", { p_user: userId, p_tokens: -delta, p_agent_slug: agentSlug });
        if (chargeError) console.error("Failed to charge extra tokens", { message: chargeError.message });
      }
      reservation = null;
    }

    return json({
      reply,
      agent: agent.display_name,
      agent_slug: agentSlug,
      tokens_used: totalTokens,
      remaining_messages: Math.max(0, messageQuota - (messageCount ?? 0) - 1),
      remaining_tokens: Math.max(0, tokenBalance.balance_tokens - totalTokens),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    console.error("run-agent error", { message });
    if (reservation) await releaseReservation(reservation.userId, reservation.tokens, reservation.agentSlug);
    await releaseClaim(claimedRequestId);
    return json({ error: "Unable to process request" }, 500);
  }
});
