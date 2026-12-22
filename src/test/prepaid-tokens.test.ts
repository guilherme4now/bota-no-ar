// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { ConfigurationError } from "@lovable.dev/ai-gateway";
import {
  inputTokenBudget,
  TokenBalanceError,
  withPrepaidTokens,
} from "../server/edge/shared/prepaid-tokens";
import type { AdminClient } from "../server/edge/evolution-api/common";

function fixture(initial: number, suspended = false) {
  let balance = initial;
  const movements: number[] = [];
  const client = {
    from: () => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: { balance_tokens: balance, is_suspended: suspended },
          error: null,
        }),
      };
      return chain;
    },
    rpc: async (name: string, args: { p_tokens: number }) => {
      if (name === "reserve_agent_tokens") {
        if (balance < args.p_tokens || suspended) return { data: null, error: { code: "P0001" } };
        balance -= args.p_tokens;
        movements.push(-args.p_tokens);
      } else if (name === "refund_agent_tokens") {
        balance += args.p_tokens;
        movements.push(args.p_tokens);
      } else throw new Error("Unexpected RPC");
      return { data: balance, error: null };
    },
  } as unknown as AdminClient;
  return {
    client,
    balance: () => balance,
    movements,
    recharge: (tokens: number) => {
      balance += tokens;
    },
  };
}

describe("prepaid agent usage in both channels", () => {
  const base = { userId: "payer", agentSlug: "agent", inputText: "Olá", maxOutputTokens: 800 };
  it.each([0, -1, 1.5, NaN, Infinity])("rejects invalid output budget %s without debiting", async (maxOutputTokens) => {
    const f = fixture(10000);
    const generate = vi.fn(async () => ({ inputTokens: 100, outputTokens: 50 }));
    await expect(withPrepaidTokens({ ...base, maxOutputTokens, client: f.client, generate })).rejects.toThrow("Limite de geração inválido");
    expect(generate).not.toHaveBeenCalled();
    expect(f.movements).toEqual([]);
    expect(f.balance()).toBe(10000);
  });
  it("does not call AI when tokens have run out", async () => {
    const f = fixture(0);
    const generate = vi.fn(async () => ({ inputTokens: 100, outputTokens: 50 }));
    await expect(withPrepaidTokens({ ...base, client: f.client, generate })).rejects.toBeInstanceOf(
      TokenBalanceError,
    );
    expect(generate).not.toHaveBeenCalled();
    expect(f.balance()).toBe(0);
  });
  it("charges input and output, not only the reply", async () => {
    const f = fixture(10000);
    await withPrepaidTokens({
      ...base,
      client: f.client,
      generate: async () => ({ inputTokens: 1200, outputTokens: 300 }),
    });
    expect(f.balance()).toBe(8500);
    expect(f.movements.reduce((sum, value) => sum + value, 0)).toBe(-1500);
  });
  it("a recharge permits continued use without an old monthly message quota", async () => {
    const f = fixture(0);
    const generate = vi.fn(async () => ({ inputTokens: 100, outputTokens: 50 }));
    await expect(withPrepaidTokens({ ...base, client: f.client, generate })).rejects.toBeInstanceOf(
      TokenBalanceError,
    );
    f.recharge(5000);
    await withPrepaidTokens({ ...base, client: f.client, generate });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(f.balance()).toBe(4850);
  });
  it("reserves input and output atomically so concurrent calls cannot overspend", async () => {
    const f = fixture(inputTokenBudget(base.inputText) + 800);
    let finish: ((value: { inputTokens: number; outputTokens: number }) => void) | undefined;
    const first = withPrepaidTokens({
      ...base,
      client: f.client,
      generate: () =>
        new Promise<{ inputTokens: number; outputTokens: number }>((resolve) => {
          finish = resolve;
        }),
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const secondGenerate = vi.fn(async () => ({ inputTokens: 100, outputTokens: 50 }));
    await expect(
      withPrepaidTokens({ ...base, client: f.client, generate: secondGenerate }),
    ).rejects.toBeInstanceOf(TokenBalanceError);
    expect(secondGenerate).not.toHaveBeenCalled();
    if (!finish) throw new Error("First request did not start");
    finish({ inputTokens: 100, outputTokens: 50 });
    await first;
    expect(f.balance()).toBe(inputTokenBudget(base.inputText) + 800 - 150);
  });
  it("suspended accounts cannot use credited tokens", async () => {
    const f = fixture(10000, true);
    const generate = vi.fn(async () => ({ inputTokens: 100, outputTokens: 50 }));
    await expect(withPrepaidTokens({ ...base, client: f.client, generate })).rejects.toBeInstanceOf(
      TokenBalanceError,
    );
    expect(generate).not.toHaveBeenCalled();
  });
  it("does not grant fresh spend after an ambiguous AI failure", async () => {
    const f = fixture(10000);
    await expect(
      withPrepaidTokens({
        ...base,
        client: f.client,
        generate: async () => {
          throw new Error("Unknown network outcome");
        },
      }),
    ).rejects.toThrow("Unknown network outcome");
    expect(f.balance()).toBe(10000 - inputTokenBudget(base.inputText) - 800);
  });
  it("refunds a request the gateway confirms never started", async () => {
    const f = fixture(10000);
    await expect(
      withPrepaidTokens({
        ...base,
        client: f.client,
        generate: async () => {
          throw new ConfigurationError("Not configured", { outcome: "not_started" });
        },
      }),
    ).rejects.toThrow();
    expect(f.balance()).toBe(10000);
  });
});
