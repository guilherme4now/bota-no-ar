/**
 * Regras parametrizadas de transição da Escala 5x2 no Brasil.
 * Mantidas em estrutura parametrizada (nunca espalhadas como texto fixo) para permitir
 * atualização futura via banco de dados (`scale_legal_transition_rules`) ou configuração.
 */

export type TransitionAlertSeverity =
  | 'info'
  | 'attention'
  | 'operational_conflict'
  | 'legal_review'
  | 'publish_block';

export interface LegalTransitionRule {
  id: string;
  start_date: string | null; // YYYY-MM-DD (inclusive)
  end_date: string | null;   // YYYY-MM-DD (inclusive)
  reference_weekly_hours: number;
  reference_daily_minutes_5x2: number;
  stage_label: string;
  description: string;
  official_source: string;
  last_updated_at: string;
  rule_scope: 'geral' | 'coletiva' | 'especifica';
  alert_message: string;
  severity: TransitionAlertSeverity;
}

export const LEGAL_BASE_UPDATED_AT = '2026-11-28';

export const DEFAULT_TRANSITION_RULES: LegalTransitionRule[] = [
  {
    id: 'stage-pre-transition-44h',
    start_date: null,
    end_date: '2026-12-15',
    reference_weekly_hours: 44,
    reference_daily_minutes_5x2: 528, // 8h48
    stage_label: 'Referência anterior à 1ª etapa da transição',
    description:
      'Até 15/12/2026, 44h semanais representam a referência geral anterior à primeira etapa da transição. Jornadas de 42h ou 40h podem ser adotadas antecipadamente ou por condição mais favorável/CCT.',
    official_source: 'https://www.gov.br/trabalho-e-emprego/pt-br/noticias-e-conteudo/2026/novembro/governo-do-brasil-regulamenta-jornada-de-trabalho-na-escala-5x2',
    last_updated_at: LEGAL_BASE_UPDATED_AT,
    rule_scope: 'geral',
    alert_message: 'Referência geral de até 44h semanais vigente até 15/12/2026. Planeje a transição para 42h a partir de 16/12/2026.',
    severity: 'info',
  },
  {
    id: 'stage-intermediate-42h',
    start_date: '2026-12-16',
    end_date: '2027-12-15',
    reference_weekly_hours: 42,
    reference_daily_minutes_5x2: 504, // 8h24
    stage_label: 'Etapa intermediária da transição (42h)',
    description:
      'De 16/12/2026 a 15/12/2027, 42h semanais representam a referência geral da etapa intermediária. 40h podem ser adotadas antecipadamente.',
    official_source: 'https://www.gov.br/planalto/pt-br/acompanhe-o-planalto/noticias/2026/11/presidente-lula-assina-decreto-que-regulamenta-a-jornada-5x2',
    last_updated_at: LEGAL_BASE_UPDATED_AT,
    rule_scope: 'geral',
    alert_message: 'Para datas entre 16/12/2026 e 15/12/2027, 42h semanais é a referência geral da etapa intermediária.',
    severity: 'legal_review',
  },
  {
    id: 'stage-final-40h',
    start_date: '2027-12-16',
    end_date: null,
    reference_weekly_hours: 40,
    reference_daily_minutes_5x2: 480, // 8h00
    stage_label: 'Etapa final da transição (40h)',
    description:
      'A partir de 16/12/2027, 40h semanais representam a referência geral da etapa final da escala 5x2 sem redução salarial.',
    official_source: 'https://www.camara.leg.br/noticias/1311797-congresso-promulga-emenda-que-acaba-com-escala-6x1-e-estabelece-jornada-maxima-de-40-horas-semanais',
    last_updated_at: LEGAL_BASE_UPDATED_AT,
    rule_scope: 'geral',
    alert_message: 'A partir de 16/12/2027, 40h semanais é a referência geral da etapa final.',
    severity: 'legal_review',
  },
];

export function getTransitionRuleForDate(
  referenceDateIso: string,
  rules: LegalTransitionRule[] = DEFAULT_TRANSITION_RULES,
): LegalTransitionRule {
  const dateOnly = referenceDateIso.slice(0, 10);
  for (const rule of rules) {
    const afterStart = !rule.start_date || dateOnly >= rule.start_date;
    const beforeEnd = !rule.end_date || dateOnly <= rule.end_date;
    if (afterStart && beforeEnd) return rule;
  }
  return rules[rules.length - 1] ?? DEFAULT_TRANSITION_RULES[2]!;
}

export interface TransitionEvaluation {
  severity: TransitionAlertSeverity;
  classification:
    | 'Sem alerta aparente com os dados informados'
    | 'Atenção operacional'
    | 'Possível conflito de jornada'
    | 'Informação jurídica ou coletiva pendente'
    | 'Necessita validação profissional';
  referenceRule: LegalTransitionRule;
  message: string;
}

export function evaluateWeeklyHoursForDate(
  weeklyHours: number,
  referenceDateIso: string,
  rules: LegalTransitionRule[] = DEFAULT_TRANSITION_RULES,
): TransitionEvaluation {
  const ref = getTransitionRuleForDate(referenceDateIso, rules);

  if (weeklyHours > ref.reference_weekly_hours) {
    return {
      severity: 'legal_review',
      classification: 'Necessita validação profissional',
      referenceRule: ref,
      message: `Jornada planejada de ${weeklyHours}h/sem acima da referência geral de ${ref.reference_weekly_hours}h/sem (${ref.stage_label}). Preserve se for histórico ou regime especial, mas valide com RH/CCT.`,
    };
  }

  if (weeklyHours === 40 && ref.reference_weekly_hours > 40) {
    return {
      severity: 'info',
      classification: 'Sem alerta aparente com os dados informados',
      referenceRule: ref,
      message: `Jornada de 40h adotada antecipadamente ou condição mais favorável (referência geral atual: ${ref.reference_weekly_hours}h/sem).`,
    };
  }

  return {
    severity: 'info',
    classification: 'Sem alerta aparente com os dados informados',
    referenceRule: ref,
    message: `Alinhada à referência geral de ${ref.reference_weekly_hours}h/sem (${ref.stage_label}). Confirme sempre eventual regra específica em CCT.`,
  };
}
