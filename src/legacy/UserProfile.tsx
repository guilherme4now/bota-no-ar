import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Mail, MessageCircle, Phone, Save, UserRound } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { userProfileSchema } from "@/lib/user-profile";
import { apiFetch, evolutionApiFetch } from "./lib/api";

const profileResponse = z.object({
  data: z.object({ display_name: z.string(), phone: z.string().nullable() }).nullable(),
});
const instanceResponse = z.object({
  instance: z
    .object({
      connection_status: z.string(),
      phone_number: z.string().nullable(),
      profile_name: z.string().nullable(),
    })
    .nullable(),
});
export interface UserProfileProps {
  userId: string;
  email: string;
  companyId?: string;
  manager: boolean;
  modules: string[];
  onSaved: (name: string) => void;
  onNavigate: (view: string, section?: string) => void;
}
interface ProfileFormProps {
  name: string;
  phone: string;
  email: string;
  onSaved: (name: string) => void;
  userId: string;
}

function ProfileForm({ name, phone, email, onSaved, userId }: ProfileFormProps) {
  const client = useQueryClient();
  const [displayName, setDisplayName] = useState(name);
  const [contact, setContact] = useState(phone);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      const parsed = userProfileSchema.safeParse({ display_name: displayName, phone: contact });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Confira os dados.");
      const response = await apiFetch("/bolso/profile", {
        method: "POST",
        body: JSON.stringify(parsed.data),
      });
      if (!response.ok) throw new Error("Não foi possível salvar seu perfil. Tente novamente.");
      const body = profileResponse.parse(await response.json());
      if (!body.data) throw new Error("Não foi possível confirmar o salvamento.");
      return body.data;
    },
    onSuccess: (data) => {
      setError("");
      onSaved(data.display_name);
      void client.invalidateQueries({ queryKey: ["personal-profile", userId] });
    },
    onError: (failure: Error) => setError(failure.message),
  });
  const changed = displayName !== name || contact !== phone;
  return (
    <form
      className="personal-profile-form"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        save.mutate();
      }}
    >
      <label>
        <span>
          <UserRound size={15} />
          Nome
        </span>
        <input
          autoComplete="name"
          maxLength={120}
          value={displayName}
          onChange={(event) => {
            setDisplayName(event.target.value);
            save.reset();
          }}
        />
      </label>
      <label>
        <span>
          <Mail size={15} />
          E-mail da conta
        </span>
        <input type="email" autoComplete="email" value={email} readOnly />
        <small>E-mail utilizado para entrar no Atentai.</small>
      </label>
      <label>
        <span>
          <Phone size={15} />
          Telefone / WhatsApp de contato
        </span>
        <input
          type="tel"
          autoComplete="tel"
          maxLength={25}
          placeholder="+55 (11) 99999-9999"
          value={contact}
          onChange={(event) => {
            setContact(event.target.value);
            save.reset();
          }}
        />
        <small>Informar um telefone não conecta o WhatsApp nem autoriza mensagens.</small>
      </label>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="personal-profile-success">
          <Check size={15} />
          Perfil salvo.
        </p>
      )}
      <Button type="submit" disabled={save.isPending || !changed}>
        <Save size={15} />
        {save.isPending ? "Salvando…" : "Salvar alterações"}
      </Button>
    </form>
  );
}

interface ConnectionProps {
  userId: string;
  companyId: string;
  moduleKey: string;
  onNavigate: UserProfileProps["onNavigate"];
}
function ProfileConnection({ userId, companyId, moduleKey, onNavigate }: ConnectionProps) {
  const connection = useQuery({
    queryKey: ["profile-connection", userId, companyId, moduleKey],
    staleTime: 30_000,
    queryFn: async () => {
      const response = await evolutionApiFetch(
        `/api/evolution/instances?company_id=${encodeURIComponent(companyId)}&module_key=${moduleKey}`,
      );
      if (!response.ok) throw new Error("Não foi possível consultar a conexão.");
      return instanceResponse.parse(await response.json()).instance;
    },
  });
  const connected = connection.data?.connection_status === "open";
  return (
    <div className="personal-profile-connection">
      <MessageCircle size={18} />
      <div>
        <strong>{moduleKey === "wallet" ? "Atentai no Bolso" : "Atentai Escala 5x2"}</strong>
        {connection.isPending ? (
          <p role="status">Consultando conexão…</p>
        ) : connection.isError ? (
          <p role="alert">
            Não foi possível consultar.{" "}
            <Button variant="link" size="sm" onClick={() => void connection.refetch()}>
              Tentar novamente
            </Button>
          </p>
        ) : (
          <>
            <p className={cn(connected && "personal-profile-success")}>
              {connected ? "Conectado" : "Não conectado"}
              {connection.data?.phone_number
                ? ` · +${connection.data.phone_number.replace(/^\+/, "")}`
                : ""}
            </p>
            {connection.data?.profile_name && <small>{connection.data.profile_name}</small>}
          </>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={() => onNavigate(moduleKey === "wallet" ? "bolso" : "scale", "whatsapp")}
      >
        Gerenciar
      </Button>
    </div>
  );
}

export default function UserProfile({
  userId,
  email,
  companyId,
  manager,
  modules,
  onSaved,
  onNavigate,
}: UserProfileProps) {
  const profile = useQuery({
    queryKey: ["personal-profile", userId],
    staleTime: 60_000,
    queryFn: async () => {
      const response = await apiFetch("/bolso/profile");
      if (!response.ok) throw new Error("Falha ao consultar perfil.");
      return profileResponse.parse(await response.json()).data;
    },
  });
  return (
    <section className="personal-profile" aria-label="Meu perfil">
      <header>
        <span className="personal-profile-eyebrow">Minha conta</span>
        <h1>Meu perfil</h1>
        <p>Seus dados pessoais e canais de contato.</p>
      </header>
      {profile.isPending ? (
        <p role="status">Carregando seus dados…</p>
      ) : profile.isError ? (
        <div role="alert">
          <p>Não foi possível carregar seu perfil.</p>
          <Button variant="outline" onClick={() => void profile.refetch()}>
            Tentar novamente
          </Button>
        </div>
      ) : (
        <>
          <div className="personal-profile-identity">
            <div className="avatar">
              <UserRound size={20} />
            </div>
            <div>
              <strong>{profile.data?.display_name || "Complete seu nome"}</strong>
              <span>{email}</span>
            </div>
          </div>
          <ProfileForm
            name={profile.data?.display_name ?? ""}
            phone={profile.data?.phone ?? ""}
            email={email}
            userId={userId}
            onSaved={onSaved}
          />
        </>
      )}
      <section className="personal-profile-channels">
        <h2>WhatsApp conectado</h2>
        <p>Conexões da organização selecionada. Seu telefone de contato é um dado separado.</p>
        {manager && companyId ? (
          modules
            .filter((key) => key === "wallet" || key === "scale")
            .map((key) => (
              <ProfileConnection
                key={`${companyId}-${key}`}
                userId={userId}
                companyId={companyId}
                moduleKey={key}
                onNavigate={onNavigate}
              />
            ))
        ) : (
          <p>A conexão da equipe é gerenciada pelo responsável da organização.</p>
        )}
        <div className="personal-profile-connection">
          <MessageCircle size={18} />
          <div>
            <strong>Atentai Protege</strong>
            <p>WhatsApp apenas simulado nesta versão.</p>
          </div>
        </div>
      </section>
    </section>
  );
}
