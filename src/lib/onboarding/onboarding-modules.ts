/**
 * Arquitetura modular e orientada a configuração para Onboarding da Atentai.
 * Para adicionar um 4º ou 5º módulo no futuro, basta registrar uma nova entrada em
 * ONBOARDING_MODULES — sem duplicar nenhuma tela ou fluxo.
 */

export type OnboardingModuleKey = 'wallet' | 'scale' | 'protege';
export type OnboardingMode = 'guided' | 'quick';

export interface AgentIdentityConfig {
  name: string;
  role: string;
  initials: string;
}

export interface OnboardingSegmentPreset {
  id: string;
  label: string;
  exampleRoutine: string;
  exampleWhatsappReply: string;
}

export interface OnboardingModuleConfig {
  key: OnboardingModuleKey;
  title: string;
  shortName: string;
  estimatedMinutes: string;
  benefitHeadline: string;
  welcomeCopy: string;
  onboardingAgent: AgentIdentityConfig;
  whatsappAgent: AgentIdentityConfig;
  doesList: string[];
  doesNotList: string[];
  dailyUsageSummary: string;
  segments: OnboardingSegmentPreset[];
  essentialPromptLabel: string;
  essentialOptions: Array<{ value: string; label: string; tag: 'Recomendado' | 'Obrigatório' | 'Opcional'; hint: string }>;
  legalOrPrivacyNote: string;
  whatsappSupported: boolean;
  whatsappWhy: string;
  whatsappPermissions: string;
  whatsappActivationMessage: (userName: string, companyName: string) => string;
  postActivationChecklist: Array<{ id: string; label: string; targetSection: string }>;
}

export const DEFAULT_ALINE_AGENT: AgentIdentityConfig = {
  name: 'Tina',
  role: 'Agente de Implantação e Suporte da Atentai',
  initials: 'TI',
};

export const DEFAULT_MICHEL_AGENT: AgentIdentityConfig = {
  name: 'Michel',
  role: 'Agente Atentai no WhatsApp',
  initials: 'MI',
};

export const ONBOARDING_MODULES: Record<OnboardingModuleKey, OnboardingModuleConfig> = {
  wallet: {
    key: 'wallet',
    title: 'Atentai no Bolso',
    shortName: 'Bolso',
    estimatedMinutes: '2 a 3 minutos',
    benefitHeadline: 'Controle seus gastos, descubra onde o dinheiro escapa no volume e organize sua reserva pelo celular.',
    welcomeCopy:
      'Você está no Atentai no Bolso. Ao final desta configuração rápida, seu consultor financeiro já estará pronto para registrar gastos, dar dicas de investimento e acompanhar você pelo WhatsApp.',
    onboardingAgent: DEFAULT_ALINE_AGENT,
    whatsappAgent: DEFAULT_MICHEL_AGENT,
    doesList: [
      'Registra gastos e receitas por texto, áudio ou CSV com confirmação antes de salvar.',
      'Mostra onde o dinheiro está escapando no volume e ajuda a montar sua reserva de emergência.',
      'Envia resumos e alertas no WhatsApp sem precisar abrir planilhas.',
    ],
    doesNotList: [
      'Não acessa sua conta bancária nem faz transferências ou pagamentos sozinho.',
      'Não promete rentabilidade garantida em investimentos.',
    ],
    dailyUsageSummary: 'No dia a dia, você manda "Gastei R$ 45 no mercado" ou pergunta "Como está meu mês?" no painel ou no WhatsApp.',
    segments: [
      {
        id: 'pessoal',
        label: 'Finanças Pessoais / Família',
        exampleRoutine: 'Gastos de mercado, moradia, assinaturas e meta de reserva de 6 meses.',
        exampleWhatsappReply: 'E aí! Registrei R$ 84,50 em Mercado. Este mês seus gastos picados somam R$ 410 — bora segurar esse volume para investir?',
      },
      {
        id: 'autonomo',
        label: 'Autônomo / MEI',
        exampleRoutine: 'Separar entradas variáveis dos gastos fixos e guardar imposto + reserva.',
        exampleWhatsappReply: 'Boa! Entrou R$ 1.200 de serviço hoje. Quer separar 20% para sua reserva de emergência?',
      },
      {
        id: 'empresario',
        label: 'Empresário(a)',
        exampleRoutine: 'Controlar retiradas pessoais sem misturar com o caixa da empresa.',
        exampleWhatsappReply: 'Tudo certo! Seu orçamento pessoal está em 62% do limite do mês. Quer ver o resumo por categoria?',
      },
    ],
    essentialPromptLabel: 'Qual é o seu objetivo principal no Bolso agora?',
    essentialOptions: [
      { value: 'controlar_gastos', label: 'Parar de perder dinheiro nos gastos do dia a dia', tag: 'Recomendado', hint: 'Foco em alertas de volume e orçamento mensal' },
      { value: 'montar_reserva', label: 'Montar minha reserva de emergência (3 a 6 meses)', tag: 'Opcional', hint: 'Foco em sobra mensal e liquidez diária' },
      { value: 'investir_melhor', label: 'Aprender a investir melhor minha sobra mensal', tag: 'Opcional', hint: 'Dicas educativas de Tesouro, CDB e diversificação' },
    ],
    legalOrPrivacyNote: 'Seus dados financeiros pessoais são privados e nunca ficam visíveis para outros membros da empresa.',
    whatsappSupported: true,
    whatsappWhy: 'Para você lançar gastos em 5 segundos por texto ou áudio e receber alertas de orçamento sem abrir outro app.',
    whatsappPermissions: 'Usamos apenas a conexão autorizada por QR Code para trocar mensagens com você — sem acesso a senhas bancárias.',
    whatsappActivationMessage: (userName) =>
      `Olá${userName ? `, ${userName}` : ''}! Tudo bem? Eu sou o Michel, seu agente da Atentai no WhatsApp. Sua configuração inicial do Atentai no Bolso foi concluída. Quando precisar lançar um gasto ou pedir um conselho, é só me chamar!`,
    postActivationChecklist: [
      { id: 'first_entry', label: 'Registrar seu 1º lançamento ou importar CSV', targetSection: 'transactions' },
      { id: 'check_dashboard', label: 'Conferir seu resumo e reserva de emergência', targetSection: 'dashboard' },
      { id: 'connect_wa', label: 'Conectar seu WhatsApp pelo QR Code', targetSection: 'whatsapp' },
    ],
  },

  scale: {
    key: 'scale',
    title: 'Atentai Escala 5x2',
    shortName: 'Escala 5x2',
    estimatedMinutes: '3 a 5 minutos',
    benefitHeadline: 'Organize turnos, folgas e a transição da escala 5x2 (44h → 42h → 40h) com alertas claros e WhatsApp da equipe.',
    welcomeCopy:
      'Você está no Atentai Escala 5x2. Ao final desta configuração, sua estrutura de turnos e folgas estará organizada e você poderá acompanhar tudo pelo painel e pelo WhatsApp — sem precisar entender de planilhas.',
    onboardingAgent: DEFAULT_ALINE_AGENT,
    whatsappAgent: DEFAULT_MICHEL_AGENT,
    doesList: [
      'Monta escalas 5x2 semanais e mensais com 5 dias de trabalho e 2 de descanso.',
      'Alerta sobre cobertura mínima, descanso de 11h, virada de meia-noite e etapas de transição (44h / 42h / 40h).',
      'Permite publicar a escala, exportar em PDF/Excel e avisar a equipe no WhatsApp.',
    ],
    doesNotList: [
      'Não substitui advogado trabalhista, contador ou validação da Convenção Coletiva (CCT).',
      'Não altera escala publicada nem aprova trocas sem sua confirmação explícita.',
    ],
    dailyUsageSummary: 'No dia a dia, você acompanha folgas, aprova trocas e pede ajustes direto pelo chat ou pelo WhatsApp.',
    segments: [
      {
        id: 'padaria',
        label: 'Padaria / Confeitaria',
        exampleRoutine: 'Produção madrugada/manhã, balcão manhã e tarde, pico no café da manhã e rodízio de domingos.',
        exampleWhatsappReply: 'Escala 5x2 da Padaria pronta! Cobertura reforçada das 07h às 10h e rodízio justo de domingos aplicado.',
      },
      {
        id: 'restaurante',
        label: 'Restaurante / Bar / Café',
        exampleRoutine: 'Cozinha e salão em turnos almoço/jantar, horários diferenciados em domingos e feriados.',
        exampleWhatsappReply: 'Tudo organizado! 2 pessoas no salão no almoço e 3 no jantar, com descanso mínimo de 11h validado.',
      },
      {
        id: 'comercio',
        label: 'Comércio / Loja / Mercado',
        exampleRoutine: 'Caixa, atendimento e estoque com cobertura de sábado/domingo conforme CCT do comércio.',
        exampleWhatsappReply: 'Escala 5x2 gerada! Alerta preventivo: confira a cláusula de feriados da CCT do comércio antes de publicar.',
      },
      {
        id: 'servicos',
        label: 'Clínica / Serviços / Escritório',
        exampleRoutine: 'Atendimento segunda a sexta ou sábado alternado, com 2 folgas fixas ou rotativas.',
        exampleWhatsappReply: 'Escala organizada com 0 conflitos de jornada e cobertura mínima garantida em todos os turnos.',
      },
    ],
    essentialPromptLabel: 'Qual carga horária semanal você quer usar como referência inicial?',
    essentialOptions: [
      { value: '5x2_8h24', label: '42h semanais (8h24/dia · Etapa 16/12/2026 a 15/12/2027)', tag: 'Recomendado', hint: 'Referência padrão da transição atual' },
      { value: '5x2_8h', label: '40h semanais (8h/dia · Etapa final / adoção antecipada)', tag: 'Opcional', hint: 'Referência final a partir de 16/12/2027 ou condição mais favorável' },
    ],
    legalOrPrivacyNote: 'Aviso importante: 5x2 significa 5 dias de trabalho e 2 de descanso. A carga semanal (44h, 42h ou 40h) e regras de domingos/feriados devem ser sempre validadas com seu contador, RH ou Convenção Coletiva.',
    whatsappSupported: true,
    whatsappWhy: 'Para sua equipe consultar os próprios turnos publicados e você receber alertas e pedidos de troca no celular.',
    whatsappPermissions: 'Cada funcionário consulta apenas os próprios turnos publicados; notas privadas de gestão nunca são exibidas.',
    whatsappActivationMessage: (userName, companyName) =>
      `Olá${userName ? `, ${userName}` : ''}! Tudo bem? Eu sou o Michel, seu agente da Atentai no WhatsApp. A configuração inicial do Escala 5x2${companyName ? ` (${companyName})` : ''} foi concluída. Quando precisar ajustar turnos ou folgas, é só me chamar!`,
    postActivationChecklist: [
      { id: 'setup_shifts', label: 'Revisar turnos e cobertura na Configuração', targetSection: 'planning' },
      { id: 'add_team', label: 'Cadastrar ou importar equipe no CRM', targetSection: 'crm' },
      { id: 'connect_wa', label: 'Conectar WhatsApp da equipe (QR Code)', targetSection: 'whatsapp' },
    ],
  },

  protege: {
    key: 'protege',
    title: 'Atentai Protege',
    shortName: 'Protege',
    estimatedMinutes: '2 minutos',
    benefitHeadline: 'Organize seu patrimônio, documentos e prevenção contra golpes em uma área pessoal com acesso restrito.',
    welcomeCopy:
      'Você está no Atentai Protege. Vamos configurar sua área privada com calma e transparência — solicitando apenas o mínimo necessário para orientar sua proteção patrimonial e prevenção contra golpes.',
    onboardingAgent: DEFAULT_ALINE_AGENT,
    whatsappAgent: DEFAULT_MICHEL_AGENT,
    doesList: [
      'Avalia pontos de atenção em um diagnóstico simples de proteção patrimonial.',
      'Organiza bens, seguros e documentos importantes em uma área pessoal isolada da empresa.',
      'Oferece guias práticos antigolpe e plano de ação para emergências.',
    ],
    doesNotList: [
      'Não substitui seguro oficial, consultoria jurídica nem garante bloqueio automático de golpes.',
      'Não compartilha seus bens ou documentos pessoais com administradores da sua empresa.',
    ],
    dailyUsageSummary: 'Você mantém seu inventário e documentos seguros, consulta guias antigolpe e acompanha recomendações práticas.',
    segments: [
      {
        id: 'familia',
        label: 'Proteção Pessoal e Familiar',
        exampleRoutine: 'Checklist de documentos, seguros de casa/carro e proteção contra golpes no celular.',
        exampleWhatsappReply: 'Diagnóstico concluído! Seus 3 próximos passos prioritários já estão organizados no painel.',
      },
      {
        id: 'patrimonio',
        label: 'Patrimônio e Documentos',
        exampleRoutine: 'Centralizar apólices, imóveis, veículos e contatos de emergência em local privado.',
        exampleWhatsappReply: 'Cofre privado pronto! Somente você tem acesso aos bens e documentos cadastrados.',
      },
    ],
    essentialPromptLabel: 'Qual é sua prioridade de proteção hoje?',
    essentialOptions: [
      { value: 'diagnostico', label: 'Fazer o diagnóstico rápido de vulnerabilidades', tag: 'Recomendado', hint: '12 perguntas objetivas com plano de ação imediato' },
      { value: 'antigolpe', label: 'Guias práticos contra golpes digitais e Pix', tag: 'Opcional', hint: 'Checklists de prevenção e emergência' },
      { value: 'cofre', label: 'Organizar meus bens, seguros e documentos', tag: 'Opcional', hint: 'Inventário privado com controle total' },
    ],
    legalOrPrivacyNote: 'Privacidade em primeiro lugar: você decide o que cadastrar. A Central permite exportar registros; o diagnóstico, bens e arquivos podem ser excluídos separadamente. Administradores da empresa não recebem acesso pela organização.',
    whatsappSupported: false,
    whatsappWhy: 'A integração oficial do WhatsApp do Protege ainda não está configurada. Você pode explorar a simulação; ela não envia nem recebe mensagens reais.',
    whatsappPermissions: 'Nenhuma mensagem real será enviada sem sua autorização explícita quando o canal oficial for ativado.',
    whatsappActivationMessage: (userName) =>
      `Olá${userName ? `, ${userName}` : ''}! Eu sou o Michel da Atentai. Assim que o canal oficial do Protege for ativado, acompanharei seus alertas preventivos por aqui.`,
    postActivationChecklist: [
      { id: 'run_diagnosis', label: 'Fazer seu diagnóstico de proteção', targetSection: 'diagnosis' },
      { id: 'add_asset', label: 'Cadastrar seu 1º bem ou seguro', targetSection: 'assets' },
      { id: 'check_scams', label: 'Conferir guia antigolpe e emergências', targetSection: 'scams' },
    ],
  },
};

export interface OnboardingProgressState {
  version: number;
  moduleKey: OnboardingModuleKey;
  mode: OnboardingMode;
  step: number; // 0..6
  completed: boolean;
  paused: boolean;
  whatsappDeferred: boolean;
  answers: {
    userName: string;
    companyName: string;
    segmentId: string;
    customSegment: string;
    teamSize: string;
    essentialChoice: string;
    essentialChoiceExplicit?: boolean;
    privacyConsent: boolean;
  };
  updatedAt: string;
}

const STORAGE_VERSION = 2;

export function onboardingStorageKey(userId: string, moduleKey: OnboardingModuleKey, companyId?: string): string {
  return `atentai:onboarding:v${STORAGE_VERSION}:${userId || 'guest'}:${moduleKey}${moduleKey === 'scale' && companyId ? ':' + companyId : ''}`;
}

export function loadOnboardingProgress(
  userId: string,
  moduleKey: OnboardingModuleKey,
  defaults?: { userName?: string; companyName?: string; companyId?: string | undefined },
): OnboardingProgressState {
  const cfg = ONBOARDING_MODULES[moduleKey];
  const fallback: OnboardingProgressState = {
    version: STORAGE_VERSION,
    moduleKey,
    mode: 'guided',
    step: 0,
    completed: false,
    paused: false,
    whatsappDeferred: false,
    answers: {
      userName: defaults?.userName || '',
      companyName: defaults?.companyName || '',
      segmentId: cfg.segments[0]?.id || '',
      customSegment: '',
      teamSize: '5 a 15 pessoas',
      essentialChoice: cfg.essentialOptions[0]?.value || '',
      privacyConsent: moduleKey !== 'protege',
    },
    updatedAt: new Date().toISOString(),
  };

  try {
    const raw = localStorage.getItem(onboardingStorageKey(userId, moduleKey, defaults?.companyId));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<OnboardingProgressState>;
    if (parsed.version !== STORAGE_VERSION) return fallback;
    return {
      ...fallback,
      ...parsed,
      answers: { ...fallback.answers, ...(parsed.answers || {}), ...(moduleKey === 'scale' && (!parsed.answers?.essentialChoiceExplicit || !cfg.essentialOptions.some(o => o.value === parsed.answers?.essentialChoice)) ? { essentialChoice: fallback.answers.essentialChoice, essentialChoiceExplicit: false } : {}) },
    };
  } catch {
    return fallback;
  }
}

export function saveOnboardingProgress(userId: string, state: OnboardingProgressState, companyId?: string): void {
  try {
    const next = { ...state, updatedAt: new Date().toISOString() };
    localStorage.setItem(onboardingStorageKey(userId, state.moduleKey, companyId), JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

export function trackOnboardingEvent(
  eventName:
    | 'onboarding_started'
    | 'onboarding_mode_selected'
    | 'onboarding_step_viewed'
    | 'onboarding_paused'
    | 'onboarding_whatsapp_deferred'
    | 'onboarding_completed',
  payload: { moduleKey: OnboardingModuleKey; step?: number; mode?: OnboardingMode },
): void {
  try {
    const key = 'atentai:onboarding:metrics';
    const current = JSON.parse(localStorage.getItem(key) || '[]');
    const next = [...(Array.isArray(current) ? current.slice(-49) : []), { eventName, ...payload, at: new Date().toISOString() }];
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // non-blocking telemetry
  }
}

export function readLatestScaleOnboardingSeed(companyId?: string, userId?: string): {
  segmentId: string;
  dailyMinutes: number;
  weeklyMinutes: number;
} | null {
  try {
    if (!companyId || !userId) return null;
    const raw = localStorage.getItem(onboardingStorageKey(userId, 'scale', companyId));
    if (!raw) return null;
    const latest = JSON.parse(raw) as OnboardingProgressState;
    if (latest.version !== STORAGE_VERSION || !latest.completed || latest.moduleKey !== 'scale') return null;
    const segMap: Record<string, string> = {
      padaria: 'padaria',
      restaurante: 'restaurante',
      comercio: 'supermercado',
      servicos: 'geral',
    };
    const hoursMap: Record<string, { dailyMinutes: number; weeklyMinutes: number }> = {
      '5x2_8h24': { dailyMinutes: 504, weeklyMinutes: 2520 },
      '5x2_8h': { dailyMinutes: 480, weeklyMinutes: 2400 },
    };
    const h = (latest.answers.essentialChoiceExplicit ? hoursMap[latest.answers.essentialChoice] : undefined) ?? hoursMap['5x2_8h24']!;
    return {
      segmentId: segMap[latest.answers.segmentId] || 'geral',
      dailyMinutes: h.dailyMinutes,
      weeklyMinutes: h.weeklyMinutes,
    };
  } catch {
    return null;
  }
}

