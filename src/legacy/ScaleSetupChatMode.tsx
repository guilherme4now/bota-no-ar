import { useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, MessageCircle, Send, Sparkles, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BUSINESS_SEGMENTS, getSegmentPreset } from '@/lib/scale-segments';
import { getAvailableMonthOptions } from '@/lib/scale-monthly';
import { completionIssues, WEEK_DAYS, type DayOperatingSchedule, type SetupAnswers } from '@/lib/scale-setup';
import { defaultIntervalsFromLegacy, rebalanceShiftsForWorkload } from '@/lib/scale-operating-engine';
import { defaultRegimeFor, syncCoverageWithDays, type SetupEmployee } from './ScaleSetupFields';

interface ChatMessage {
  id: string;
  role: 'agent' | 'user';
  text: string;
  time: string;
}

interface ScaleSetupChatModeProps {
  companyName: string;
  answers: SetupAnswers;
  employees: SetupEmployee[];
  saving: boolean;
  onChange: (next: SetupAnswers) => void;
  onSaveNow: (next: SetupAnswers, step: number, confirmed?: boolean) => Promise<boolean>;
  onCreateEmployees: (names: string[]) => Promise<string[]>;
  onOpenCrmModal: () => void;
  onSwitchToVisual: () => void;
  onComplete: () => void;
}

type Stage = 'segment' | 'schedule' | 'workload' | 'period' | 'team' | 'done';

function nowTime() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function formatMinutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

function applySegmentToAnswers(answers: SetupAnswers, segmentId: string): SetupAnswers {
  const preset = getSegmentPreset(segmentId);
  const shifts = preset.suggestedShifts.map((s) => ({
    id: crypto.randomUUID(),
    name: s.name,
    sector: s.sector,
    start: s.start,
    end: s.end,
    pause: s.pause,
  }));
  const coverage = shifts.flatMap((s) =>
    preset.defaultOperatingDays.map((day) => ({ day, shift_id: s.id, minimum: 1, ideal: 1 })),
  );
  const segIntervals = defaultIntervalsFromLegacy({
    opening_time: preset.defaultOpening,
    closing_time: preset.defaultClosing,
    lunch_break_enabled: preset.closesForLunch,
    lunch_break_start: preset.defaultLunchStart || '12:00',
    lunch_break_end: preset.defaultLunchEnd || '13:00',
  });
  const segSchedule: DayOperatingSchedule[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    enabled: preset.defaultOperatingDays.includes(day),
    intervals: segIntervals.map((iv) => ({ ...iv })),
  }));
  return {
    ...answers,
    model: '5x2',
    segment: preset.id,
    opening_time: preset.defaultOpening,
    closing_time: preset.defaultClosing,
    operating_days: preset.defaultOperatingDays,
    operating_schedule: segSchedule,
    holidays: preset.defaultHolidays,
    lunch_break_enabled: preset.closesForLunch,
    lunch_break_start: preset.defaultLunchStart || '12:00',
    lunch_break_end: preset.defaultLunchEnd || '13:00',
    peak_hours_start: preset.peakHours.start,
    peak_hours_end: preset.peakHours.end,
    sectors: preset.sectors,
    jobs: preset.jobs,
    shifts,
    coverage,
    daily_minutes: Math.round(preset.cctGuidelines.dailyHours * 60),
    weekly_minutes: Math.round(preset.cctGuidelines.weeklyHours * 60),
    union_cct: {
      ...answers.union_cct,
      union_name: preset.cctGuidelines.unionName,
      overtime_rate_weekday: preset.cctGuidelines.overtimeRateWeekday,
      overtime_rate_sunday: preset.cctGuidelines.overtimeRateSunday,
      min_interjourney_hours: preset.cctGuidelines.interjourneyRestHours,
    },
  };
}

function matchSegmentFromText(text: string): string | null {
  const q = text.toLowerCase();
  const segments = Object.values(BUSINESS_SEGMENTS);
  for (const seg of segments) {
    if (q.includes(seg.id) || q.includes((seg.name.toLowerCase().split('/')[0] ?? seg.name).trim())) {
      return seg.id;
    }
  }
  if (q.includes('pão') || q.includes('pao') || q.includes('confeitaria')) return 'padaria';
  if (q.includes('bar') || q.includes('lanchonete') || q.includes('pizzaria') || q.includes('café')) return 'restaurante';
  if (q.includes('mercado') || q.includes('mercearia') || q.includes('atacarejo')) return 'supermercado';
  if (q.includes('varejo') || q.includes('comercio') || q.includes('comércio') || q.includes('roupa')) return 'loja';
  if (q.includes('drogaria') || q.includes('farmacia')) return 'farmacia';
  if (q.includes('mecanica') || q.includes('mecânica') || q.includes('auto')) return 'oficina';
  if (q.includes('clinica') || q.includes('clínica') || q.includes('consultorio')) return 'clinica';
  if (q.includes('salao') || q.includes('salão') || q.includes('barbearia') || q.includes('estetica')) return 'salao';
  if (q.includes('escritorio') || q.includes('escritório') || q.includes('agencia')) return 'escritorio';
  return null;
}

function parseHoursFromText(text: string): { open?: string; close?: string; days?: number[] } {
  const q = text.toLowerCase();
  const times = [...q.matchAll(/\b(\d{1,2})(?:[:h](\d{2}))?\b/g)]
    .map((m) => {
      const hh = Number(m[1]);
      const mm = m[2] ? Number(m[2]) : 0;
      if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    })
    .filter((v): v is string => Boolean(v));

  let days: number[] | undefined;
  if (q.includes('todos') || q.includes('domingo') || q.includes('7 dias') || q.includes('seg a dom')) {
    days = [0, 1, 2, 3, 4, 5, 6];
  } else if (q.includes('sábado') || q.includes('sabado') || q.includes('seg a sab') || q.includes('seg a sáb')) {
    days = [0, 1, 2, 3, 4, 5];
  } else if (q.includes('sexta') || q.includes('seg a sex') || q.includes('segunda a sexta')) {
    days = [0, 1, 2, 3, 4];
  } else if (q.includes('terça') || q.includes('terca')) {
    days = [1, 2, 3, 4, 5, 6];
  }

  return {
    ...(times[0] ? { open: times[0] } : {}),
    ...(times[1] ? { close: times[1] } : {}),
    ...(days ? { days } : {}),
  };
}

export default function ScaleSetupChatMode({
  companyName,
  answers,
  employees,
  saving,
  onChange,
  onSaveNow,
  onCreateEmployees,
  onOpenCrmModal,
  onSwitchToVisual,
  onComplete,
}: ScaleSetupChatModeProps) {
  const initialStage: Stage = answers.segment && answers.segment !== 'geral' && answers.shifts.length > 0 ? 'schedule' : 'segment';
  const [stage, setStage] = useState<Stage>(initialStage);
  const [input, setInput] = useState('');
  const [creatingTeam, setCreatingTeam] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const daysText = answers.operating_days.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ');
    const presetName = answers.segment ? getSegmentPreset(answers.segment).name : 'sua empresa';
    const welcomeText =
      initialStage === 'schedule'
        ? `Olá! Eu sou a Tina, sua especialista em Escala 5x2 da ${companyName}. Vi que já existe configuração salva (${presetName}, ${answers.shifts.length} turno(s)) — tudo o que você responder aqui será gravado automaticamente no sistema!\n\n2️⃣ Hoje o funcionamento está em ${daysText || 'Seg a Sex'}, das ${answers.opening_time} às ${answers.closing_time}. Quer manter assim ou ajustar dias e horários?`
        : `Olá! Eu sou a Tina, sua especialista em Escala 5x2 da ${companyName}. Vamos configurar tudo por aqui em menos de 2 minutos — conforme você responde, eu já gravo tudo automaticamente no sistema!\n\n1️⃣ Qual é o segmento da sua empresa? (Clique numa opção abaixo ou digite livremente)`;
    return [
      {
        id: 'welcome',
        role: 'agent',
        time: nowTime(),
        text: welcomeText,
      },
    ];
  });
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, stage]);

  function pushMessages(userText: string, agentText: string) {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', text: userText, time: nowTime() },
      { id: crypto.randomUUID(), role: 'agent', text: agentText, time: nowTime() },
    ]);
  }

  async function selectSegment(segmentId: string, userLabel?: string) {
    const updated = applySegmentToAnswers(answers, segmentId);
    const preset = getSegmentPreset(segmentId);
    onChange(updated);
    if (!(await onSaveNow(updated, 1))) return;
    const daysText = preset.defaultOperatingDays.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ');
    pushMessages(
      userLabel || `${preset.icon} ${preset.name}`,
      `Perfeito! Já gravei o modelo de **${preset.name}** com ${preset.sectors.length} setores e ${preset.suggestedShifts.length} turnos sugeridos.\n\n2️⃣ Para este segmento, o padrão é funcionar **${daysText}**, das **${preset.defaultOpening} às ${preset.defaultClosing}**. Quer manter assim ou prefere ajustar dias e horários?`,
    );
    setStage('schedule');
  }

  async function applySchedule(label: string, days: number[], open: string, close: string, holidays: boolean) {
    const nextSchedule: DayOperatingSchedule[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      enabled: days.includes(day),
      intervals: [{ start: open, end: close }],
    }));
    const coverage = syncCoverageWithDays(answers, days, nextSchedule);
    const updated: SetupAnswers = {
      ...answers,
      operating_days: days,
      operating_schedule: nextSchedule,
      opening_time: open,
      closing_time: close,
      holidays,
      coverage,
    };
    onChange(updated);
    if (!(await onSaveNow(updated, 1))) return;
    pushMessages(
      label,
      `Anotado e salvo! Funcionamento: **${days.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ')}** das **${open} às ${close}**.\n\n3️⃣ Agora sobre a **jornada 5x2**: qual carga horária semanal sua empresa adota hoje?`,
    );
    setStage('workload');
  }

  async function applyWorkload(label: string, weeklyMinutes: number, dailyMinutes: number, restMode: SetupAnswers['rest_mode']) {
    const rebalanced = rebalanceShiftsForWorkload(answers.shifts, answers.daily_minutes, dailyMinutes);
    const nextRegime = defaultRegimeFor({ model: '5x2', rest_mode: restMode, weekly_minutes: weeklyMinutes });
    const nextDailyHours = Math.round((dailyMinutes / 60) * 100) / 100;
    const nextWeeklyHours = Math.round((weeklyMinutes / 60) * 100) / 100;
    const nextConfigs = { ...answers.employees_config };
    for (const [empId, cfg] of Object.entries(nextConfigs)) {
      if (
        Math.round(cfg.weekly_hours * 60) === answers.weekly_minutes &&
        Math.round(cfg.daily_hours * 60) === answers.daily_minutes
      ) {
        nextConfigs[empId] = {
          ...cfg,
          regime: nextRegime,
          daily_hours: nextDailyHours,
          weekly_hours: nextWeeklyHours,
        };
      }
    }
    const updated: SetupAnswers = {
      ...answers,
      model: '5x2',
      weekly_minutes: weeklyMinutes,
      daily_minutes: dailyMinutes,
      rest_mode: restMode,
      shifts: rebalanced.shifts,
      employees_config: nextConfigs,
    };
    onChange(updated);
    if (!(await onSaveNow(updated, 2))) return;
    const adjustNote =
      rebalanced.adjustedCount > 0
        ? ` Também já ajustei ${rebalanced.adjustedCount} turno(s) para caber no limite de ${formatMinutesLabel(dailyMinutes)}/dia.`
        : '';
    pushMessages(
      label,
      `Salvo! Jornada definida para **${weeklyMinutes / 60}h/semana (${formatMinutesLabel(dailyMinutes)}/dia)** no formato 5x2.${adjustNote}\n\n4️⃣ Você prefere gerar a escala para o **mês inteiro** (mais prático para visualizar folgas e domingos) ou **semana a semana**?`,
    );
    setStage('period');
  }

  async function applyPeriod(mode: 'month' | 'week') {
    const defaultMonth = getAvailableMonthOptions(1)[0]?.value || '';
    const updated: SetupAnswers = {
      ...answers,
      planning_mode: mode,
      planning_month: mode === 'month' ? (answers.planning_month || defaultMonth) : answers.planning_month,
    };
    onChange(updated);
    if (!(await onSaveNow(updated, 3))) return;
    const existingCount = employees.length;
    pushMessages(
      mode === 'month' ? 'Planejar o mês inteiro' : 'Planejar por semana',
      existingCount > 0
        ? `Perfeito! Modo **${mode === 'month' ? 'Mensal' : 'Semanal'}** salvo.\n\n5️⃣ Encontrei **${existingCount} colaborador(es)** já cadastrados na sua unidade. Você pode incluir todos com 1 clique abaixo, cadastrar novos digitando os nomes separados por vírgula (ex.: *João, Maria, Carlos*) ou concluir agora!`
        : `Perfeito! Modo **${mode === 'month' ? 'Mensal' : 'Semanal'}** salvo.\n\n5️⃣ Por último, quem faz parte da equipe? **Digite os nomes separados por vírgula** aqui no chat (ex.: *João, Maria, Carlos*) que eu já cadastro e vinculo todos automaticamente, ou clique em "Cadastrar com detalhes"!`,
    );
    setStage('team');
  }

  function buildLinkedShifts(ids: string[]): SetupAnswers['employee_shifts'] {
    const nextShifts = { ...answers.employee_shifts };
    const defaultShiftIds = answers.shifts.map((s) => s.id);
    for (const id of ids) {
      if (!nextShifts[id] || nextShifts[id].length === 0) {
        nextShifts[id] = defaultShiftIds;
      }
    }
    return nextShifts;
  }

  function buildEmployeeConfigs(ids: string[]): SetupAnswers['employees_config'] {
    const nextConfigs = { ...answers.employees_config };
    const regime = defaultRegimeFor(answers);
    const defaultSector = answers.sectors[0] || 'Geral';
    const dailyHours = Math.round((answers.daily_minutes / 60) * 100) / 100;
    const weeklyHours = Math.round((answers.weekly_minutes / 60) * 100) / 100;
    for (const id of ids) {
      if (!nextConfigs[id]) {
        nextConfigs[id] = {
          sector: defaultSector,
          regime,
          daily_hours: dailyHours,
          weekly_hours: weeklyHours,
        };
      }
    }
    return nextConfigs;
  }

  async function selectAllEmployees() {
    const allIds = employees.map((e) => e.id);
    const updated: SetupAnswers = {
      ...answers,
      employee_ids: allIds,
      employee_shifts: buildLinkedShifts(allIds),
      employees_config: buildEmployeeConfigs(allIds),
    };
    onChange(updated);
    if (!(await onSaveNow(updated, 3))) return;
    pushMessages(
      `Incluir todos (${allIds.length} colaboradores)`,
      `Show! Todos os **${allIds.length} colaboradores** foram vinculados aos turnos e salvos. Sua configuração está pronta! Clique no botão verde abaixo para **Confirmar e gerar sua escala 5x2**.`,
    );
    setStage('done');
  }

  async function handleFreeText(e: React.FormEvent) {
    e.preventDefault();
    const raw = input.trim();
    if (!raw || saving || creatingTeam) return;
    setInput('');

    if (stage === 'segment') {
      const matched = matchSegmentFromText(raw) || 'geral';
      await selectSegment(matched, raw);
      return;
    }

    if (stage === 'schedule') {
      const parsed = parseHoursFromText(raw);
      const days = parsed.days || answers.operating_days;
      const open = parsed.open || answers.opening_time;
      const close = parsed.close || answers.closing_time;
      await applySchedule(raw, days, open, close, days.includes(6));
      return;
    }

    if (stage === 'workload') {
      const q = raw.toLowerCase();
      const rest: SetupAnswers['rest_mode'] = q.includes('fixa') ? 'fixed' : q.includes('misto') ? 'mixed' : 'suggest';
      if (q.includes('40')) {
        await applyWorkload(raw, 2400, 480, rest);
      } else if (q.includes('42')) {
        await applyWorkload(raw, 2520, 504, rest);
      } else if (q.includes('36')) {
        await applyWorkload(raw, 2160, 432, rest);
      } else if (q.includes('compens') || q.includes('9h')) {
        await applyWorkload(raw, 2640, 540, rest);
      } else {
        await applyWorkload(raw, 2640, 528, rest);
      }
      return;
    }

    if (stage === 'period') {
      const q = raw.toLowerCase();
      await applyPeriod(q.includes('semana') ? 'week' : 'month');
      return;
    }

    if (stage === 'team') {
      const names = raw
        .split(/[,;\n]+/)
        .map((n) => n.trim())
        .filter((n) => n.length >= 2);
      if (names.length === 0) {
        pushMessages(raw, 'Se quiser cadastrar nomes por aqui, digite separados por vírgula (ex.: *Ana, Bruno, Carla*) ou clique em concluir.');
        return;
      }
      setCreatingTeam(true);
      try {
        const createdIds = await onCreateEmployees(names);
        const merged = Array.from(new Set([...answers.employee_ids, ...createdIds]));
        const updated: SetupAnswers = {
          ...answers,
          employee_ids: merged,
          employee_shifts: buildLinkedShifts(merged),
          employees_config: buildEmployeeConfigs(merged),
        };
        onChange(updated);
        if (!(await onSaveNow(updated, 3))) return;
        pushMessages(
          raw,
          `Cadastrei e vinculei **${createdIds.length} colaborador(es)** automaticamente (${names.join(', ')})! Tudo salvo no banco.\n\nAgora é só clicar em **Confirmar e gerar escala 5x2** abaixo.`,
        );
        setStage('done');
      } catch {
        pushMessages(raw, 'Não consegui cadastrar automaticamente agora — você pode usar o botão "+ Cadastrar colaborador" abaixo.');
      } finally {
        setCreatingTeam(false);
      }
      return;
    }

    pushMessages(raw, 'Tudo já está salvo! Clique em **Confirmar e gerar escala 5x2** ou alterne para o **Modo visual** se quiser revisar algum detalhe.');
  }

  const issues = completionIssues(answers);
  const topSegments = Object.values(BUSINESS_SEGMENTS).slice(0, 8);

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* WhatsApp-style Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="relative grid h-10 w-10 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            TI
            <span className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-[#f0f2f5] bg-primary" />
          </div>
          <div>
            <strong className="block text-sm font-bold text-foreground">Tina · Assistente Escala 5x2</strong>
            <span className="text-[11px] text-muted-foreground">
              {saving || creatingTeam ? 'Gravando suas respostas…' : 'Tudo o que você responde aqui é salvo automaticamente'}
            </span>
          </div>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onSwitchToVisual}>
          Ver no modo cards
        </Button>
      </div>

      {/* Chat Body */}
      <div
        className="flex min-h-[300px] max-h-[380px] flex-col gap-2.5 overflow-y-auto bg-muted/40 px-4 py-4"
      >
        {messages.map((m) => {
          const isUser = m.role === 'user';
          return (
            <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed shadow-xs whitespace-pre-line ${
                  isUser ? 'rounded-tr-none bg-accent text-foreground' : 'rounded-tl-none bg-card text-foreground'
                }`}
              >
                <div>{m.text.replace(/\*/g, '')}</div>
                <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-muted-foreground">
                  <span>{m.time}</span>
                  {isUser && <CheckCheck className="h-3.5 w-3.5 text-primary" />}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {/* Contextual Quick Options */}
      <div className="border-t border-border bg-muted/40 px-4 py-3 space-y-2.5">
        {stage === 'segment' && (
          <div className="flex flex-wrap gap-1.5">
            {topSegments.map((seg) => (
              <Button variant="outline"
                key={seg.id}
                type="button"
                disabled={saving}
                onClick={() => void selectSegment(seg.id)}
                className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition hover:border-primary hover:bg-accent"
              >
                {seg.icon} {(seg.name.split('/')[0] ?? seg.name).trim()}
              </Button>
            ))}
          </div>
        )}

        {stage === 'schedule' && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applySchedule('Manter sugestão do segmento', answers.operating_days, answers.opening_time, answers.closing_time, answers.holidays)}
              className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90"
            >
              ✓ Manter sugestão ({answers.opening_time}–{answers.closing_time})
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applySchedule('Seg a Sex · 08:00 às 18:00', [0, 1, 2, 3, 4], '08:00', '18:00', false)}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              Seg a Sex (08h–18h)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applySchedule('Seg a Sáb · 08:00 às 20:00', [0, 1, 2, 3, 4, 5], '08:00', '20:00', false)}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              Seg a Sáb (08h–20h)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applySchedule('Todos os dias · 07:00 às 22:00', [0, 1, 2, 3, 4, 5, 6], '07:00', '22:00', true)}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              Todos os dias (07h–22h)
            </Button>
          </div>
        )}

        {stage === 'workload' && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyWorkload('40h/sem (8h/dia) · 5x2 padrão', 2400, 480, 'suggest')}
              className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              40h/sem · 8h/dia (5x2 padrão)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyWorkload('42h/sem (8h24/dia) · Transição', 2520, 504, 'suggest')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              42h/sem · 8h24/dia (Transição)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyWorkload('44h/sem (8h48/dia) · CLT padrão', 2640, 528, 'suggest')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              44h/sem · 8h48/dia (CLT atual)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyWorkload('44h/sem (até 9h/dia) · Compensada', 2640, 540, 'suggest')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              44h/sem · até 9h/dia (Compensada)
            </Button>
          </div>
        )}

        {stage === 'period' && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyPeriod('month')}
              className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              ✓ Mês inteiro (recomendado)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyPeriod('week')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              Semana a semana
            </Button>
          </div>
        )}

        {stage === 'team' && (
          <div className="flex flex-wrap items-center gap-2">
            {employees.length > 0 && (
              <Button variant="outline"
                type="button"
                disabled={saving}
                onClick={() => void selectAllEmployees()}
                className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                ✓ Incluir todos ({employees.length})
              </Button>
            )}
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={onOpenCrmModal}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              <UserPlus className="h-3.5 w-3.5" /> Cadastrar com detalhes
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => setStage('done')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Pular por enquanto
            </Button>
          </div>
        )}

        {stage === 'done' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-accent p-3">
            <div className="text-xs text-foreground">
              <strong className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Tudo gravado! {answers.sectors.length} setores · {answers.shifts.length} turnos · {answers.weekly_minutes / 60}h/sem ({formatMinutesLabel(answers.daily_minutes)}/dia)
              </strong>
              {issues.length > 0 && <span className="block text-destructive mt-0.5">{issues[0]}</span>}
            </div>
            <Button
              type="button"
              disabled={saving || issues.length > 0}
              onClick={async () => {
                if (await onSaveNow(answers, 4, true)) onComplete();
              }}
            >
              <Check className="h-4 w-4 mr-1" /> Confirmar e gerar escala 5x2
            </Button>
          </div>
        )}
      </div>

      {/* Free-text Input */}
      <form onSubmit={handleFreeText} className="flex items-center gap-2 border-t border-border bg-muted px-3 py-2.5">
        <MessageCircle className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={saving || creatingTeam}
          placeholder={
            stage === 'team'
              ? 'Digite os nomes separados por vírgula (ex.: João, Maria, Carlos)…'
              : 'Ou digite sua resposta livremente aqui…'
          }
          className="h-9 flex-1 rounded-full bg-card px-4 text-xs text-foreground placeholder:text-muted-foreground outline-none border border-transparent focus:border-primary"
        />
        <Button variant="outline"
          type="submit"
          disabled={saving || creatingTeam || !input.trim()}
          aria-label="Responder"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
