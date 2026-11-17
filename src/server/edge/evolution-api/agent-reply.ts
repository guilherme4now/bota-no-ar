// @ts-nocheck
import { Deno } from "../_shim";
import { AdminClient, encodeName, evolutionFetch, getEvolutionConfig, InstanceRow, log } from "./common";

const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const RECENT_WINDOW_SECONDS = 300;
const UNAVAILABLE_MESSAGE = "O assistente não está disponível no momento. Tente novamente mais tarde.";
const FAILURE_MESSAGE = "Não consegui responder agora. Tente novamente em alguns instantes.";
const STOP_KEYWORDS = ["PARAR", "STOP", "PAUSAR", "PAUSE", "SAIR", "UNSUBSCRIBE"];
const STOP_MESSAGE = "Pronto, suas notificações do Atentai no Bolso foram pausadas. Para reativar, ative-as novamente no app.";

const BOLSO_INSTRUCTIONS =
  "MÓDULO ATENTAI NO BOLSO: responda somente dentro de finanças pessoais, gastos, categorias, orçamento, metas, alertas e organização financeira. Não invente lançamentos nem diga que alterou dados. Responda de forma curta e direta, ideal para WhatsApp.";

const ESCALA_INSTRUCTIONS =
  "MÓDULO ATENTAI ESCALA: responda somente dentro de escala de trabalho, turnos, jornadas 6x1 e 5x2, folgas, cobertura de equipe e organização de pessoal. Não invente escalas nem diga que alterou dados. Responda de forma curta e direta, ideal para WhatsApp.";

const AGENT_CATEGORIES: Record<string, string[]> = {
  wallet: ["accounting"],
  scale: ["support", "whatsapp"],
};

const MODULE_INSTRUCTIONS: Record<string, string> = {
  wallet: BOLSO_INSTRUCTIONS,
  scale: ESCALA_INSTRUCTIONS,
};

type ModelAnswer = { reply: string; promptTokens: number; completionTokens: number };

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

function withCountryCode(digits: string): string {
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : digits;
}

function formatBRL(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function isRecentMessage(messageTimestamp: unknown): boolean {
  if (typeof messageTimestamp !== "number") return false;
  return Date.now() / 1000 - messageTimestamp <= RECENT_WINDOW_SECONDS;
}

export async function findUserIdByPhone(admin: AdminClient, phone: string): Promise<string | null> {
  const { data, error } = await admin
    .from("bolso_profiles")
    .select("user_id, phone")
    .like("phone", `%${phone.slice(-8)}%`);
  if (error) throw error;
  const match = (data ?? []).find((row: { phone: string | null }) => withCountryCode(digitsOnly(row.phone ?? "")) === phone);
  return match?.user_id ?? null;
}

async function buildFinanceContext(admin: AdminClient, userId: string): Promise<string> {
  const now = new Date();
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const { data, error } = await admin
    .from("wallet_entries")
    .select("kind, amount_cents, wallet_categories(name)")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .gte("entry_date", monthStart);
  if (error) throw error;

  let income = 0;
  let expense = 0;
  const expenseByCategory = new Map<string, number>();
  for (const row of (data ?? []) as any[]) {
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

async function buildScaleContext(admin: AdminClient, userId: string, companyId: string): Promise<string> {
  const { data: members, error: membersError } = await admin
    .from("company_members")
    .select("user_id, role")
    .eq("company_id", companyId);
  if (membersError) throw membersError;

  const memberCount = members?.length ?? 0;
  const roles = (members ?? []).reduce<Record<string, number>>((acc, m: any) => {
    acc[m.role] = (acc[m.role] ?? 0) + 1;
    return acc;
  }, {});
  const roleSummary = Object.entries(roles).map(([role, count]) => `- ${role}: ${count}`).join("\n") || "- nenhum membro";

  const { data: rules, error: rulesError } = await admin
    .from("scale_rules")
    .select("daily_max_minutes, weekly_max_minutes, rest_day, min_coverage, source, version_number")
    .eq("company_id", companyId)
    .eq("is_current", true)
    .limit(1)
    .maybeSingle();
  if (rulesError) throw rulesError;

  const ruleSummary = rules
    ? `- Jornada diária máxima: ${rules.daily_max_minutes}min\n` +
      `- Jornada semanal máxima: ${rules.weekly_max_minutes}min\n` +
      `- Dia de repouso: ${rules.rest_day}\n` +
      `- Cobertura mínima: ${rules.min_coverage}\n` +
      `- Fonte: ${rules.source} (versão ${rules.version_number})`
    : "- nenhuma regra de escala ativa";

  return `CONTEXTO DA ESCALA ATUAL:\n` +
    `- Total de membros: ${memberCount}\n` +
    `Membros por papel:\n${roleSummary}\n` +
    `Regras de escala ativas:\n${ruleSummary}\n\n`;
}

async function askModel(systemPrompt: string, userText: string): Promise<ModelAnswer> {
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured");

  const res = await fetch(OPENAI_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userText.slice(0, 4000) },
      ],
      max_tokens: 800,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(25000),
  });
  if (!res.ok) throw new Error(`OpenAI responded with status ${res.status}`);

  const data = await res.json();
  const reply = data.choices?.[0]?.message?.content;
  if (typeof reply !== "string" || reply.trim().length === 0) throw new Error("Empty model reply");
  return {
    reply: reply.trim(),
    promptTokens: data.usage?.prompt_tokens ?? 0,
    completionTokens: data.usage?.completion_tokens ?? 0,
  };
}

export async function replyToInboundMessage(admin: AdminClient, instance: InstanceRow, phone: string, text: string): Promise<void> {
  const config = await getEvolutionConfig();
  const send = (message: string) =>
    evolutionFetch(config, "POST", `/message/sendText/${encodeName(instance.instance_name)}`, { number: phone, text: message });

  const moduleKey = instance.module_key === "scale" ? "scale" : "wallet";
  const categories = AGENT_CATEGORIES[moduleKey] ?? AGENT_CATEGORIES.wallet;
  const moduleInstructions = MODULE_INSTRUCTIONS[moduleKey] ?? MODULE_INSTRUCTIONS.wallet;

  const userId = await findUserIdByPhone(admin, phone);
  if (!userId) {
    log("agent.sender_not_linked", { instanceName: instance.instance_name, moduleKey });
    return;
  }

  if (moduleKey === "wallet" && STOP_KEYWORDS.includes(text.trim().toUpperCase())) {
    const { error: pauseError } = await admin
      .from("bolso_notification_prefs")
      .update({ paused: true, updated_at: new Date().toISOString() })
      .eq("user_id", userId);
    if (pauseError) throw pauseError;
    const { error: auditError } = await admin
      .from("bolso_audit_events")
      .insert({ user_id: userId, event_type: "notifications_paused_via_whatsapp", details: {} });
    if (auditError) log("agent.stop_audit_failed", { message: auditError.message });
    await send(STOP_MESSAGE);
    log("agent.notifications_paused", { instanceName: instance.instance_name });
    return;
  }

  const { data: agent, error: agentError } = await admin
    .from("agent_registry")
    .select("slug, instructions, license_notice")
    .eq("is_enabled", true)
    .in("category", categories)
    .limit(1)
    .maybeSingle();
  if (agentError) throw agentError;
  if (!agent) {
    log("agent.unavailable", { instanceName: instance.instance_name, moduleKey });
    await send(UNAVAILABLE_MESSAGE);
    return;
  }

  try {
    const dataContext = moduleKey === "scale"
      ? await buildScaleContext(admin, userId, instance.company_id)
      : await buildFinanceContext(admin, userId);
    const systemPrompt = `${moduleInstructions}\n\n${dataContext}${agent.instructions}\n\nLicense: ${agent.license_notice ?? ""}`;
    const answer = await askModel(systemPrompt, text);
    await send(answer.reply);

    const { error: usageError } = await admin.from("agent_usage").insert({
      user_id: userId,
      agent_slug: agent.slug,
      tokens_used: answer.promptTokens + answer.completionTokens,
      prompt_tokens: answer.promptTokens,
      completion_tokens: answer.completionTokens,
    });
    if (usageError) log("agent.usage_failed", { message: usageError.message });
    log("agent.replied", { instanceName: instance.instance_name, agent: agent.slug, moduleKey });
  } catch (error) {
    log("agent.failed", { instanceName: instance.instance_name, message: error instanceof Error ? error.message : String(error) });
    await send(FAILURE_MESSAGE).catch(() => log("agent.fallback_failed", { instanceName: instance.instance_name }));
  }
}
