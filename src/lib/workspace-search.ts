export interface WorkspaceDestination {
  view: string;
  label: string;
  icon?: string;
}
const keywords: Record<string, string> = {
  home: "inicio conversa assistente resumo",
  bolso: "financas gastos despesas receitas supermercado academia netflix spotify orçamento",
  scale: "escala 5x2 cinco dois equipe colaboradores funcionarios turnos ferias folgas jornada crm",
  protege: "protecao seguros patrimonio documentos golpes emergencia apolices sinistros",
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
    words.every((word) => normalize(`${item.label} ${keywords[item.view] ?? ""}`).includes(word)),
  );
}
export type CheckInCadence = "off" | "weekly" | "fortnightly";
export function isCheckInDue(cadence: CheckInCadence, lastSeen: number, now: number): boolean {
  if (cadence === "off" || !Number.isFinite(lastSeen) || !Number.isFinite(now)) return false;
  return now - lastSeen >= (cadence === "weekly" ? 7 : 14) * 86_400_000;
}
