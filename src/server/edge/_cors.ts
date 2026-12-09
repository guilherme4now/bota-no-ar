import { Deno } from "./_shim";

const STATIC_ALLOWED_ORIGINS = new Set([
  "https://atentai.com.br",
  "https://www.atentai.com.br",
  "https://bota-no-ar.lovable.app",
]);

function isAllowedOrigin(origin: string): boolean {
  const trimmed = origin.trim();
  if (!trimmed) return false;
  if (STATIC_ALLOWED_ORIGINS.has(trimmed)) return true;

  for (const envKey of ["APP_URL", "VITE_APP_URL", "PUBLIC_APP_URL"]) {
    const val = Deno.env.get(envKey)?.trim();
    if (!val) continue;
    try {
      if (new URL(val).origin === trimmed) return true;
    } catch {
      // ignore invalid env URL
    }
  }

  try {
    const u = new URL(trimmed);
    if (
      u.protocol === "https:" &&
      (u.hostname.endsWith(".lovable.app") ||
        u.hostname.endsWith(".lovableproject.com") ||
        u.hostname === "atentai.com.br" ||
        u.hostname.endsWith(".atentai.com.br"))
    ) {
      return true;
    }
    if (
      (u.protocol === "http:" || u.protocol === "https:") &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1")
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

export function corsHeadersFor(
  req?: Request | null,
  methods = "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  allowHeaders = "Content-Type, Authorization, X-Client-Info, Apikey",
): Record<string, string> {
  const origin = req?.headers.get("origin") ?? "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": allowHeaders,
    Vary: "Origin",
  };
  if (origin && isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export function withCors(res: Response, req: Request): Response {
  const headers = new Headers(res.headers);
  headers.delete("Access-Control-Allow-Origin");
  for (const [key, value] of Object.entries(corsHeadersFor(req))) {
    headers.set(key, value);
  }
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}
