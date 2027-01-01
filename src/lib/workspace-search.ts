export interface WorkspaceDestination {
  view: string;
  label: string;
  icon?: string;
  section?: string;
  keywords?: string;
}
const keywords: Record<string, string> = {
  home: "inicio conversa assistente resumo",
  profile: "perfil nome email telefone whatsapp contato conta",
  bolso: "financas gastos despesas receitas supermercado academia netflix spotify orçamento",
  scale: "escala 5x2 cinco dois equipe colaboradores funcionarios turnos ferias folgas jornada crm",
  nfse: "nfse nfs-e nota fiscal emissão serviços fácil",
  protege: "protecao seguros patrimonio documentos golpes emergencia apolices sinistros familia cheguei bem vazamento tina seguranca digital",
  agents: "ia assistentes conversar",
  tokens: "creditos saldo recarregar tokens",
  subscription: "plano assinatura contratar",
  "whatsapp-inbox": "mensagens conversas whatsapp",
};
export function searchWorkspace<T extends WorkspaceDestination>(
  items: readonly T[],
  query: string,
): T[] {
  const normalize = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return items.filter((item) =>
    words.every((word) =>
      normalize(
        `${item.label} ${item.section ? (item.keywords ?? "") : (keywords[item.view] ?? "")}`,
      ).includes(word),
    ),
  );
}
export type CheckInCadence =
  "off" | "every-three-days" | "important-two-days" | "weekly" | "fortnightly";
export function isCheckInCadence(value: unknown): value is CheckInCadence {
  return (
    value === "off" ||
    value === "every-three-days" ||
    value === "important-two-days" ||
    value === "weekly" ||
    value === "fortnightly"
  );
}
const checkInDays: Record<Exclude<CheckInCadence, "off">, number> = {
  "every-three-days": 3,
  "important-two-days": 2,
  weekly: 7,
  fortnightly: 14,
};
export function isCheckInDue(cadence: CheckInCadence, lastSeen: number, now: number): boolean {
  if (cadence === "off" || !Number.isFinite(lastSeen) || !Number.isFinite(now)) return false;
  return now - lastSeen >= checkInDays[cadence] * 86_400_000;
}
