// @ts-nocheck
import { Deno } from "../_shim";
import { createClient } from "../_shim";

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };

export const MANAGER_ROLES = ["owner", "admin", "manager"];
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const INSTANCE_COLUMNS =
  "id, company_id, module_key, instance_name, connection_status, phone_number, profile_name, webhook_configured, created_at, updated_at, welcome_status, welcome_sent_at, welcome_message_id, welcome_error";

export type Json = Record<string, unknown>;
export type AdminClient = ReturnType<typeof createClient>;

export type InstanceRow = {
  id: string;
  company_id: string;
  module_key: string;
  instance_name: string;
  connection_status: string;
  phone_number: string | null;
  profile_name: string | null;
};

export const MODULE_KEYS = ["wallet", "scale"] as const;
export type ModuleKey = (typeof MODULE_KEYS)[number];

export function requireModuleKey(value: unknown): ModuleKey {
  if (value !== "wallet" && value !== "scale") throw new HttpError(400, "Módulo inválido. Use 'wallet' ou 'scale'.");
  return value;
}

export type EvolutionConfig = { url: string; apiKey: string };

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function respond(body: Json, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

export function log(event: string, details: Json = {}): void {
  console.log(JSON.stringify({ at: new Date().toISOString(), event, ...details }));
}

export function getAdminClient(): AdminClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new HttpError(503, "Serviço indisponível no momento.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function plausibleUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^https:\/\/[^\s<>=]+$/.test(value.trim()) ? value.trim().replace(/\/+$/, "") : null;
}

async function secretFromDb(key: string): Promise<string | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return null;
  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data } = await client.from("app_secrets").select("value").eq("key", key).maybeSingle();
  return typeof data?.value === "string" && data.value.length > 0 ? data.value : null;
}

function plausibleKey(value: string | null | undefined): string | null {
  if (!value) return null;
  return /[<>]/.test(value) ? null : value;
}

export async function getEvolutionConfig(): Promise<EvolutionConfig> {
  const url = plausibleUrl(await secretFromDb("EVOLUTION_API_URL")) ?? plausibleUrl(Deno.env.get("EVOLUTION_API_URL"));
  const apiKey = (await secretFromDb("EVOLUTION_API_KEY")) ?? plausibleKey(Deno.env.get("EVOLUTION_API_KEY"));
  if (!url || !apiKey) {
    log("evolution.config_missing", { url: Boolean(url), apiKey: Boolean(apiKey) });
    throw new HttpError(503, "A integração com WhatsApp ainda não está configurada no servidor.");
  }
  return { url, apiKey };
}

export async function getWebhookBaseUrl(): Promise<string> {
  // EVOLUTION_WEBHOOK_URL is the public address that RECEIVES events from Evolution
  // (e.g. https://atentai.com.br/webhook/evolution). It is distinct from EVOLUTION_API_URL.
  const configured = plausibleUrl(await secretFromDb("EVOLUTION_WEBHOOK_URL")) ?? plausibleUrl(Deno.env.get("EVOLUTION_WEBHOOK_URL"));
  if (configured) return configured;
  const base = Deno.env.get("PUBLIC_APP_URL")?.replace(/\/+$/, "");
  if (!base) throw new HttpError(503, "Serviço indisponível no momento.");
  return `${base}/api/public/fn/evolution-api/api/webhooks/evolution`;
}

export async function getEvolutionInstanceName(): Promise<string> {
  const configured =
    (await secretFromDb("EVOLUTION_INSTANCE")) ??
    Deno.env.get("EVOLUTION_INSTANCE") ??
    (await secretFromDb("EVOLUTION_INSTANCE_NAME")) ??
    Deno.env.get("EVOLUTION_INSTANCE_NAME");
  const name = typeof configured === "string" && configured.trim().length > 0 ? configured.trim() : "atentai";
  return name.replace(/[^a-zA-Z0-9_-]/g, "");
}

async function webhookSignature(instanceName: string): Promise<string> {
  const secret = (await secretFromDb("EVOLUTION_API_KEY")) ?? plausibleKey(Deno.env.get("EVOLUTION_API_KEY"));
  if (!secret) throw new HttpError(503, "Serviço indisponível no momento.");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`evolution-webhook|${instanceName}`));
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function webhookUrlFor(instanceName: string): Promise<string> {
  return `${await getWebhookBaseUrl()}?token=${await webhookSignature(instanceName)}`;
}

export async function isValidWebhookToken(instanceName: string, token: string | null): Promise<boolean> {
  if (!token) return false;
  const expected = await webhookSignature(instanceName);
  if (token.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= token.charCodeAt(index) ^ expected.charCodeAt(index);
  return difference === 0;
}

export async function authenticate(admin: AdminClient, req: Request): Promise<string> {
  const header = req.headers.get("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) throw new HttpError(401, "Sessão inválida. Entre novamente.");
  const { data, error } = await admin.auth.getUser(header.slice("Bearer ".length));
  if (error || !data.user) throw new HttpError(401, "Sessão inválida. Entre novamente.");
  return data.user.id;
}

export function createUserClient(req: Request): AdminClient {
  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) throw new HttpError(503, "Serviço indisponível no momento.");
  return createClient(url, anonKey, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function readBody(req: Request): Promise<Json> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new HttpError(400, "Corpo da requisição inválido.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "Corpo da requisição inválido.");
  return body as Json;
}

export function requireUuid(value: unknown, message: string): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw new HttpError(400, message);
  return value;
}

export async function requireTenantMember(admin: AdminClient, userId: string, companyId: string, roles?: string[]): Promise<void> {
  const { data, error } = await admin
    .from("company_members")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data || (roles && !roles.includes(data.role))) {
    log("tenant.access_denied", { userId, companyId });
    throw new HttpError(403, "Você não tem permissão para acessar esta organização.");
  }
}

export async function evolutionFetch(config: EvolutionConfig, method: string, path: string, body?: Json): Promise<any> {
  let res: Response;
  const isTimeout = (e: unknown) => e instanceof DOMException && e.name === "TimeoutError";
  try {
    res = await fetch(`${config.url}${path}`, {
      method,
      headers: { "Content-Type": "application/json", apikey: config.apiKey },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
  } catch (error) {
    const message = String(error);
    log("evolution.unreachable", { method, path, message, url: config.url });
    if (isTimeout(error)) {
      throw new HttpError(504, "O servidor do WhatsApp demorou demais para responder. Tente novamente em alguns segundos.");
    }
    throw new HttpError(502, "Não foi possível falar com o servidor do WhatsApp agora. Tente novamente em alguns segundos.");
  }
  const raw = await res.text();
  log("evolution.response", { method, path, status: res.status });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(502, "O servidor do WhatsApp recusou a chave de acesso. Avise o suporte.");
    }
    if (res.status === 404) throw new HttpError(502, "O servidor do WhatsApp não encontrou esta conexão.");
    throw new HttpError(502, `O servidor do WhatsApp recusou a operação (código ${res.status}).`);
  }
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return raw;
  }
}

export function encodeName(instanceName: string): string {
  return encodeURIComponent(instanceName);
}

export function normalizePhone(input: unknown): string {
  if (typeof input !== "string") throw new HttpError(400, "Informe o número de telefone.");
  let digits = input.replace(/\D/g, "");
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (!/^\d{12,15}$/.test(digits)) {
    throw new HttpError(400, "Número de telefone inválido. Use o DDD e o número, por exemplo 11 91234-5678.");
  }
  return digits;
}

export function mapConnectionState(state: unknown): string {
  return state === "open" || state === "connecting" || state === "close" ? state : "pending";
}

export function phoneFromJid(jid: unknown): string | null {
  if (typeof jid !== "string" || jid.length === 0) return null;
  const digits = jid.split("@")[0].replace(/\D/g, "");
  return digits.length > 0 ? digits : null;
}
