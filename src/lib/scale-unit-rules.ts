import { z } from 'zod';
import { formatInTimeZone } from 'date-fns-tz';
import { addDays, format, parseISO } from 'date-fns';
import {
  auditScale5x2Schedule,
  evaluateMonthlySundaysMen,
  scale5x2ConfigSchema,
  validateScale5x2Config,
} from './scale-5x2-rules';

/**
 * Regras estruturadas de uma unidade (modelo "5x2 com regras de DP").
 * Dias da semana: 0 = segunda … 6 = domingo (mesma convenção do restante do módulo Escala).
 * Guardadas dentro de `answers.unit_rules`; não exigem migração de banco.
 */
const uuid = z.string().uuid();
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const weekdays = z.array(z.number().int().min(0).max(6)).max(7);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** Resultado de uma regra: bloqueio impede publicar; alerta legal exige validação da contadora; aviso operacional é só preferência. */
export const RULE_SEVERITIES = ['block', 'legal', 'operational'] as const;
export type RuleSeverity = (typeof RULE_SEVERITIES)[number];
/** Hierarquia: lei > convenção coletiva > contrato/cargo > política interna > preferência de escala. */
export const RULE_SOURCES = ['lei', 'convencao', 'contrato', 'politica', 'preferencia'] as const;
export type RuleSource = (typeof RULE_SOURCES)[number];
/** Metadados comuns a toda regra cadastrada, incluindo vigência (datas inclusivas, yyyy-MM-dd). */
const meta = {
  severity: z.enum(RULE_SEVERITIES).default('block'),
  source: z.enum(RULE_SOURCES).default('politica'),
  valid_from: isoDate.optional(),
  valid_until: isoDate.optional(),
};

export const unitRulesSchema = z.object({
  /** Grupos em que ninguém pode folgar no mesmo dia (ex.: Alcione e Ouvander – manutenção da piscina). */
  never_off_together: z.array(z.object({ name: z.string().trim().max(80).default(''), ...meta, employee_ids: z.array(uuid).min(2).max(20) })).max(30).default([]),
  /** Quantidade mínima de pessoas do grupo trabalhando por dia (ex.: limpeza com no mínimo 2 de 3). */
  min_present: z.array(z.object({ name: z.string().trim().max(80).default(''), ...meta, employee_ids: z.array(uuid).min(1).max(40), minimum: z.number().int().min(1).max(40) })).max(30).default([]),
  /** Dupla de revezamento: quando um folga, o outro precisa cobrir a janela (ex.: portaria 18:00–05:00). */
  cover_for: z.array(z.object({ name: z.string().trim().max(80).default(''), ...meta, employee_ids: z.tuple([uuid, uuid]), cover_start: hhmm, cover_end: hhmm })).max(30).default([]),
  /** Folgas preferenciais por colaborador (ex.: sauna → segunda e sexta). São desejo, não obrigação. */
  preferred_off_days: z.record(uuid, weekdays).default({}),
  /** Sexo do colaborador, usado só para a regra de domingos (CLT art. 386 para mulheres). */
  sex: z.record(uuid, z.enum(['M', 'F'])).default({}),
  /** Domingos de folga: mulheres a cada N dias; homens ao menos X domingos no mês. */
  sunday_off: z.object({ women_every_days: z.number().int().min(7).max(30).default(15), men_per_month: z.number().int().min(0).max(5).default(1) }).default({}),
  /** Descanso mínimo entre jornadas desta unidade (CLT art. 66 = 11 h; unidade pode exigir mais). */
  min_interjourney_hours: z.number().min(11).max(24).optional(),
  /** Hora extra: 'banco_de_horas' e 'pagamento' geram alerta legal; 'proibido' bloqueia. `max_daily_extra_minutes` limita o excesso diário (CLT: 120). */
  overtime: z.object({ policy: z.enum(['banco_de_horas', 'pagamento', 'proibido']).default('banco_de_horas'), max_daily_extra_minutes: z.number().int().min(0).max(240).default(120) }).default({}),
  /** Trabalho em feriado (datas especiais não fechadas): compensação, pagamento em dobro ou proibido. */
  holiday_policy: z.enum(['folga_compensatoria', 'pagamento_dobro', 'proibido']).default('folga_compensatoria'),
  /** Avisar sobre adicional noturno (22h–05h, hora reduzida de 52min30s) nos turnos que invadem a janela. */
  night_notice: z.boolean().default(true),
  /** Jornada por vigência (ex.: 8h48 até 15/12/2026; 8h24 depois). Mantém o histórico sem apagar regras antigas. */
  work_periods: z.array(z.object({ valid_from: isoDate, valid_until: isoDate.optional(), daily_minutes: z.number().int().min(60).max(720), weekly_minutes: z.number().int().min(60).max(3600), source: z.enum(RULE_SOURCES).default('lei') })).max(20).default([]),
  /** Parâmetros centralizados da escala 5x2 (jornada 42h/8h24, adicional noturno, domingos homens, interjornada 12h, portaria e vigência). */
  scale_5x2: scale5x2ConfigSchema.optional(),
});
export type UnitRules = z.infer<typeof unitRulesSchema>;

export interface RuleAssignment { employee_id: string; date: string; starts_at: string; ends_at: string; break_minutes?: number }
export interface RuleFinding { severity: RuleSeverity; source: RuleSource; message: string; category?: "adicional_noturno" }

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const label = (names: Map<string, string>, id: string) => names.get(id) || 'Colaborador';
const inForce = (m: { valid_from?: string | undefined; valid_until?: string | undefined }, date: string) => (!m.valid_from || m.valid_from <= date) && (!m.valid_until || m.valid_until >= date);

/** Verdadeiro se o turno atribuído cobre inteira a janela HH:mm–HH:mm (aceita virada de dia). */
export function assignmentCovers(x: { starts_at: string; ends_at: string }, start: string, end: string, timezone: string): boolean {
  const cs = toMin(start); let ce = toMin(end); if (ce <= cs) ce += 1440;
  const s = toMin(formatInTimeZone(x.starts_at, timezone, 'HH:mm'));
  let e = toMin(formatInTimeZone(x.ends_at, timezone, 'HH:mm')); if (e <= s) e += 1440;
  return s <= cs && e >= ce;
}

/** Minutos trabalhados dentro da janela noturna urbana (22h–05h), no fuso da unidade, sem descontar pausa. */
export function nightMinutes(x: { starts_at: string; ends_at: string }, timezone: string): number {
  const s = toMin(formatInTimeZone(x.starts_at, timezone, 'HH:mm'));
  let e = toMin(formatInTimeZone(x.ends_at, timezone, 'HH:mm')); if (e <= s) e += 1440;
  let total = 0;
  for (const [a, b] of [[0, 300], [1320, 1740], [2760, 3180]] as const) total += Math.max(0, Math.min(e, b) - Math.max(s, a));
  return total;
}

/** Jornada em vigor numa data (última vigência cadastrada que cobre o dia). */
export function workRuleOn(rules: UnitRules | undefined, date: string) {
  return rules?.work_periods.filter((p) => inForce(p, date)).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0];
}

/** Valida uma semana (segunda a domingo) contra as regras vigentes da unidade, classificando por gravidade. */
export function unitRuleFindings(assignments: RuleAssignment[], dates: string[], rules: UnitRules | undefined, names: Map<string, string>, timezone: string, operatingDays?: number[], holidays: string[] = []): RuleFinding[] {
  if (!rules) return [];
  const out: RuleFinding[] = [];
  const add = (severity: RuleSeverity, source: RuleSource, message: string, category?: RuleFinding["category"]) => out.push({ severity, source, message, ...(category ? {category} : {}) });
  const worked = (id: string, date: string) => assignments.some((a) => a.employee_id === id && a.date === date);
  const active = (i: number) => !operatingDays || operatingDays.includes(i);
  dates.forEach((date, i) => {
    if (!active(i)) return;
    for (const g of rules.never_off_together.filter((x) => inForce(x, date))) {
      if (g.employee_ids.every((id) => !worked(id, date))) add(g.severity, g.source, `${date}: ${g.name || g.employee_ids.map((id) => label(names, id)).join(' e ')} folgaram juntos; é preciso ao menos um presente.`);
    }
    for (const g of rules.min_present.filter((x) => inForce(x, date))) {
      const n = g.employee_ids.filter((id) => worked(id, date)).length;
      if (n < g.minimum) add(g.severity, g.source, `${date}: ${g.name || 'Grupo'} com ${n} presente(s); mínimo ${g.minimum}.`);
    }
    for (const g of rules.cover_for.filter((x) => inForce(x, date))) {
      const [a, b] = g.employee_ids;
      const wa = worked(a, date), wb = worked(b, date);
      if (!wa && !wb) { add(g.severity, g.source, `${date}: ${g.name || 'Dupla'} sem ninguém para cobrir ${g.cover_start}–${g.cover_end}.`); continue; }
      if (wa && wb) continue;
      const who = wa ? a : b;
      const cs = toMin(g.cover_start); let ce = toMin(g.cover_end); if (ce <= cs) ce += 1440;
      const ok = assignments.filter((x) => x.employee_id === who && x.date === date).some((x) => {
        const s = toMin(formatInTimeZone(x.starts_at, timezone, 'HH:mm'));
        let e = toMin(formatInTimeZone(x.ends_at, timezone, 'HH:mm')); if (e <= s) e += 1440;
        return s <= cs && e >= ce;
      });
      if (!ok) add(g.severity, g.source, `${date}: ${label(names, who)} deve cobrir ${g.cover_start}–${g.cover_end} na folga do parceiro.`);
    }
    const period = workRuleOn(rules, date);
    if (period) for (const a of assignments.filter((x) => x.date === date)) {
      const net = Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000) - (a.break_minutes || 0);
      const extra = net - period.daily_minutes;
      if (extra > 0) {
        if (rules.overtime.policy === 'proibido' || extra > rules.overtime.max_daily_extra_minutes) add('block', period.source, `${date}: ${label(names, a.employee_id)} excede a jornada vigente em ${extra} min (${rules.overtime.policy === 'proibido' ? 'hora extra proibida na unidade' : `limite de ${rules.overtime.max_daily_extra_minutes} min`}).`);
        else add('legal', period.source, `${date}: ${label(names, a.employee_id)} com ${extra} min além da jornada vigente (${period.daily_minutes} min); tratar como ${rules.overtime.policy === 'pagamento' ? 'hora extra paga' : 'banco de horas'} — validar com a contadora.`);
      }
    }
    if (holidays.includes(date)) for (const a of assignments.filter((x) => x.date === date)) {
      add(rules.holiday_policy === 'proibido' ? 'block' : 'legal', 'lei', `${date}: ${label(names, a.employee_id)} escalado em feriado (${rules.holiday_policy === 'proibido' ? 'proibido na unidade' : rules.holiday_policy === 'pagamento_dobro' ? 'pagar em dobro' : 'conceder folga compensatória'}).`);
    }
    if (rules.night_notice && !rules.scale_5x2) for (const a of assignments.filter((x) => x.date === date)) {
      const n = nightMinutes(a, timezone);
      if (n > 0) add('legal', 'lei', `${date}: ${label(names, a.employee_id)} trabalha ${n} min entre 22h e 05h; incide adicional noturno e hora reduzida (52min30s). Validar com a contadora.`, "adicional_noturno");
    }
  });
  if (rules.min_interjourney_hours && !rules.scale_5x2) {
    const byEmp = new Map<string, RuleAssignment[]>();
    for (const a of assignments) byEmp.set(a.employee_id, [...(byEmp.get(a.employee_id) || []), a]);
    for (const [id, rows] of byEmp) {
      rows.sort((x, y) => x.starts_at.localeCompare(y.starts_at));
      for (let i = 1; i < rows.length; i++) {
        const prev = rows[i - 1], cur = rows[i];
        if (prev && cur && (Date.parse(cur.starts_at) - Date.parse(prev.ends_at)) / 3600000 < rules.min_interjourney_hours)
          add('block', 'politica', `${label(names, id)}: descanso entre jornadas menor que ${rules.min_interjourney_hours} h em ${cur.date}.`);
      }
    }
  }
  if (rules.scale_5x2) {
    const audit5x2 = auditScale5x2Schedule(assignments, dates, rules.scale_5x2, names, timezone, rules.sex);
    for (const f of audit5x2.findings) add(f.severity, f.source, f.message, f.category === "adicional_noturno" ? f.category : undefined);
  }
  for (const [id, pref] of Object.entries(rules.preferred_off_days)) {
    if (!pref.length || !assignments.some((a) => a.employee_id === id)) continue;
    if (!pref.some((d) => dates[d] && !worked(id, dates[d]!))) add('operational', 'preferencia', `${label(names, id)}: nenhuma folga preferencial foi atendida nesta semana.`);
  }
  return out;
}

/** Compatível com o revisor semanal: só os bloqueios impedem a publicação. */
export function unitRuleIssues(assignments: RuleAssignment[], dates: string[], rules: UnitRules | undefined, names: Map<string, string>, timezone: string, operatingDays?: number[]): string[] {
  return unitRuleFindings(assignments, dates, rules, names, timezone, operatingDays).filter((f) => f.severity === 'block').map((f) => f.message);
}

/**
 * Conflitos de configuração, antes de gerar: regras que a própria unidade torna inviáveis.
 * Ex.: descanso de 12 h exigido, mas os turnos cadastrados permitem só 10 h.
 */
export function detectUnitRuleConflicts(rules: UnitRules | undefined, shifts: { id: string; name: string; start: string; end: string }[], employeeShifts: Record<string, string[]>, names: Map<string, string>): string[] {
  if (!rules) return [];
  const out: string[] = [];
  const byId = new Map(shifts.map((x) => [x.id, x]));
  const minGap = rules.min_interjourney_hours ?? rules.scale_5x2?.interjourney.min_hours;
  if (minGap) for (const [emp, ids] of Object.entries(employeeShifts)) {
    for (const a of ids) for (const b of ids) {
      const sa = byId.get(a), sb = byId.get(b);
      if (!sa || !sb) continue;
      const dur = (toMin(sa.end) - toMin(sa.start) + 1440) % 1440;
      const gap = (1440 - dur + toMin(sb.start) - toMin(sa.start) + 1440) % 1440 || 1440;
      const rest = (toMin(sb.start) + 1440 - toMin(sa.end) + 1440) % 1440;
      void gap;
      if (rest / 60 < minGap) out.push(`Conflito: a unidade exige ${minGap} h de descanso entre jornadas, mas ${label(names, emp)} com "${sa.name}" seguido de "${sb.name}" no dia seguinte tem apenas ${Math.floor(rest / 60)} h. A escala não pode ser aprovada sem ajuste.`);
    }
  }
  if (rules.scale_5x2) {
    for (const issue of validateScale5x2Config(rules.scale_5x2)) {
      if (issue.severity === 'block') out.push(`Conflito 5x2: ${issue.message}`);
    }
  }
  for (const g of rules.cover_for) {
    const cs = toMin(g.cover_start); let ce = toMin(g.cover_end); if (ce <= cs) ce += 1440;
    const covered = g.employee_ids.every((emp) => (employeeShifts[emp] || []).some((id) => {
      const x = byId.get(id); if (!x) return false;
      const s = toMin(x.start); let e = toMin(x.end); if (e <= s) e += 1440;
      return s <= cs && e >= ce;
    }));
    if (!covered) out.push(`Conflito: ${g.name || 'a dupla'} precisa cobrir ${g.cover_start}–${g.cover_end}, mas nem todos têm um turno que cubra essa janela.`);
  }
  for (const g of rules.min_present) if (g.minimum > g.employee_ids.length) out.push(`Conflito: ${g.name || 'grupo'} exige ${g.minimum} presentes, mas só tem ${g.employee_ids.length} colaborador(es).`);
  return [...new Set(out)];
}

/**
 * Valida domingos num período (normalmente o mês). `workedDates` = datas trabalhadas por colaborador.
 * Mulheres: nunca dois domingos seguidos trabalhados (folga a cada 15 dias, CLT 386).
 * Homens: ao menos `men_per_month` domingos de folga no período; e, quando `scale_5x2` está configurado,
 * no máximo `men_max_worked_per_month` domingo(s) trabalhado(s) no mês (conforme CCT informada pela contadora).
 */
export function sundayRuleFindings(
  workedDates: Record<string, string[]>,
  start: string,
  end: string,
  rules: UnitRules | undefined,
  names: Map<string, string>,
  sundayRotation1x1Ids?: Iterable<string>,
): RuleFinding[] {
  const rotation1x1Set = new Set(sundayRotation1x1Ids || []);
  if (!rules && rotation1x1Set.size === 0) return [];
  const sundays: string[] = [];
  for (let d = parseISO(start); format(d, 'yyyy-MM-dd') <= end; d = addDays(d, 1)) if (d.getDay() === 0) sundays.push(format(d, 'yyyy-MM-dd'));
  const issues: RuleFinding[] = [];
  const womenEveryDays = rules?.sunday_off?.women_every_days ?? 15;
  const maxConsecutiveWomenSundays = Math.max(0, Math.floor(womenEveryDays / 7) - 1);
  const checkedWomen = new Set<string>();
  const checkWoman = (id: string) => {
    if (checkedWomen.has(id)) return;
    checkedWomen.add(id);
    const set = new Set(workedDates[id] || []);
    const maxForEmployee=rotation1x1Set.has(id)?1:maxConsecutiveWomenSundays;
    let streak = 0;
    const streakDates: string[] = [];
    for (const s of sundays) {
      if (set.has(s)) {
        streak++;
        streakDates.push(s);
        if (streak > maxForEmployee) {
          issues.push({
            severity: 'legal',
            source: 'lei',
            message: `${label(names, id)}: ${streakDates.length > 1 ? `domingos seguidos trabalhados (${streakDates.slice(-2).join(' e ')})` : `domingo trabalhado (${s})`}; ${rotation1x1Set.has(id)?'rodízio dominical 1x1 configurado.':`mulheres têm folga de domingo a cada ${womenEveryDays} dias (CLT art. 386).`}`,
          });
          break;
        }
      } else {
        streak = 0;
        streakDates.length = 0;
      }
    }
  };
  for (const id of rotation1x1Set) checkWoman(id);
  if (rules) {
    for (const [id, sex] of Object.entries(rules.sex)) {
      if (sex === 'F') {
        checkWoman(id);
      } else if (!checkedWomen.has(id)) {
        const set = new Set(workedDates[id] || []);
        const off = sundays.filter((s) => !set.has(s));
        if (sundays.length && off.length < Math.min(rules.sunday_off.men_per_month, sundays.length)) {
          issues.push({ severity: 'operational', source: 'politica', message: `${label(names, id)}: menos de ${rules.sunday_off.men_per_month} domingo(s) de folga no período.` });
        }
      }
    }
    if (rules.scale_5x2) {
      for (const sAudit of evaluateMonthlySundaysMen(workedDates, rules.sex, start, end, rules.scale_5x2, names)) {
        if (!sAudit.compliant) {
          issues.push({ severity: 'legal', source: 'convencao', message: sAudit.message });
        }
      }
    }
  }
  return issues;
}

/** Versão em texto (todas as gravidades), mantida por compatibilidade. */
export function sundayRuleIssues(
  workedDates: Record<string, string[]>,
  start: string,
  end: string,
  rules: UnitRules | undefined,
  names: Map<string, string>,
  sundayRotation1x1Ids?: Iterable<string>,
): string[] {
  return sundayRuleFindings(workedDates, start, end, rules, names, sundayRotation1x1Ids).map((f) => f.message);
}

/**
 * Sugere 2 folgas semanais por colaborador (5x2) respeitando grupos e preferências.
 * Retorna `null` se não houver combinação; use o resultado como `fixed_rest_days` após aprovação do gestor.
 */
export function suggestRestDays(employeeIds: string[], rules: UnitRules): Record<string, number[]> | null {
  const pairs: number[][] = [];
  for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) pairs.push([a, b]);
  const offCount = new Map<string, number[]>(); // employee -> days
  const conflicts = (id: string, pair: number[], current: Record<string, number[]>) => {
    for (const g of rules.never_off_together) {
      if (!g.employee_ids.includes(id)) continue;
      if (g.employee_ids.some((o) => o !== id && current[o]?.some((d) => pair.includes(d)))) return true;
    }
    for (const g of rules.min_present) {
      if (!g.employee_ids.includes(id)) continue;
      const maxOff = g.employee_ids.length - g.minimum;
      for (const d of pair) if (g.employee_ids.filter((o) => o !== id && current[o]?.includes(d)).length + 1 > maxOff) return true;
    }
    return false;
  };
  const ordered = [...employeeIds].sort((x, y) => (rules.preferred_off_days[y]?.length || 0) - (rules.preferred_off_days[x]?.length || 0));
  const load = Array(7).fill(0) as number[];
  const solve = (i: number, current: Record<string, number[]>): Record<string, number[]> | null => {
    if (i === ordered.length) return current;
    const id = ordered[i]!;
    const pref = rules.preferred_off_days[id] || [];
    const score = (p: number[]) => p.filter((d) => pref.includes(d)).length * 100 - p.reduce((n, d) => n + load[d]!, 0);
    for (const p of [...pairs].sort((x, y) => score(y) - score(x))) {
      if (conflicts(id, p, current)) continue;
      p.forEach((d) => load[d]!++);
      const r = solve(i + 1, { ...current, [id]: p });
      if (r) return r;
      p.forEach((d) => load[d]!--);
    }
    return null;
  };
  void offCount;
  return solve(0, {});
}
