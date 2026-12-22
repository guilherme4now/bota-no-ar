import { GatewayError } from "@lovable.dev/ai-gateway";
import type { AdminClient } from "../evolution-api/common";

export class TokenBalanceError extends Error {
  readonly status = 402;
  constructor(
    message = "Saldo de tokens insuficiente para esta mensagem. Recarregue em Saldo de tokens para continuar.",
  ) {
    super(message);
  }
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

interface PrepaidRequest<T extends TokenUsage> {
  client: AdminClient;
  userId: string;
  agentSlug: string;
  inputText: string;
  maxOutputTokens: number;
  generate: (outputBudget: number) => Promise<T>;
}

/** Conservative UTF-8 byte budget for text-only BPE input, including message framing.
 * This is a temporary reservation, not a charge: unused tokens are returned.
 */
export function inputTokenBudget(inputText: string): number {
  return new TextEncoder().encode(inputText).length + 2048;
}

export async function withPrepaidTokens<T extends TokenUsage>(
  request: PrepaidRequest<T>,
): Promise<T> {
  const { client, userId, agentSlug } = request;
  if (!Number.isSafeInteger(request.maxOutputTokens) || request.maxOutputTokens <= 0) {
    throw new Error("Limite de geração inválido. Nenhum token foi reservado.");
  }
  const { data: balance, error } = await client
    .from("user_token_balances")
    .select("balance_tokens,is_suspended")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível verificar seu saldo. Tente novamente.");
  if (balance?.is_suspended)
    throw new TokenBalanceError("Conta suspensa. Entre em contato com o administrador.");
  const available = Number(balance?.balance_tokens ?? 0);
  const inputBudget = inputTokenBudget(request.inputText);
  if (!Number.isSafeInteger(available) || available <= inputBudget) throw new TokenBalanceError();
  const outputBudget = Math.min(request.maxOutputTokens, available - inputBudget);
  const reserved = inputBudget + outputBudget;
  const reservation = await client.rpc("reserve_agent_tokens", {
    p_user: userId,
    p_tokens: reserved,
    p_agent_slug: agentSlug,
  });
  if (reservation.error?.code === "P0001") throw new TokenBalanceError();
  if (reservation.error) throw new Error("Não foi possível reservar seu saldo. Tente novamente.");

  let answer: T;
  try {
    answer = await request.generate(outputBudget);
  } catch (failure) {
    // Unknown outcomes may already be billable. Keep the reservation for reconciliation;
    // never grant fresh spend or encourage automatic replay of an ambiguous request.
    if (failure instanceof GatewayError && failure.outcome === "not_started") {
      await refund(client, userId, agentSlug, reserved);
    } else {
      console.error("prepaid_tokens.reconciliation_required", { userId, agentSlug, reserved });
    }
    throw failure;
  }
  const { inputTokens, outputTokens } = answer;
  const consumed = inputTokens + outputTokens;
  if (
    !Number.isSafeInteger(inputTokens) ||
    !Number.isSafeInteger(outputTokens) ||
    inputTokens < 0 ||
    outputTokens < 0 ||
    consumed <= 0 ||
    consumed > reserved
  ) {
    console.error("prepaid_tokens.invalid_usage", { userId, agentSlug, reserved });
    throw new Error(
      "Não foi possível confirmar o consumo desta resposta. Não reenvie automaticamente.",
    );
  }
  if (consumed < reserved) await refund(client, userId, agentSlug, reserved - consumed);
  return answer;
}

async function refund(
  client: AdminClient,
  userId: string,
  agentSlug: string,
  amount: number,
): Promise<void> {
  const { error } = await client.rpc("refund_agent_tokens", {
    p_user: userId,
    p_tokens: amount,
    p_agent_slug: agentSlug,
  });
  if (error)
    throw new Error("Não foi possível finalizar o saldo. Aguarde antes de tentar novamente.");
}
