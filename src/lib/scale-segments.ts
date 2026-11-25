/**
 * Módulo de inteligência de segmentos comerciais para Escala 5x2 e IA.
 * Fornece presets setoriais para padarias, restaurantes, supermercados, lojas, farmácias e outros.
 */

export interface SegmentPreset {
  id: string;
  name: string;
  icon: string;
  description: string;
  defaultOpening: string;
  defaultClosing: string;
  defaultOperatingDays: number[]; // 0=Segunda, 6=Domingo
  defaultHolidays: boolean;
  closesForLunch: boolean;
  defaultLunchStart?: string;
  defaultLunchEnd?: string;
  peakHours: {
    start: string;
    end: string;
    label: string;
  };
  sectors: string[];
  jobs: string[];
  suggestedShifts: {
    name: string;
    sector: string;
    start: string;
    end: string;
    pause: number; // minutos
  }[];
  cctGuidelines: {
    unionName: string;
    weeklyHours: number;
    dailyHours: number;
    sundayRotationRule: string;
    interjourneyRestHours: number;
    overtimeRateWeekday: number;
    overtimeRateSunday: number;
    nightShiftExtraRate: number;
  };
}

export const BUSINESS_SEGMENTS: Record<string, SegmentPreset> = {
  padaria: {
    id: 'padaria',
    name: 'Padaria / Confeitaria',
    icon: '🥖',
    description: 'Produção antecipada, alto fluxo matinal e vespertino, atendimento balcão e cafeteria.',
    defaultOpening: '06:00',
    defaultClosing: '21:30',
    defaultOperatingDays: [0, 1, 2, 3, 4, 5, 6],
    defaultHolidays: true,
    closesForLunch: false,
    peakHours: {
      start: '06:30',
      end: '09:30',
      label: 'Café da manhã e saída dos pães',
    },
    sectors: ['Cozinha / Produção', 'Balcão / Atendimento', 'Caixa', 'Limpeza / Copa'],
    jobs: ['Padeiro', 'Confeiteiro', 'Atendente de Balcão', 'Operador de Caixa', 'Auxiliar de Limpeza'],
    suggestedShifts: [
      { name: 'Produção Madrugada/Manhã', sector: 'Cozinha / Produção', start: '05:00', end: '13:48', pause: 60 },
      { name: 'Balcão Abertura', sector: 'Balcão / Atendimento', start: '06:00', end: '14:48', pause: 60 },
      { name: 'Balcão Tarde/Noite', sector: 'Balcão / Atendimento', start: '13:00', end: '21:48', pause: 60 },
      { name: 'Caixa Manhã', sector: 'Caixa', start: '06:00', end: '14:48', pause: 60 },
      { name: 'Caixa Tarde/Noite', sector: 'Caixa', start: '13:00', end: '21:48', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato da Indústria de Panificação e Confeitaria',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Revezamento quinzenal para mulheres e máximo a cada 3 semanas para homens.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  restaurante: {
    id: 'restaurante',
    name: 'Restaurante / Bar / Gastronomia',
    icon: '🍽️',
    description: 'Picos concentrados em almoço e jantar, preparação de cozinha e atendimento salão.',
    defaultOpening: '11:00',
    defaultClosing: '23:30',
    defaultOperatingDays: [1, 2, 3, 4, 5, 6], // Terça a domingo comum
    defaultHolidays: true,
    closesForLunch: false,
    peakHours: {
      start: '11:30',
      end: '14:30',
      label: 'Horário de Almoço',
    },
    sectors: ['Cozinha', 'Salão / Atendimento', 'Bar', 'Caixa', 'Limpeza'],
    jobs: ['Cozinheiro', 'Auxiliar de Cozinha', 'Garçom / Atendente', 'Bartender', 'Operador de Caixa'],
    suggestedShifts: [
      { name: 'Cozinha Almoço', sector: 'Cozinha', start: '09:00', end: '17:48', pause: 60 },
      { name: 'Cozinha Jantar', sector: 'Cozinha', start: '15:00', end: '23:48', pause: 60 },
      { name: 'Salão Almoço', sector: 'Salão / Atendimento', start: '10:30', end: '19:18', pause: 60 },
      { name: 'Salão Noite', sector: 'Salão / Atendimento', start: '15:30', end: '00:18', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato de Hotéis, Bares e Restaurantes (SINTHORESP/SindiRefeições)',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Folga coincidente no domingo ao menos 1 vez a cada 3 semanas.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  supermercado: {
    id: 'supermercado',
    name: 'Supermercado / Mercado',
    icon: '🛒',
    description: 'Alto volume de operação, caixas, reposição, setores especializados e pico no fim de tarde.',
    defaultOpening: '07:30',
    defaultClosing: '21:30',
    defaultOperatingDays: [0, 1, 2, 3, 4, 5, 6],
    defaultHolidays: true,
    closesForLunch: false,
    peakHours: {
      start: '17:00',
      end: '20:30',
      label: 'Fim do expediente e compras noturnas',
    },
    sectors: ['Frente de Caixa', 'Reposição / Estoque', 'Açougue / Frios', 'Padaria / Hortifrúti', 'Limpeza'],
    jobs: ['Operador de Caixa', 'Repositor de Mercadorias', 'Açougueiro', 'Balconista', 'Fiscal de Loja'],
    suggestedShifts: [
      { name: 'Caixa Manhã', sector: 'Frente de Caixa', start: '07:30', end: '16:18', pause: 60 },
      { name: 'Caixa Tarde/Fechamento', sector: 'Frente de Caixa', start: '13:00', end: '21:48', pause: 60 },
      { name: 'Reposição Manhã', sector: 'Reposição / Estoque', start: '07:00', end: '15:48', pause: 60 },
      { name: 'Reposição Tarde/Noite', sector: 'Reposição / Estoque', start: '13:00', end: '21:48', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato dos Comerciários / Supermercados',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Lei 10.101/2000: Folga no domingo a cada 3 semanas no comércio varejista.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 60,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  loja: {
    id: 'loja',
    name: 'Loja / Comércio Varejista',
    icon: '🛍️',
    description: 'Vendas consultivas, caixa e estoque com maior fluxo no meio da tarde e sábados.',
    defaultOpening: '09:00',
    defaultClosing: '19:00',
    defaultOperatingDays: [0, 1, 2, 3, 4, 5], // Seg a Sábado
    defaultHolidays: false,
    closesForLunch: false,
    peakHours: {
      start: '13:30',
      end: '18:00',
      label: 'Pico comercial da tarde',
    },
    sectors: ['Vendas', 'Caixa', 'Estoque'],
    jobs: ['Vendedor', 'Operador de Caixa', 'Assistente de Estoque'],
    suggestedShifts: [
      { name: 'Comercial Padrão', sector: 'Vendas', start: '09:00', end: '18:00', pause: 60 },
      { name: 'Fechamento Loja', sector: 'Vendas', start: '10:00', end: '19:00', pause: 60 },
      { name: 'Caixa Geral', sector: 'Caixa', start: '09:30', end: '18:30', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato dos Empregados no Comércio (SEC)',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Comércio varejista: folga domingo a cada 3 semanas.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  farmacia: {
    id: 'farmacia',
    name: 'Farmácia / Drogaria',
    icon: '💊',
    description: 'Exigência legal de farmacêutico responsável (CRF), balcão e caixas com horário estendido.',
    defaultOpening: '07:00',
    defaultClosing: '22:00',
    defaultOperatingDays: [0, 1, 2, 3, 4, 5, 6],
    defaultHolidays: true,
    closesForLunch: false,
    peakHours: {
      start: '17:00',
      end: '20:00',
      label: 'Saída do trabalho e procura de medicamentos',
    },
    sectors: ['Farmácia / CRF', 'Balcão de Medicamentos', 'Caixa', 'Perfumaria / Loja'],
    jobs: ['Farmacêutico', 'Balconista de Farmácia', 'Operador de Caixa'],
    suggestedShifts: [
      { name: 'Farmacêutico Manhã', sector: 'Farmácia / CRF', start: '07:00', end: '15:48', pause: 60 },
      { name: 'Farmacêutico Tarde/Noite', sector: 'Farmácia / CRF', start: '13:30', end: '22:18', pause: 60 },
      { name: 'Balcão Manhã', sector: 'Balcão de Medicamentos', start: '07:30', end: '16:18', pause: 60 },
      { name: 'Balcão Tarde', sector: 'Balcão de Medicamentos', start: '13:00', end: '21:48', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato dos Farmacêuticos e Empregados em Drogarias',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Escala 5x2 ou 6x1 com descanso dominical rotativo.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  mecanica: {
    id: 'mecanica',
    name: 'Oficina Mecânica / Auto Center',
    icon: '🔧',
    description: 'Recepção de veículos, diagnóstico técnico, execução de serviços e entrega no fim do dia.',
    defaultOpening: '08:00',
    defaultClosing: '18:00',
    defaultOperatingDays: [0, 1, 2, 3, 4], // Seg a Sex
    defaultHolidays: false,
    closesForLunch: true,
    defaultLunchStart: '12:00',
    defaultLunchEnd: '13:00',
    peakHours: {
      start: '08:00',
      end: '10:30',
      label: 'Entrada e entrega matinal de veículos',
    },
    sectors: ['Oficina / Mecânica', 'Recepção / Orçamento', 'Peças / Estoque'],
    jobs: ['Mecânico', 'Auxiliar de Mecânica', 'Consultor Técnico', 'Estoquista'],
    suggestedShifts: [
      { name: 'Oficina Padrão 5x2', sector: 'Oficina / Mecânica', start: '08:00', end: '17:48', pause: 60 },
      { name: 'Recepção Abertura', sector: 'Recepção / Orçamento', start: '07:45', end: '17:33', pause: 60 },
      { name: 'Peças / Apoio', sector: 'Peças / Estoque', start: '08:00', end: '17:48', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato da Indústria de Reparação de Veículos (SINDIREPA)',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Operação padrão de segunda a sexta-feira em regime 5x2.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  clinica: {
    id: 'clinica',
    name: 'Clínica / Consultório',
    icon: '🩺',
    description: 'Agendamento, recepção contínua, atendimento clínico e higienização de salas.',
    defaultOpening: '07:30',
    defaultClosing: '19:30',
    defaultOperatingDays: [0, 1, 2, 3, 4],
    defaultHolidays: false,
    closesForLunch: false,
    peakHours: {
      start: '08:30',
      end: '11:30',
      label: 'Pico de consultas e exames da manhã',
    },
    sectors: ['Recepção / Agendamento', 'Atendimento / Triagem', 'Administração'],
    jobs: ['Recepcionista', 'Técnico / Auxiliar', 'Coordenador de Clínica'],
    suggestedShifts: [
      { name: 'Recepção Manhã', sector: 'Recepção / Agendamento', start: '07:30', end: '16:18', pause: 60 },
      { name: 'Recepção Tarde', sector: 'Recepção / Agendamento', start: '10:30', end: '19:18', pause: 60 },
      { name: 'Triagem / Apoio', sector: 'Atendimento / Triagem', start: '08:00', end: '16:48', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato dos Empregados em Estabelecimentos de Serviços de Saúde',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Folga semanal preferencialmente aos domingos.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  salao: {
    id: 'salao',
    name: 'Salão de Beleza / Barbearia',
    icon: '✂️',
    description: 'Atendimento por agendamento, movimento intenso de quinta a sábado e recepção.',
    defaultOpening: '09:00',
    defaultClosing: '20:00',
    defaultOperatingDays: [1, 2, 3, 4, 5], // Terça a Sábado
    defaultHolidays: false,
    closesForLunch: false,
    peakHours: {
      start: '14:00',
      end: '19:00',
      label: 'Atendimentos de fim de tarde e sábados',
    },
    sectors: ['Atendimento / Cabelo', 'Recepção / Caixa', 'Estética / Unhas'],
    jobs: ['Cabeleireiro / Barbeiro', 'Manicure / Esteticista', 'Recepcionista'],
    suggestedShifts: [
      { name: 'Atendimento Abertura', sector: 'Atendimento / Cabelo', start: '09:00', end: '17:48', pause: 60 },
      { name: 'Atendimento Fechamento', sector: 'Atendimento / Cabelo', start: '11:00', end: '19:48', pause: 60 },
      { name: 'Recepção Geral', sector: 'Recepção / Caixa', start: '09:30', end: '18:18', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Sindicato dos Institutos de Beleza e Cabeleireiros',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Descanso semanal aos domingos e mais um dia na semana (5x2).',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },

  geral: {
    id: 'geral',
    name: 'Outro Segmento / Geral',
    icon: '🏢',
    description: 'Empresas de serviços, escritórios e estabelecimentos diversos.',
    defaultOpening: '08:00',
    defaultClosing: '18:00',
    defaultOperatingDays: [0, 1, 2, 3, 4], // Seg a Sex
    defaultHolidays: false,
    closesForLunch: true,
    defaultLunchStart: '12:00',
    defaultLunchEnd: '13:00',
    peakHours: {
      start: '09:00',
      end: '16:00',
      label: 'Horário comercial pleno',
    },
    sectors: ['Operacional', 'Atendimento', 'Apoio'],
    jobs: ['Colaborador', 'Assistente', 'Coordenador'],
    suggestedShifts: [
      { name: 'Comercial 5x2 (8h48)', sector: 'Operacional', start: '08:00', end: '17:48', pause: 60 },
      { name: 'Comercial 8h', sector: 'Atendimento', start: '08:30', end: '17:30', pause: 60 },
    ],
    cctGuidelines: {
      unionName: 'Convenção Coletiva Geral / CLT',
      weeklyHours: 44,
      dailyHours: 8.8,
      sundayRotationRule: 'Repouso semanal remunerado preferencialmente aos domingos.',
      interjourneyRestHours: 11,
      overtimeRateWeekday: 50,
      overtimeRateSunday: 100,
      nightShiftExtraRate: 20,
    },
  },
};

/**
 * Retorna o preset do segmento ou o genérico caso não encontrado.
 */
export function getSegmentPreset(segmentId: string): SegmentPreset {
  const normalized = (segmentId || '').toLowerCase().trim();
  return BUSINESS_SEGMENTS[normalized] ?? BUSINESS_SEGMENTS['geral']!;
}
