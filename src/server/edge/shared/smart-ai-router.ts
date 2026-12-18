// @ts-nocheck
import { generateResponse } from "@lovable.dev/ai-gateway";

export interface SmartAiMessage {
  role: "user" | "assistant";
  content: string;
}

export interface SmartAiResult {
  reply: string;
  inputTokens: number;
  outputTokens: number;
  providerUsed: string;
  modelUsed: string;
}

// Cost-ordered preference for ultra-cheap routing & automatic failover
const CHEAPEST_PRIORITY = ["gemini", "deepseek", "groq", "openrouter", "litellm", "openai", "anthropic"];
const ULTRA_CHEAP_KEYS = new Set(["gemini", "deepseek", "groq"]);

function isSimpleRoutineQuery(userText: string): boolean {
  if (userText.length > 180) return false;
  const heavy = /auditoria|conven[cç][aã]o|cct|pdf|contrato|jur[ií]dic|investimento detalhado|carteira|planej/i;
  return !heavy.test(userText);
}

class ProviderRejectedBeforeInference extends Error {}
function rejectedBeforeInference(status: number): boolean { return [401, 403, 404, 429].includes(status); }

async function callProvider(
  provider: any,
  systemPrompt: string,
  messages: SmartAiMessage[],
  outputBudget: number,
): Promise<SmartAiResult> {
  const baseUrl = String(provider.base_url || "").replace(/\/$/, "");
  const mult = Math.max(1, Number(provider.markup_multiplier ?? 1));

  if (provider.provider_key === "anthropic") {
    const res = await fetch(`${baseUrl}/messages`, {
      method: "POST",
      headers: {
        "x-api-key": provider.api_key,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: provider.default_model,
        max_tokens: outputBudget,
        system: systemPrompt,
        messages,
      }),
      signal: AbortSignal.timeout(25_000),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { if (rejectedBeforeInference(res.status)) throw new ProviderRejectedBeforeInference('Anthropic HTTP ' + res.status); throw new Error('Anthropic inference failed'); }
    const reply = (body.content || []).map((c: any) => c.text || "").join("");
    if (!reply.trim()) throw new Error("Empty Anthropic reply");
    return {
      reply,
      inputTokens: Math.round((body.usage?.input_tokens ?? 0) * mult),
      outputTokens: Math.round((body.usage?.output_tokens ?? 0) * mult),
      providerUsed: provider.provider_key,
      modelUsed: provider.default_model,
    };
  }

  // OpenAI-compatible API: Gemini, DeepSeek, Groq, OpenRouter, OpenAI
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${provider.api_key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: provider.default_model,
      max_tokens: outputBudget,
      messages: [{ role: "system", content: systemPrompt }, ...messages],
    }),
    signal: AbortSignal.timeout(25_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { if (rejectedBeforeInference(res.status)) throw new ProviderRejectedBeforeInference('Provider HTTP ' + res.status); throw new Error('Provider inference failed'); }
  const reply = body.choices?.[0]?.message?.content || "";
  if (!reply.trim()) throw new Error(`Empty ${provider.provider_key} reply`);
  return {
    reply,
    inputTokens: Math.round((body.usage?.prompt_tokens ?? 0) * mult),
    outputTokens: Math.round((body.usage?.completion_tokens ?? 0) * mult),
    providerUsed: provider.provider_key,
    modelUsed: provider.default_model,
  };
}

/**
 * Roteador FinOps Inteligente:
 * 1) Para mensagens simples/curtas, prioriza provedores ultra-baratos habilitados (Gemini Flash-Lite, DeepSeek, Groq) — economia de até 85%.
 * 2) Para mensagens complexas, usa o provedor padrão escolhido no Admin.
 * 3) Se o provedor primário falhar ou der rate limit, faz failover automático para os demais habilitados (ordem de menor custo) e por fim para o Lovable AI Gateway.
 */
export async function routeSmartAiInference(params: {
  adminClient: any;
  systemPrompt: string;
  messages: SmartAiMessage[];
  outputBudget: number;
}): Promise<SmartAiResult> {
  const { adminClient, systemPrompt, messages, outputBudget } = params;
  const latestUserText = messages[messages.length - 1]?.content || "";

  const { data: rows } = await adminClient
    .from("platform_ai_providers")
    .select("provider_key, api_key, default_model, base_url, is_enabled, is_default, markup_multiplier")
    .eq("is_enabled", true)
    .then((r: any) => r, () => ({ data: [] }));

  const enabled = (Array.isArray(rows) ? rows : []).filter((p: any) => Boolean(p.api_key && p.base_url));
  const defaultProv = enabled.find((p: any) => p.is_default) || null;
  const byCheapest = [...enabled].sort((a, b) => {
    const ia = CHEAPEST_PRIORITY.indexOf(a.provider_key);
    const ib = CHEAPEST_PRIORITY.indexOf(b.provider_key);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  // Build ordered candidate chain
  const candidates: any[] = [];
  if (isSimpleRoutineQuery(latestUserText)) {
    const ultraCheap = byCheapest.find((p) => ULTRA_CHEAP_KEYS.has(p.provider_key));
    if (ultraCheap) candidates.push(ultraCheap);
  }
  if (defaultProv && !candidates.some((c) => c.provider_key === defaultProv.provider_key)) {
    candidates.push(defaultProv);
  }
  for (const p of byCheapest) {
    if (!candidates.some((c) => c.provider_key === p.provider_key)) {
      candidates.push(p);
    }
  }

  for (const candidate of candidates) {
    try {
      return await callProvider(candidate, systemPrompt, messages, outputBudget);
    } catch (err) {
      // A network timeout, 5xx or invalid/empty response may already be billable.
      // Preserve the prepaid reservation for reconciliation instead of triggering a second inference.
      if (!(err instanceof ProviderRejectedBeforeInference)) throw err;
      console.warn('[smart-ai-router] Provider rejected request before inference; trying next configured provider.', candidate.provider_key);
    }
  }

  // Economical default for routine messages; keep configured providers and complex-case fallback.
  const gatewayModel = isSimpleRoutineQuery(latestUserText) ? "openai/gpt-5.6-luna" : "openai/gpt-6-astra";
  const data: any = await generateResponse({
    model: gatewayModel,
    instructions: systemPrompt,
    input: messages,
    max_output_tokens: outputBudget,
  } as any);
  const reply =
    (data?.output ?? [])
      .filter((o: any) => o.type === "message")
      .flatMap((o: any) => o.content ?? [])
      .filter((c: any) => c.type === "output_text")
      .map((c: any) => c.text)
      .join("") || data?.output_text || "";

  if (!reply.trim()) throw new Error("Empty model reply");
  return {
    reply,
    inputTokens: data?.usage?.input_tokens ?? 0,
    outputTokens: data?.usage?.output_tokens ?? 0,
    providerUsed: "lovable_gateway",
    modelUsed: gatewayModel,
  };
}
