// @ts-nocheck
import { Deno } from "../_shim";
import { connectedIdentity, sendConnectionWelcome } from './welcome';
import {
  AdminClient,
  INSTANCE_COLUMNS,
  InstanceRow,
  HttpError,
  Json,
  MANAGER_ROLES,
  encodeName,
  evolutionFetch,
  getEvolutionConfig,
  getEvolutionInstanceName,
  log,
  mapConnectionState,
  normalizePhone,
  phoneFromJid,
  readBody,
  requireModuleKey,
  requireTenantMember,
  requireUuid,
  respond,
  webhookUrlFor,
} from "./common";

const WEBHOOK_EVENTS = ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE", "SEND_MESSAGE"];

async function loadInstanceForUser(admin: AdminClient, userId: string, instanceId: string): Promise<InstanceRow> {
  const { data, error } = await admin.from("whatsapp_instances").select(INSTANCE_COLUMNS).eq("id", instanceId).maybeSingle();
  if (error) throw error;
  if (!data) throw new HttpError(404, "Instância não encontrada.");
  const { data: membership, error: membershipError } = await admin
    .from("company_members")
    .select("role")
    .eq("company_id", data.company_id)
    .eq("user_id", userId)
    .maybeSingle();
  if (membershipError) throw membershipError;
  let isPlatformAdmin = false;
  if (!membership) {
    const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
    isPlatformAdmin = !!pa;
  }
  if (!membership && !isPlatformAdmin) {
    log("instance.access_denied", { userId, instanceId });
    throw new HttpError(404, "Instância não encontrada.");
  }
  return data as InstanceRow;
}

export async function getInstanceForCompany(admin: AdminClient, userId: string, url: URL): Promise<Response> {
  const companyId = requireUuid(url.searchParams.get("company_id"), "Organização inválida.");
  const moduleKey = requireModuleKey(url.searchParams.get("module_key"));
  await requireTenantMember(admin, userId, companyId);
  const { data, error } = await admin
    .from("whatsapp_instances")
    .select(INSTANCE_COLUMNS)
    .eq("company_id", companyId)
    .eq("module_key", moduleKey)
    .maybeSingle();
  if (error) throw error;
  return respond({ instance: data });
}

export async function createInstance(admin: AdminClient, userId: string, req: Request): Promise<Response> {
  const body = await readBody(req);
  const companyId = requireUuid(body.company_id, "Organização inválida.");
  const moduleKey = requireModuleKey(body.module_key);
  await requireTenantMember(admin, userId, companyId, MANAGER_ROLES);
  const config = await getEvolutionConfig();

  const { data: existing, error: existingError } = await admin
    .from("whatsapp_instances")
    .select("id")
    .eq("company_id", companyId)
    .eq("module_key", moduleKey)
    .maybeSingle();
  if (existingError) throw existingError;
  if (existing) throw new HttpError(409, `Este módulo já possui uma instância de WhatsApp.`);

  // Plan-based limit on total WhatsApp instances per owner (prevents extra WhatsApp cost without upgrade/Enterprise)
  const { data: pa } = await admin.from("platform_admins").select("user_id").eq("user_id", userId).maybeSingle();
  if (!pa) {
    const [{ data: ownedCompanies }, { data: sub }] = await Promise.all([
      admin.from("company_members").select("company_id").eq("user_id", userId).eq("role", "owner"),
      admin.from("user_subscriptions").select("status, subscription_plans(slug)").eq("user_id", userId).in("status", ["active", "trialing"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const ownedIds = (ownedCompanies ?? []).map((c: any) => c.company_id).filter(Boolean);
    if (ownedIds.length > 0) {
      const { count } = await admin
        .from("whatsapp_instances")
        .select("id", { count: "exact", head: true })
        .in("company_id", ownedIds);
      const slug = String(sub?.subscription_plans?.slug || "").toLowerCase();
      const maxInstances =
        slug.includes("enterprise") || slug.includes("white")
          ? 50
          : slug.includes("combo")
          ? 2
          : 1;
      if (typeof count === "number" && count >= maxInstances) {
        throw new HttpError(
          402,
          `Seu plano atual permite até ${maxInstances} número(s) de WhatsApp conectado(s). Para conectar um número adicional para outra empresa ou módulo, faça upgrade de plano ou contrate o plano Enterprise.`,
        );
      }
    }
  }

  const instanceName = `${await getEvolutionInstanceName()}-${moduleKey}-${companyId.slice(0, 8)}`;
  const webhookUrl = await webhookUrlFor(instanceName);
  log("instance.create.started", { companyId, moduleKey, instanceName });

  const created = await evolutionFetch(config, "POST", "/instance/create", {
    instanceName,
    integration: "WHATSAPP-BAILEYS",
    qrcode: true,
  });
  const token = typeof created?.hash?.apikey === "string" ? created.hash.apikey : null;
  const qrBase64 = typeof created?.qrcode?.base64 === "string" ? created.qrcode.base64 : null;

  const { data: row, error: insertError } = await admin
    .from("whatsapp_instances")
    .insert({
      company_id: companyId,
      module_key: moduleKey,
      instance_name: instanceName,
      evolution_api_token: token,
      connection_status: "connecting",
      qr_code_base64: qrBase64,
      webhook_url: webhookUrl,
      webhook_configured: false,
      created_by: userId,
    })
    .select(INSTANCE_COLUMNS)
    .single();
  if (insertError) {
    log("instance.save_failed", { companyId, instanceName, message: insertError.message });
    await evolutionFetch(config, "DELETE", `/instance/delete/${encodeName(instanceName)}`).catch(() =>
      log("instance.rollback_failed", { instanceName }),
    );
    throw new HttpError(500, "Não foi possível salvar a instância. Tente novamente.");
  }

  let webhookConfigured = true;
  try {
    await evolutionFetch(config, "POST", `/webhook/set/${encodeName(instanceName)}`, {
      webhook: { enabled: true, url: webhookUrl, byEvents: false, base64: false, events: WEBHOOK_EVENTS },
    });
  } catch {
    webhookConfigured = false;
    log("instance.webhook_failed", { instanceName });
  }

  const { data: updated, error: updateError } = await admin
    .from("whatsapp_instances")
    .update({ webhook_configured: webhookConfigured, updated_at: new Date().toISOString() })
    .eq("id", row.id)
    .select(INSTANCE_COLUMNS)
    .single();
  if (updateError) throw updateError;

  log("instance.created", { companyId, moduleKey, instanceName, webhookConfigured });
  return respond({ instance: updated }, 201);
}

export async function getStatus(admin: AdminClient, userId: string, instanceId: string): Promise<Response> {
  const instance = await loadInstanceForUser(admin, userId, instanceId);
  const config = await getEvolutionConfig();
  const name = encodeName(instance.instance_name);

  const state = await evolutionFetch(config, "GET", `/instance/connectionState/${name}`);
  const status = mapConnectionState(state?.instance?.state);

  let phone = instance.phone_number;
  let profile = instance.profile_name;
  if (status === "open") {
    const identity = await connectedIdentity(config, instance.instance_name);
    phone = identity.phone;
    profile = identity.profile ?? profile;
  }

  const now = new Date().toISOString();
  const { error } = await admin
    .from("whatsapp_instances")
    .update({
      connection_status: status,
      phone_number: phone,
      profile_name: profile,
      updated_at: now,
      ...(status === "open" && instance.connection_status !== "open" ? { last_connected_at: now } : {}),
      ...(status === "close" && instance.connection_status === "open" ? { last_disconnected_at: now } : {}),
    })
    .eq("id", instance.id);
  if (error) throw error;

  const welcome = await sendConnectionWelcome(admin, { ...instance, connection_status: status, phone_number: phone });
  return respond({ id: instance.id, status, phone_number: phone, profile_name: profile, welcome_status: welcome });
}

export async function getQrCode(admin: AdminClient, userId: string, instanceId: string): Promise<Response> {
  const instance = await loadInstanceForUser(admin, userId, instanceId);
  const config = await getEvolutionConfig();
  const data = await evolutionFetch(config, "GET", `/instance/connect/${encodeName(instance.instance_name)}`);
  const base64 = typeof data?.base64 === "string" ? data.base64 : null;
  let connected = false;
  if (base64 === null) {
    const state = await evolutionFetch(config, "GET", `/instance/connectionState/${encodeName(instance.instance_name)}`);
    connected = mapConnectionState(state?.instance?.state) === "open";
  }

  if (base64) {
    const { error } = await admin
      .from("whatsapp_instances")
      .update({ qr_code_base64: base64, connection_status: "connecting", updated_at: new Date().toISOString() })
      .eq("id", instance.id);
    if (error) throw error;
  }

  return respond({
    qrcode_base64: base64,
    pairing_code: typeof data?.pairingCode === "string" ? data.pairingCode : null,
    connected,
  });
}

export async function sendMessage(admin: AdminClient, userId: string, req: Request): Promise<Response> {
  const body: Json = await readBody(req);
  const instanceId = requireUuid(body.instance_id, "Instância inválida.");
  const phone = normalizePhone(body.number);
  if (typeof body.text !== "string" || body.text.trim().length === 0 || body.text.length > 4096) {
    throw new HttpError(400, "A mensagem deve ter entre 1 e 4096 caracteres.");
  }
  const text = body.text.trim();

  const instance = await loadInstanceForUser(admin, userId, instanceId);
  if (instance.connection_status !== "open") {
    throw new HttpError(409, "O WhatsApp desta organização não está conectado. Conecte pelo QR Code primeiro.");
  }
  const config = await getEvolutionConfig();

  const sent = await evolutionFetch(config, "POST", `/message/sendText/${encodeName(instance.instance_name)}`, {
    number: phone,
    text,
  });
  const messageId = sent?.key?.id;
  if (typeof messageId !== "string" || messageId.length === 0) {
    log("message.unexpected_response", { instanceId: instance.id });
    throw new HttpError(502, "O WhatsApp não confirmou o envio da mensagem.");
  }

  const { error } = await admin.from("whatsapp_messages").insert({
    tenant_id: instance.company_id,
    instance_id: instance.id,
    message_id: messageId,
    direction: "outbound",
    remote_phone: phone,
    body: text,
    status: "sent",
  });
  if (error) log("message.save_failed", { instanceId: instance.id, message: error.message });

  return respond({ message_id: messageId, status: "sent", saved: !error }, 201);
}
