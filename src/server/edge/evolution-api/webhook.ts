// @ts-nocheck
import { Deno } from "../_shim";
import { isRecentMessage, replyToInboundMessage } from "./agent-reply";
import { connectedIdentity, sendConnectionWelcome } from './welcome';
import {
  AdminClient,
  InstanceRow,
  Json,
  log,
  mapConnectionState,
  phoneFromJid,
  isValidWebhookToken,
  readBody,
  respond,
  getEvolutionConfig,
  evolutionFetch,
  encodeName,
} from "./common";

const SENSITIVE_KEY = /apikey|token|secret|password|base64/i;
const DELIVERY_STATUS: Record<string, string> = {
  DELIVERY_ACK: "delivered",
  READ: "read",
  PLAYED: "read",
  ERROR: "failed",
};

type Outcome = "processed" | "ignored";

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Json).map(([key, item]) => [key, SENSITIVE_KEY.test(key) ? "[redacted]" : redact(item)]),
    );
  }
  return value;
}

function normalizeEvent(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase().replace(/_/g, ".") : "";
}

async function eventFingerprint(instanceName: string, event: string, body: Json): Promise<string> {
  const explicit = typeof body.event_id === "string" && body.event_id.length > 0 ? body.event_id : null;
  const material = explicit ?? JSON.stringify(body.data ?? null);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${instanceName}|${event}|${material}`));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${instanceName}:${event}:${hex}`;
}

function asList(data: unknown): any[] {
  return Array.isArray(data) ? data : [data];
}

async function transcribeAudioMessage(instanceName: string, item: any): Promise<string | null> {
  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) return null;
  try {
    let base64 = typeof item?.message?.base64 === "string" ? item.message.base64 : null;
    let mimetype = typeof item?.message?.audioMessage?.mimetype === "string" ? item.message.audioMessage.mimetype : "audio/ogg";
    if (!base64) {
      const config = await getEvolutionConfig();
      const media = await evolutionFetch(config, "POST", `/chat/getBase64FromMediaMessage/${encodeName(instanceName)}`, {
        message: { key: item.key },
        convertToMp4: false,
      });
      base64 = typeof media?.base64 === "string" ? media.base64 : null;
      if (typeof media?.mimetype === "string") mimetype = media.mimetype;
    }
    if (!base64) return null;
    const cleanBase64 = base64.includes(",") ? base64.split(",")[1] : base64;
    const bytes = Uint8Array.from(atob(cleanBase64), (c) => c.charCodeAt(0));
    const ext = mimetype.includes("mp4") ? "mp4" : mimetype.includes("mpeg") || mimetype.includes("mp3") ? "mp3" : "ogg";
    const form = new FormData();
    form.append("file", new Blob([bytes], { type: mimetype.split(";")[0] || "audio/ogg" }), `audio.${ext}`);
    form.append("model", "openai/gpt-4o-mini-transcribe");
    form.append("language", "pt");

    const res = await fetch("https://ai.gateway.lovable.dev/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return typeof data?.text === "string" && data.text.trim().length > 0 ? data.text.trim() : null;
  } catch (err) {
    log("webhook.audio_transcribe_failed", { instanceName, message: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

async function saveMessages(admin: AdminClient, instance: InstanceRow, data: unknown): Promise<Outcome> {
  const rows = [];
  const inboundTexts: { id: string; phone: string; text: string | null; audio: any }[] = [];
  for (const item of asList(data)) {
    const rawRemoteJid = typeof item?.key?.remoteJid === "string" ? item.key.remoteJid : "";
    const remoteJid =
      rawRemoteJid.endsWith("@lid") && typeof item?.key?.remoteJidAlt === "string" && item.key.remoteJidAlt
        ? item.key.remoteJidAlt
        : rawRemoteJid;
    const messageId = typeof item?.key?.id === "string" ? item.key.id : "";
    if (!messageId || !remoteJid) continue;
    if (remoteJid.endsWith("@g.us") || remoteJid === "status@broadcast") continue;
    const fromMe = item.key.fromMe === true;
    let text = item.message?.conversation ?? item.message?.extendedTextMessage?.text ?? item.message?.imageMessage?.caption ?? null;
    const isAudio = Boolean(item.message?.audioMessage);

    rows.push({
      tenant_id: instance.company_id,
      instance_id: instance.id,
      message_id: messageId,
      direction: fromMe ? "outbound" : "inbound",
      remote_phone: phoneFromJid(remoteJid) ?? "",
      body: typeof text === "string" ? text.slice(0, 4000) : null,
      status: fromMe ? "sent" : "received",
      raw_payload: redact(item),
    });
    const phone = phoneFromJid(remoteJid);
    if (!fromMe && phone && (text || isAudio) && isRecentMessage(item.messageTimestamp)) {
      inboundTexts.push({ id: messageId, phone, text: typeof text === "string" ? text : null, audio: isAudio ? item : null });
    }
  }
  if (rows.length === 0) return "ignored";
  const { data: inserted, error } = await admin
    .from("whatsapp_messages")
    .upsert(rows, { onConflict: "message_id", ignoreDuplicates: true }).select("message_id");
  if (error) throw error;
  log("webhook.messages_saved", { instanceName: instance.instance_name, count: rows.length });
  // At-most-once processing based on the durable unique message ID, including
  // overlapping batches with different provider event IDs.
  const claimed = new Set((inserted ?? []).map(row => row.message_id));
  for (const inbound of inboundTexts) {
    if (!claimed.delete(inbound.id)) continue;
    let content = inbound.text;
    if (!content && inbound.audio) {
      content = await transcribeAudioMessage(instance.instance_name, inbound.audio);
      if (content) {
        const { error: updateError } = await admin.from('whatsapp_messages').update({ body: content.slice(0,4000) }).eq('instance_id', instance.id).eq('message_id', inbound.id);
        if (updateError) throw updateError;
      }
    }
    if (content) await replyToInboundMessage(admin, instance, inbound.phone, content);
  }
  return "processed";
}

async function updateMessageStatus(admin: AdminClient, instance: InstanceRow, data: unknown): Promise<Outcome> {
  let changed = false;
  for (const item of asList(data)) {
    const messageId = typeof item?.key?.id === "string" ? item.key.id : "";
    const rawStatus = String(item?.update?.status ?? item?.status ?? "").toUpperCase();
    const next = DELIVERY_STATUS[rawStatus];
    if (!messageId || !next) continue;
    const { error } = await admin
      .from("whatsapp_messages")
      .update({ status: next })
      .eq("message_id", messageId)
      .eq("tenant_id", instance.company_id)
      .eq("instance_id", instance.id)
      .eq("direction", "outbound")
      .in("status", ["sent", "delivered"]);
    if (error) throw error;
    changed = true;
  }
  return changed ? "processed" : "ignored";
}

async function updateConnection(admin: AdminClient, instance: InstanceRow, data: any): Promise<Outcome> {
  const state = mapConnectionState(data?.state);
  const now = new Date().toISOString();
  const { error } = await admin
    .from("whatsapp_instances")
    .update({
      connection_status: state,
      updated_at: now,
      ...(state === "open" ? { last_connected_at: now } : {}),
      ...(state === "close" ? { last_disconnected_at: now } : {}),
    })
    .eq("id", instance.id);
  if (error) throw error;
  log("webhook.connection_updated", { instanceName: instance.instance_name, state });
  if (state === 'open') {
    const identity = await connectedIdentity(await getEvolutionConfig(), instance.instance_name);
    const stored = await admin.from('whatsapp_instances').update({phone_number:identity.phone,profile_name:identity.profile}).eq('id',instance.id);
    if(stored.error)throw stored.error;
    await sendConnectionWelcome(admin,{...instance,connection_status:state,phone_number:identity.phone});
  }
  return "processed";
}

async function updateQrCode(admin: AdminClient, instance: InstanceRow, data: any): Promise<Outcome> {
  const base64 = data?.qrcode?.base64;
  if (typeof base64 !== "string") return "ignored";
  const { error } = await admin
    .from("whatsapp_instances")
    .update({ qr_code_base64: base64, connection_status: "connecting", updated_at: new Date().toISOString() })
    .eq("id", instance.id);
  if (error) throw error;
  return "processed";
}

async function processEvent(admin: AdminClient, instance: InstanceRow, event: string, body: Json): Promise<Outcome> {
  switch (event) {
    case "messages.upsert":
    case "send.message":
      return saveMessages(admin, instance, body.data);
    case "messages.update":
      return updateMessageStatus(admin, instance, body.data);
    case "connection.update":
      return updateConnection(admin, instance, body.data);
    case "qrcode.updated":
      return updateQrCode(admin, instance, body.data);
    default:
      return "ignored";
  }
}

async function markEvent(admin: AdminClient, eventRowId: string, status: "processed" | "ignored" | "failed", errorMessage: string | null) {
  const { error } = await admin
    .from("webhook_events")
    .update({ processing_status: status, processed_at: new Date().toISOString(), error_message: errorMessage })
    .eq("id", eventRowId);
  if (error) log("webhook.mark_failed", { eventRowId, message: error.message });
}

const STALE_LOCK_MS = 2 * 60 * 1000;

async function claimEvent(admin: AdminClient, instanceName: string, event: string, body: Json): Promise<{ id: string } | null> {
  const eventId = await eventFingerprint(instanceName, event, body);
  const { data: inserted, error: insertError } = await admin
    .from("webhook_events")
    .insert({
      event_id: eventId,
      event_type: event,
      instance_name: instanceName,
      payload: redact(body),
      processing_status: "processing",
      attempts: 1,
      locked_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (!insertError) return { id: inserted.id };
  if (insertError.code !== "23505") throw insertError;

  const { data: existing, error: existingError } = await admin
    .from("webhook_events")
    .select("id, processing_status, attempts, locked_at")
    .eq("event_id", eventId)
    .maybeSingle();
  if (existingError) throw existingError;
  if (!existing) return null;

  const lockExpired = !existing.locked_at || new Date(existing.locked_at).getTime() < Date.now() - STALE_LOCK_MS;
  const retryable = existing.processing_status === "failed" || (existing.processing_status !== "processed" && existing.processing_status !== "ignored" && lockExpired);
  if (!retryable) return null;

  const { data: claimed, error: claimError } = await admin
    .from("webhook_events")
    .update({ processing_status: "processing", attempts: existing.attempts + 1, locked_at: new Date().toISOString(), error_message: null })
    .eq("id", existing.id)
    .eq("processing_status", existing.processing_status)
    .eq("attempts", existing.attempts)
    .select("id")
    .maybeSingle();
  if (claimError) throw claimError;
  return claimed ? { id: claimed.id } : null;
}

export async function handleWebhook(admin: AdminClient, req: Request): Promise<Response> {
  let body: Json;
  try {
    body = await readBody(req);
  } catch {
    log("webhook.invalid_payload");
    return respond({ error: "Payload inválido." }, 400);
  }

  const instanceName = typeof body.instance === "string" ? body.instance : typeof body.instanceName === "string" ? body.instanceName : "";
  const event = normalizeEvent(body.event);
  if (!instanceName || !event) return respond({ error: "Evento inválido." }, 400);

  const token = new URL(req.url).searchParams.get("token");
  if (!(await isValidWebhookToken(instanceName, token))) {
    log("webhook.unauthorized", { instanceName, event });
    return respond({ error: "Não autorizado." }, 401);
  }

  const { data: instance, error: instanceError } = await admin
    .from("whatsapp_instances")
    .select("id, company_id, module_key, instance_name, connection_status, phone_number, profile_name")
    .eq("instance_name", instanceName)
    .maybeSingle();
  if (instanceError) throw instanceError;
  if (!instance) {
    log("webhook.unknown_instance", { instanceName, event });
    return respond({ error: "Instância desconhecida." }, 404);
  }

  const claim = await claimEvent(admin, instanceName, event, body);
  if (!claim) {
    log("webhook.duplicate", { instanceName, event });
    return respond({ received: true, duplicate: true });
  }

  log("webhook.received", { instanceName, event });
  try {
    const outcome = await processEvent(admin, instance as InstanceRow, event, body);
    await markEvent(admin, claim.id, outcome, null);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log("webhook.processing_failed", { instanceName, event, message });
    await markEvent(admin, claim.id, "failed", message.slice(0, 500));
    return respond({ error: "Erro interno. Tente novamente." }, 500);
  }

  return respond({ received: true });
}
