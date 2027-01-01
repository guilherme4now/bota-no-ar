import type { WorkspaceDestination } from "./workspace-search";

// Keep deep links aligned with the actual authenticated workspace destinations.
const PRIVATE_VIEWS = ['profile', 'home', 'bolso', 'scale', 'protege', 'nfse', 'agents', 'support', 'subscription', 'tokens', 'whatsapp-test', 'whatsapp-inbox', 'company-admin', 'platform-admin'];
export function workspaceViewFromLocation(pathname: string, hash: string): string | null {
  if (pathname === '/protege') return 'protege';
  const name = hash.replace(/^#\/?/, '').split('/')[0] ?? '';
  return PRIVATE_VIEWS.includes(name) ? name : null;
}

export interface ModuleArea {
  key: string;
  label: string;
  group: string;
  detail: string;
  keywords: string;
}
export const moduleAreas: Record<string, readonly ModuleArea[]> = {
  Bolso: [
    {
      key: "home",
      label: "Início",
      group: "Dia a dia",
      detail: "Atalhos da sua rotina",
      keywords: "inicio",
    },
    {
      key: "transactions",
      label: "Lançamentos",
      group: "Dia a dia",
      detail: "Registrar e revisar gastos",
      keywords: "despesa receita gastos pagamento netflix spotify academia",
    },
    {
      key: "shopping",
      label: "Supermercado",
      group: "Dia a dia",
      detail: "Sua lista de compras",
      keywords: "mercado compras lista",
    },
    {
      key: "dashboard",
      label: "Resumo",
      group: "Acompanhamento",
      detail: "Entradas, saídas e categorias",
      keywords: "resumo saldo relatorio financeiro",
    },
    {
      key: "chat",
      label: "Conversa",
      group: "Acompanhamento",
      detail: "Analisar com seu assistente",
      keywords: "ia assistente chat",
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      group: "Ajustes",
      detail: "Conexão do seu número",
      keywords: "whatsapp qr conexao",
    },
    {
      key: "preferences",
      label: "Preferências",
      group: "Ajustes",
      detail: "Personalidade e lembretes",
      keywords: "preferencias notificacoes",
    },
    {
      key: "privacy",
      label: "Privacidade",
      group: "Ajustes",
      detail: "Controle dos seus dados",
      keywords: "dados privacidade",
    },
  ],
  Escala: [
    {
      key: "overview",
      label: "Visão geral",
      group: "Operação",
      detail: "Próximas decisões da equipe",
      keywords: "resumo visao geral",
    },
    {
      key: "planning",
      label: "Planejar escala",
      group: "Operação",
      detail: "Gerar e revisar o mês ou a semana",
      keywords: "planejar gerar escala",
    },
    {
      key: "results",
      label: "Minhas escalas",
      group: "Operação",
      detail: "Consultar horários e folgas das escalas salvas",
      keywords: "escala pronta resultado escala publicada proposta escala salva imprimir mês",
    },
    {
      key: "agenda",
      label: "Agenda",
      group: "Operação",
      detail: "Consultar o calendário",
      keywords: "agenda calendario",
    },
    {
      key: "shifts",
      label: "Turnos",
      group: "Operação",
      detail: "Revisar horários",
      keywords: "turnos horarios",
    },
    {
      key: "crm",
      label: "CRM da equipe",
      group: "Pessoas",
      detail: "Contatos e acompanhamento",
      keywords: "crm contato equipe",
    },
    {
      key: "employees",
      label: "Equipe",
      group: "Pessoas",
      detail: "Cadastro de colaboradores",
      keywords: "funcionarios colaboradores equipe",
    },
    {
      key: "requests",
      label: "Solicitações",
      group: "Pessoas",
      detail: "Trocas e pedidos pendentes",
      keywords: "solicitacoes trocas pedidos",
    },
    {
      key: "vacations",
      label: "Férias",
      group: "Pessoas",
      detail: "Aprovar períodos de descanso",
      keywords: "ferias afastamento descanso",
    },
    {
      key: "rules",
      label: "Jornada",
      group: "Controle",
      detail: "Limites e regras da unidade",
      keywords: "jornada regras",
    },
    {
      key: "conflicts",
      label: "Alertas",
      group: "Controle",
      detail: "Conflitos antes da publicação",
      keywords: "alertas conflitos",
    },
    {
      key: "versions",
      label: "Histórico",
      group: "Controle",
      detail: "Versões publicadas",
      keywords: "historico versoes",
    },
    {
      key: "fiscal",
      label: "Reforma tributária",
      group: "Orientação",
      detail: "Bônus da Escala: consulte o assistente sobre a reforma",
      keywords: "reforma tributaria fiscal ibs cbs imposto simples nacional contador",
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      group: "Controle",
      detail: "Conectar o canal da equipe",
      keywords: "whatsapp qr conexao",
    },
  ],
  Protege: [
    {
      key: "overview",
      label: "Visão geral",
      group: "Minha proteção",
      detail: "Panorama dos seus cuidados",
      keywords: "resumo visao",
    },
    {
      key: "scams",
      label: "Antigolpe",
      group: "Segurança",
      detail: "Reconhecer sinais de fraude",
      keywords: "golpes fraude pix seguranca",
    },
    {
      key: "family",
      label: "Protege Família",
      group: "Segurança",
      detail: "Contatos de confiança e Cheguei bem",
      keywords: "familia contato chegada cheguei bem",
    },
    {
      key: "digital",
      label: "Segurança digital",
      group: "Segurança",
      detail: "Tina Antigolpe e exposição de e-mail",
      keywords: "tina golpe vazamento email whatsapp",
    },
    {
      key: "emergency",
      label: "Emergência",
      group: "Segurança",
      detail: "Passos após um incidente",
      keywords: "emergencia roubo golpe incidente",
    },
    {
      key: "diagnosis",
      label: "Diagnóstico",
      group: "Segurança",
      detail: "Avaliar seus cuidados",
      keywords: "diagnostico perguntas risco",
    },
    {
      key: "recommendations",
      label: "Recomendações",
      group: "Segurança",
      detail: "Seu plano educativo",
      keywords: "recomendacoes plano",
    },
    {
      key: "assets",
      label: "Meus bens",
      group: "Patrimônio",
      detail: "Bens e documentos privados",
      keywords: "bens documentos cofre patrimonio",
    },
    {
      key: "central",
      label: "Central",
      group: "Patrimônio",
      detail: "Seguros, pagamentos e sinistros",
      keywords: "central seguros pagamentos sinistros",
    },
    {
      key: "central:policy",
      label: "Seguros",
      group: "Patrimônio",
      detail: "Apólices e coberturas",
      keywords: "seguro apolice cobertura",
    },
    {
      key: "central:payment",
      label: "Pagamentos",
      group: "Patrimônio",
      detail: "Vencimentos e comprovantes",
      keywords: "pagamento vencimento",
    },
    {
      key: "central:claim",
      label: "Sinistros",
      group: "Patrimônio",
      detail: "Acompanhar ocorrências",
      keywords: "sinistro ocorrencia",
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      group: "Ajustes",
      detail: "Preferências e canais de envio opt-in",
      keywords: "whatsapp simulacao",
    },
  ],
  NFSe: [
    {
      key: "start",
      label: "Começar",
      group: "Fiscal",
      detail: "CNPJ técnico, formalização e orientação para emitir nota",
      keywords: "atentai facil cnpj tecnico pfae cpf abrir criar autonomo diarista faxineira mei formalizacao",
    },
    {
      key: "issue",
      label: "Emitir NF",
      group: "Fiscal",
      detail: "Emitir NFS-e Nacional",
      keywords: "nf nfse nota fiscal emitir dps",
    },
    {
      key: "invoices",
      label: "Notas emitidas",
      group: "Fiscal",
      detail: "Histórico, DANFSe PDF e cancelamento",
      keywords: "notas emitidas danfse pdf cancelar xml",
    },
    {
      key: "config",
      label: "Fiscal e Certificado A1",
      group: "Ajustes",
      detail: "CNPJ, Simples Nacional e arquivo .pfx",
      keywords: "certificado a1 pfx cnpj simples nacional fiscal",
    },
    {
      key: "simulation",
      label: "Simulação WhatsApp",
      group: "Prévia",
      detail: "Testar emissão de NF pelo WhatsApp",
      keywords: "simulacao whatsapp nf previa",
    },
  ],
};
export function workspaceAreas(
  items: readonly WorkspaceDestination[],
  manager: boolean,
): WorkspaceDestination[] {
  return items.flatMap((item) => {
    const name =
      item.view === "bolso"
        ? "Bolso"
        : item.view === "scale"
          ? "Escala"
          : item.view === "nfse"
            ? "NFSe"
            : item.view === "protege"
              ? "Protege"
              : "";
    const areas = item.view === "scale" && !manager ? [] : (moduleAreas[name] ?? []);
    return [
      item,
      ...areas.map((area) => ({
        view: item.view,
        section: area.key,
        label: `${name === "NFSe" ? "Atentaí Fiscal" : name} · ${area.label}`,
        keywords: area.keywords,
      })),
    ];
  });
}

export function validSection(
  items: readonly { key: string }[],
  value: string | undefined,
  fallback: string,
): string {
  return value && items.some((item) => item.key === value) ? value : fallback;
}

