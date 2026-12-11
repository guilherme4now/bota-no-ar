// Compatibility layer so the original Deno functions run as TanStack server routes.
import { createClient as baseCreateClient } from "@supabase/supabase-js";

const ENV_ALIASES: Record<string, string> = {
  SUPABASE_ANON_KEY: "SUPABASE_PUBLISHABLE_KEY",
  SUPABASE_SERVICE_ROLE_KEY: "SUPABASE_SECRET_KEY",
};

export const Deno = {
  env: {
    get(name: string): string | undefined {
      return process.env[name] ?? (ENV_ALIASES[name] ? process.env[ENV_ALIASES[name]] : undefined);
    },
  },
};

function isOpaqueKey(v: string) {
  return v.startsWith("sb_publishable_") || v.startsWith("sb_secret_");
}

// New API keys are not JWTs: never send them as a bearer token.
export function createClient(url: string, key: string, options: any = {}) {
  const wrappedFetch: typeof fetch = (input, init) => {
    const headers = new Headers(init?.headers);
    if (isOpaqueKey(key) && headers.get("Authorization") === `Bearer ${key}`) headers.delete("Authorization");
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
  return baseCreateClient(url, key, {
    ...options,
    auth: { persistSession: false, autoRefreshToken: false, ...(options.auth ?? {}) },
    global: { ...(options.global ?? {}), fetch: wrappedFetch },
  });
}
