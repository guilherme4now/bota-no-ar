import { useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, MessageCircle, Mic, MicOff, Send, Sparkles, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BUSINESS_SEGMENTS, getSegmentPreset } from '@/lib/scale-segments';
import { getAvailableMonthOptions } from '@/lib/scale-monthly';
import { completionIssues, defaultPrimaryShiftId, hasConfiguredScaleOperation, WEEK_DAYS, type DayOperatingSchedule, type SetupAnswers } from '@/lib/scale-setup';
import { defaultIntervalsFromLegacy, rebalanceShiftsForUnitWorkload } from '@/lib/scale-operating-engine';
import { isExplicit40HourChoice, interpretTinaMessage, type TinaExtraction } from '@/lib/scale-tina-nlu';
import { defaultRegimeFor, employeeConfigFromCrm, syncCoverageWithDays, type SetupEmployee } from './ScaleSetupFields';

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
  onCreateEmployees: (names: string[]) => Promise<Array<string | null>>;
  onOpenCrmModal: () => void;
  onSwitchToVisual: () => void;
  onComplete: (calculate?: boolean) => void;
}

type Stage = 'segment' | 'schedule' | 'workload' | 'period' | 'team' | 'done';

const CHAT_STAGES: { id: Exclude<Stage, 'done'>; label: string }[] = [
  { id: 'segment', label: '1. Segmento' },
  { id: 'schedule', label: '2. Horários' },
  { id: 'workload', label: '3. Jornada' },
  { id: 'period', label: '4. Período' },
  { id: 'team', label: '5. Equipe' },
];

function nowTime() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function formatMinutesLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

function applySegmentToAnswers(answers: SetupAnswers, segmentId: string, customSegment?: string): SetupAnswers {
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
    segment_custom: preset.id === 'geral' ? (customSegment?.trim() || answers.segment_custom || '') : '',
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
  if (q.includes('mecanica') || q.includes('mecânica') || q.includes('oficina') || q.includes('auto')) return 'mecanica';
  if (q.includes('clinica') || q.includes('clínica') || q.includes('consultorio')) return 'clinica';
  if (q.includes('salao') || q.includes('salão') || q.includes('barbearia') || q.includes('estetica')) return 'salao';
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
  const initialStage: Stage = hasConfiguredScaleOperation(answers) ? 'schedule' : 'segment';
  const [stage, setStage] = useState<Stage>(initialStage);
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  type Recognition = { lang: string; interimResults: boolean; onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null; start: () => void; abort: () => void; stop: () => void };
  const recognitionRef = useRef<Recognition | null>(null);
  const [voiceSupported, setVoiceSupported] = useState(false);
  useEffect(() => {
    const browser = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    setVoiceSupported(Boolean(browser.SpeechRecognition || browser.webkitSpeechRecognition));
    return () => { const active = recognitionRef.current; recognitionRef.current = null; if (active) { active.onresult = null; active.onerror = null; active.onend = null; active.abort(); } };
  }, []);
  function toggleDictation() {
    if (recognitionRef.current) { recognitionRef.current.stop(); return; }
    const browser = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Constructor = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Constructor) return;
    setVoiceError('');
    try {
      const recognition = new Constructor();
      recognition.lang = 'pt-BR';
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition) return;
        const transcript = Array.from(event.results).map(result => result[0]?.transcript || '').join(' ').trim();
        if (transcript) setInput(previous => [previous.trim(), transcript].filter(Boolean).join(' '));
      };
      recognition.onerror = () => { if (recognitionRef.current === recognition) setVoiceError('Não foi possível transcrever. Confira a permissão do microfone ou digite sua resposta.'); };
      recognition.onend = () => { if (recognitionRef.current === recognition) { recognitionRef.current = null; setListening(false); } };
      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch { recognitionRef.current = null; setListening(false); setVoiceError('Não foi possível iniciar o microfone. Você pode continuar digitando.'); }
  }

  const [creatingTeam, setCreatingTeam] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const daysText = answers.operating_days.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ');
    const presetName = answers.segment ? getSegmentPreset(answers.segment).name : 'sua empresa';
    const welcomeText =
      initialStage === 'schedule'
        ? `Olá! Eu sou a Tina, sua especialista em Escala 5x2 (EC 141/2026 · 42h/sem) da ${companyName}. Vi que já existe configuração salva (${presetName}, ${answers.shifts.length} turno(s)) — tudo o que você responder aqui será gravado automaticamente!\n\n2️⃣ Hoje o funcionamento está em ${daysText || 'Seg a Sex'}, das ${answers.opening_time} às ${answers.closing_time}. Quer manter assim ou me contar o que deseja ajustar?`
        : `Olá! Eu sou a Tina, sua especialista em Escala 5x2 (nova regra 16/12 · 42h/sem) da ${companyName}. Você pode clicar nas opções abaixo ou me contar tudo em uma mensagem (ex.: "Sou uma padaria, abro todos os dias 6h às 21h, jornada 42h, equipe: Maria (mulher), João e Carlos") que eu configuro e salvo tudo automaticamente!\n\n1️⃣ Qual é o segmento da sua empresa?`;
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
    endRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length, stage]);

  function pushMessages(userText: string, agentText: string) {
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: 'user', text: userText, time: nowTime() },
      { id: crypto.randomUUID(), role: 'agent', text: agentText, time: nowTime() },
    ]);
  }

  const activeEmployees = employees.filter((e) => e.active !== false);

  async function selectSegment(segmentId: string, userLabel?: string, customSegment?: string) {
    const preset = getSegmentPreset(segmentId);
    if (hasConfiguredScaleOperation(answers)) {
      pushMessages(userLabel || preset.name, 'Sua unidade já possui configuração. Mantive todos os setores, turnos e horários. Para mudar o segmento ou aplicar outro modelo, use a configuração visual e escolha se deseja preservar os cadastros.');
      setStage('schedule');
      return;
    }
    const updated = applySegmentToAnswers(answers, segmentId, customSegment);
    onChange(updated);
    if (!(await onSaveNow(updated, 1))) return;
    const daysText = preset.defaultOperatingDays.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ');
    pushMessages(
      userLabel || `${preset.icon} ${preset.name}`,
      `Perfeito! Já gravei o modelo de **${customSegment || preset.name}** com ${preset.sectors.length} setores e ${preset.suggestedShifts.length} turnos sugeridos.\n\n2️⃣ Para este segmento, o padrão é funcionar **${daysText}**, das **${preset.defaultOpening} às ${preset.defaultClosing}**. Quer manter assim ou prefere ajustar dias e horários?`,
    );
    setStage('schedule');
  }

  async function applySchedule(label: string, days: number[], open: string, close: string, holidays: boolean) {
    const intervals = defaultIntervalsFromLegacy({
      opening_time: open,
      closing_time: close,
      lunch_break_enabled: answers.lunch_break_enabled,
      lunch_break_start: answers.lunch_break_start || '12:00',
      lunch_break_end: answers.lunch_break_end || '13:00',
    });
    const nextSchedule: DayOperatingSchedule[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      enabled: days.includes(day),
      intervals: intervals.map((iv) => ({ ...iv })),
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
      `Anotado e salvo! Funcionamento: **${days.map((d) => WEEK_DAYS[d]?.slice(0, 3) ?? '').join(', ')}** das **${open} às ${close}**.\n\n3️⃣ Agora sobre a **jornada 5x2**: qual carga horária semanal sua empresa vai adotar? (Pela EC 141/2026, a partir de 16/12/2026 o limite geral passa para 42h/sem · 8h24/dia.)`,
    );
    setStage('workload');
  }

  async function applyWorkload(label: string, weeklyMinutes: number, dailyMinutes: number, restMode: SetupAnswers['rest_mode']) {
    const rebalanced = rebalanceShiftsForUnitWorkload(answers.shifts, answers.daily_minutes, dailyMinutes);
    const updated: SetupAnswers = {
      ...answers,
      model: '5x2',
      weekly_minutes: weeklyMinutes,
      daily_minutes: dailyMinutes,
      rest_mode: restMode,
      shifts: rebalanced.shifts,
    };
    onChange(updated);
    if (!(await onSaveNow(updated, 2))) return;
    const adjustNote =
      rebalanced.adjustedCount > 0
        ? ` Também já ajustei ${rebalanced.adjustedCount} turno(s) para caber no limite de ${formatMinutesLabel(dailyMinutes)}/dia.`
        : '';
    pushMessages(
      label,
      `Salvo! Jornada definida para **${weeklyMinutes / 60}h/semana (${formatMinutesLabel(dailyMinutes)}/dia)** no formato 5x2.${adjustNote} Os contratos individuais existentes foram preservados.\n\n4️⃣ Você prefere gerar a escala para o **mês inteiro** (mais prático para visualizar folgas e domingos) ou **semana a semana**?`,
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
    const existingCount = activeEmployees.length;
    pushMessages(
      mode === 'month' ? 'Planejar o mês inteiro' : 'Planejar por semana',
      existingCount > 0
        ? `Perfeito! Modo **${mode === 'month' ? 'Mensal' : 'Semanal'}** salvo.\n\n5️⃣ Encontrei **${existingCount} colaborador(es) ativo(s)** na sua unidade. Você pode incluir todos com 1 clique abaixo, cadastrar novos digitando os nomes separados por vírgula (ex.: *João, Maria, Carlos*) ou ajustar cada detalhe nos cards!`
        : `Perfeito! Modo **${mode === 'month' ? 'Mensal' : 'Semanal'}** salvo.\n\n5️⃣ Por último, quem faz parte da equipe? **Digite os nomes separados por vírgula** aqui no chat (ex.: *João, Maria, Carlos*) que eu já cadastro e vinculo automaticamente, ou clique em "Cadastrar com detalhes"!`,
    );
    setStage('team');
  }

  function buildEmployeeConfigs(ids: string[]): SetupAnswers['employees_config'] {
    const nextConfigs = { ...answers.employees_config };
    const regime = defaultRegimeFor(answers);
    const shiftSectors = Array.from(new Set(answers.shifts.map((s) => s.sector).filter(Boolean)));
    const targetSectors = shiftSectors.length > 0 ? shiftSectors : (answers.sectors.length > 0 ? answers.sectors : ['Geral']);
    const dailyHours = Math.round((answers.daily_minutes / 60) * 100) / 100;
    const weeklyHours = Math.round((answers.weekly_minutes / 60) * 100) / 100;
    let assignIdx = 0;
    for (const id of ids) {
      if (!nextConfigs[id]) {
        const sector = targetSectors[assignIdx % targetSectors.length] || 'Geral';
        assignIdx += 1;
        const existing = employees.find(e => e.id === id);
        nextConfigs[id] = existing ? employeeConfigFromCrm(answers, existing, sector) : {
          sector, regime, daily_hours: dailyHours, weekly_hours: weeklyHours,
        };
      }
    }
    return nextConfigs;
  }

  function buildLinkedShifts(
    ids: string[],
    configs: SetupAnswers['employees_config'],
    shifts: SetupAnswers['shifts'] = answers.shifts,
    sectors: SetupAnswers['sectors'] = answers.sectors,
    existingLinks: SetupAnswers['employee_shifts'] = answers.employee_shifts,
  ): SetupAnswers['employee_shifts'] {
    const nextShifts = { ...existingLinks };
    for (const id of ids) {
      if (!nextShifts[id] || nextShifts[id].length === 0) {
        const empSector = (configs[id]?.sector || sectors[0] || '').toLocaleLowerCase('pt-BR');
        const sectorShiftIds = shifts
          .filter((s) => s.sector.toLocaleLowerCase('pt-BR') === empSector)
          .map((s) => s.id);
        if (sectorShiftIds.length > 0) {
          nextShifts[id] = sectorShiftIds;
        } else {
          const primary = defaultPrimaryShiftId({ shifts, sectors, employees_config: configs }, id);
          if (primary) {
            nextShifts[id] = [primary];
          }
        }
      }
    }
    // Não habilite automaticamente funcionários em setores diferentes apenas para preencher turnos descobertos.
    return nextShifts;
  }

  async function selectAllEmployees() {
    const allIds = activeEmployees.map((e) => e.id);
    const nextConfigs = buildEmployeeConfigs(allIds);
    const updated: SetupAnswers = {
      ...answers,
      employee_ids: allIds,
      employees_config: nextConfigs,
      employee_shifts: buildLinkedShifts(allIds, nextConfigs),
    };
    onChange(updated);
    if (!(await onSaveNow(updated, 3))) return;
    pushMessages(
      `Incluir todos ativos (${allIds.length} colaboradores)`,
      `Show! Os **${allIds.length} colaboradores ativos** foram vinculados ao turno principal e salvos. Se quiser ajustar setores, horários por setor, folgas fixas ou regra de domingo 1×1 (CLT Art. 386), clique em **Ver no modo cards**; ou clique abaixo para **Confirmar e ir ao planejamento**.`,
    );
    setStage('done');
  }

  async function applyTinaExtraction(raw: string, ext: TinaExtraction): Promise<boolean> {
    const hasAnyField = Boolean(
      ext.segmentId ||
        ext.segmentCustom ||
        (ext.operatingDays && ext.operatingDays.length > 0) ||
        ext.openingTime ||
        ext.closingTime ||
        ext.lunchBreak ||
        ext.weeklyHours ||
        ext.dailyMinutes ||
        ext.restMode ||
        ext.planningMode ||
        (ext.sectors && ext.sectors.length > 0) ||
        (ext.closedSectorDays && ext.closedSectorDays.length > 0) ||
        (ext.employees && ext.employees.length > 0),
    );
    if (!hasAnyField) return false;

    let next: SetupAnswers = { ...answers };

    if (ext.segmentId || ext.segmentCustom) {
      if (hasConfiguredScaleOperation(answers)) {
        pushMessages(raw, 'Sua unidade já possui configuração. Não substituí os setores, turnos nem horários. Para mudar o segmento, use a configuração visual. Para outros ajustes, envie uma nova mensagem sem solicitar a troca de segmento.');
        return true;
      }
      next = applySegmentToAnswers(next, ext.segmentId || 'geral', ext.segmentCustom || undefined);
    }

    if (ext.sectors && ext.sectors.length > 0) {
      const explicitSectors = Array.from(new Set(ext.sectors.map((s) => s.trim()).filter(Boolean)));
      if (!hasConfiguredScaleOperation(answers)) {
        // Explicitly provided sectors take precedence over a generic segment example.
        // Keep only matching suggested shifts; other shifts must be configured.
        const shifts = next.shifts.filter((shift) => explicitSectors.some((sector) =>
          sector.toLocaleLowerCase('pt-BR') === shift.sector.toLocaleLowerCase('pt-BR')));
        const shiftIds = new Set(shifts.map((shift) => shift.id));
        next = { ...next, sectors: explicitSectors, shifts, coverage: next.coverage.filter((row) => shiftIds.has(row.shift_id)) };
      } else {
        next = { ...next, sectors: Array.from(new Set([...next.sectors, ...explicitSectors])) };
      }
    }

    const validTime = (t?: string | null) => Boolean(t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t));
    const open = validTime(ext.openingTime) ? ext.openingTime! : next.opening_time;
    const close = validTime(ext.closingTime) ? ext.closingTime! : next.closing_time;
    const days =
      ext.operatingDays && ext.operatingDays.length > 0
        ? Array.from(new Set(ext.operatingDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))).sort((a, b) => a - b)
        : next.operating_days;
    const lunchEnabled = ext.lunchBreak ? Boolean(ext.lunchBreak.enabled) : next.lunch_break_enabled;
    const lunchStart = validTime(ext.lunchBreak?.start) ? ext.lunchBreak!.start! : next.lunch_break_start || '12:00';
    const lunchEnd = validTime(ext.lunchBreak?.end) ? ext.lunchBreak!.end! : next.lunch_break_end || '13:00';

    if (ext.operatingDays?.length || ext.openingTime || ext.closingTime || ext.lunchBreak) {
      const intervals = defaultIntervalsFromLegacy({
        opening_time: open,
        closing_time: close,
        lunch_break_enabled: lunchEnabled,
        lunch_break_start: lunchStart,
        lunch_break_end: lunchEnd,
      });
      const nextSchedule: DayOperatingSchedule[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
        day,
        enabled: days.includes(day),
        intervals: intervals.map((iv) => ({ ...iv })),
      }));
      next = {
        ...next,
        operating_days: days,
        operating_schedule: nextSchedule,
        opening_time: open,
        closing_time: close,
        lunch_break_enabled: lunchEnabled,
        lunch_break_start: lunchStart,
        lunch_break_end: lunchEnd,
        // Domingo e feriado são decisões independentes; preserve a opção explícita.
        holidays: next.holidays,
      };
    }

    if (ext.closedSectorDays && ext.closedSectorDays.length > 0) {
      const baseIntervals = defaultIntervalsFromLegacy({
        opening_time: next.opening_time,
        closing_time: next.closing_time,
        lunch_break_enabled: next.lunch_break_enabled,
        lunch_break_start: next.lunch_break_start || '12:00',
        lunch_break_end: next.lunch_break_end || '13:00',
      });
      const nextSectorSchedules = { ...(next.sector_schedules || {}) };
      const nextSectors = [...next.sectors];
      for (const item of ext.closedSectorDays) {
        const secName = item.sector?.trim();
        if (!secName) continue;
        if (!nextSectors.includes(secName)) nextSectors.push(secName);
        const closedSet = new Set(item.closedDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
        nextSectorSchedules[secName] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
          day,
          enabled: next.operating_days.includes(day) && !closedSet.has(day),
          intervals: baseIntervals.map((iv) => ({ ...iv })),
        }));
      }
      next = { ...next, sectors: nextSectors, sector_schedules: nextSectorSchedules };
    }

    if (ext.weeklyHours || ext.dailyMinutes) {
      const weeklyMin = ext.weeklyHours ? Math.round(ext.weeklyHours * 60) : next.weekly_minutes;
      const dailyMin = ext.dailyMinutes || (ext.weeklyHours ? Math.round((ext.weeklyHours * 60) / 5) : next.daily_minutes);
      const rebalanced = rebalanceShiftsForUnitWorkload(next.shifts, next.daily_minutes, dailyMin);
      next = {
        ...next,
        model: '5x2',
        weekly_minutes: Math.max(60, Math.min(3600, weeklyMin)),
        daily_minutes: Math.max(60, Math.min(720, dailyMin)),
        shifts: rebalanced.shifts,
      };
    }

    if(ext.restMode) next = {...next, rest_mode: ext.restMode};

    if (ext.planningMode) {
      const defaultMonth = getAvailableMonthOptions(1)[0]?.value || '';
      next = {
        ...next,
        planning_mode: ext.planningMode,
        planning_month: ext.planningMode === 'month' ? next.planning_month || defaultMonth : next.planning_month,
      };
    }

    next = { ...next, coverage: syncCoverageWithDays(next, next.operating_days, next.operating_schedule) };

    let failedNames: string[] = [];
    const suggestedSectors: string[] = [];
    if (ext.employees && ext.employees.length > 0) {
      const metadata = ext.employees.filter((x) => x.name.trim().length >= 2);
      const names = metadata.map((x) => x.name.trim());
      if (names.length > 0) {
        const createdIds = await onCreateEmployees(names);
        failedNames = names.filter((_name, idx) => !createdIds[idx]);
        const mergedIds = Array.from(new Set([...next.employee_ids, ...createdIds.filter((id): id is string => Boolean(id))]));
        const nextConfigs = { ...next.employees_config };
        const nextSex = { ...(next.unit_rules?.sex || {}) };
        const regime = defaultRegimeFor(next);
        const dailyHours = Math.round((next.daily_minutes / 60) * 100) / 100;
        const weeklyHours = Math.round((next.weekly_minutes / 60) * 100) / 100;
        // Only suggest a single sector for NEW employees whose sector was not specified.
        // Use actual shift sectors, not the first configured sector (which can leave other
        // required shifts without anyone). Preserve any existing assignment.
        const shiftSectors = Array.from(new Set(next.shifts.map(s => s.sector).filter(Boolean)));
        let suggestedIndex = 0;
        createdIds.forEach((empId, idx) => {
          if (!empId || nextConfigs[empId]) return;
          const meta = metadata[idx];
          const isFemale = meta?.sex === 'F';
          const explicitSector = meta?.sector && next.sectors.includes(meta.sector) ? meta.sector : null;
          const sec = explicitSector || shiftSectors[suggestedIndex++ % Math.max(1,shiftSectors.length)] || next.sectors[0] || 'Geral';
          if (!explicitSector) suggestedSectors.push(`${meta?.name || names[idx]} → ${sec}`);
          nextConfigs[empId] = {
            sector: sec,
            regime,
            daily_hours: dailyHours,
            weekly_hours: weeklyHours,
            sunday_rotation_1x1: isFemale,
          };
          if (meta?.sex === 'F' || meta?.sex === 'M') {
            nextSex[empId] = meta.sex;
          }
        });
        const nextShifts = buildLinkedShifts(mergedIds, nextConfigs, next.shifts, next.sectors, next.employee_shifts);
        next = {
          ...next,
          employee_ids: mergedIds,
          employees_config: nextConfigs,
          employee_shifts: nextShifts,
          unit_rules: { ...next.unit_rules, sex: nextSex },
        };
      }
    }

    onChange(next);
    const nextStage: Stage =
      failedNames.length > 0 ? 'team' : next.employee_ids.length > 0 && next.shifts.length > 0
        ? 'done'
        : ext.planningMode
          ? 'team'
          : ext.weeklyHours || ext.dailyMinutes
            ? 'period'
            : ext.operatingDays?.length || ext.openingTime
              ? 'workload'
              : 'schedule';
    const saveStep = nextStage === 'done' ? 3 : nextStage === 'team' ? 3 : nextStage === 'period' ? 2 : 1;
    if (!(await onSaveNow(next, saveStep))) return true;

    const bullets = ext.summaryItems.length > 0 ? `\n${ext.summaryItems.map((item) => `• ${item}`).join('\n')}\n` : '';
    const nextHint =
      nextStage === 'done'
        ? '\nTudo pronto! Clique em Confirmar e gerar escala 5x2 abaixo ou abra Editar detalhes se quiser revisar algum detalhe.'
        : nextStage === 'team'
          ? '\n5️⃣ Agora me diga os nomes da equipe (ex.: "Maria (mulher), João, Carlos") ou clique em "Incluir todos ativos" abaixo!'
          : nextStage === 'period'
            ? '\n4️⃣ Prefere planejar o mês inteiro (recomendado) ou semana a semana?'
            : nextStage === 'workload'
              ? '\n3️⃣ Qual jornada 5x2 vamos adotar? (Pela nova regra de 16/12/2026: 42h/sem · 8h24/dia)'
              : '\n2️⃣ Quer manter os horários sugeridos ou ajustar dias e horários?';
    const sectorNote = suggestedSectors.length ? `\nSugestão inicial de setores (revise a função de cada pessoa antes de gerar): ${suggestedSectors.join('; ')}.\n` : '';
    const faqPrefix = ext.faqAnswer ? `${ext.faqAnswer}\n\n` : '';
    pushMessages(raw, `${faqPrefix}Configuração salva:${bullets}${sectorNote}${failedNames.length ? `\nNão consegui cadastrar: ${failedNames.join(', ')}. Envie apenas esses nomes novamente.\n` : nextHint}`);
    setStage(nextStage);
    return true;
  }

  async function handleFreeText(e: React.FormEvent) {
    e.preventDefault();
    const raw = input.trim();
    if (!raw || saving || creatingTeam) return;
    setInput('');

    // Treat calculation requests as commands, never as employee names or schedule answers.
    const command = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (/\b(?:calcul\w*|ger\w*|mont\w*)\b.*\bescala\b/.test(command) && !/\b(?:nao|como|quando|por que)\b/.test(command)) {
      const pending = completionIssues(answers);
      if (pending.length || missingTeam) {
        pushMessages(raw, pending[0] || 'Vincule sua equipe antes de calcular a escala.');
        return;
      }
      setCreatingTeam(true);
      try {
        if (await onSaveNow(answers, 4, true)) {
          onComplete(true);
        } else {
          pushMessages(raw, 'Não consegui confirmar a configuração. Tente novamente antes de calcular.');
        }
      } finally {
        setCreatingTeam(false);
      }
      return;
    }

    // Interpretação local inteligente (zero tokens, resposta instantânea com sensação natural de especialista).
    setCreatingTeam(true);
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      const extracted = interpretTinaMessage(raw, stage, answers.sectors);
      if (extracted.clarification) { pushMessages(raw, extracted.clarification); return; }
      const handled = await applyTinaExtraction(raw, extracted);
      if (handled) return;
      if (extracted.faqAnswer) {
        pushMessages(raw, `${extracted.faqAnswer}\n\nPode continuar respondendo a etapa atual quando quiser!`);
        return;
      }
    } finally {
      setCreatingTeam(false);
    }

    if (stage === 'segment') {
      const matched = matchSegmentFromText(raw);
      await selectSegment(matched || 'geral', raw, matched ? undefined : raw);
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
      if (isExplicit40HourChoice(raw)) {
        await applyWorkload(raw, 2400, 480, rest);
      } else if (/\b40\b/.test(q)) {
        pushMessages(raw, 'Você deseja optar por 40h ou manter a referência de 42h? Confirme pelo botão. Nenhuma alteração feita.');
      } else if (q.includes('44') && (q.includes('compens') || q.includes('9h'))) {
        await applyWorkload(raw, 2640, 540, rest);
      } else if (q.includes('44')) {
        await applyWorkload(raw, 2640, 528, rest);
      } else if (q.includes('36')) {
        await applyWorkload(raw, 2160, 432, rest);
      } else {
        await applyWorkload(raw, 2520, 504, rest);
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
        const successfulNames = names.filter((_name, idx) => Boolean(createdIds[idx]));
        const failedNames = names.filter((_name, idx) => !createdIds[idx]);
        const merged = Array.from(new Set([...answers.employee_ids, ...createdIds.filter((id): id is string => Boolean(id))]));
        const nextConfigs = buildEmployeeConfigs(merged);
        const updated: SetupAnswers = {
          ...answers,
          employee_ids: merged,
          employees_config: nextConfigs,
          employee_shifts: buildLinkedShifts(merged, nextConfigs),
        };
        onChange(updated);
        if (!(await onSaveNow(updated, 3))) return;
        pushMessages(
          raw,
          `Cadastrei e vinculei **${successfulNames.length} colaborador(es)**${successfulNames.length ? ` (${successfulNames.join(', ')})` : ''}. ${failedNames.length ? `Não consegui cadastrar: ${failedNames.join(', ')}. Envie apenas esses nomes novamente.` : 'Confira sua equipe. Quando estiver tudo certo, vamos gerar a escala.'}`,
        );
        setStage(failedNames.length ? 'team' : 'done');
      } catch {
        pushMessages(raw, 'Não consegui cadastrar automaticamente agora — você pode usar o botão "+ Cadastrar com detalhes" abaixo.');
      } finally {
        setCreatingTeam(false);
      }
      return;
    }

    pushMessages(raw, 'Para confirmar a configuração, clique em **Confirmar e gerar escala 5x2** ou alterne para o **Modo cards** se quiser revisar algum detalhe.');
  }

  const issues = completionIssues(answers);
  const allSegments = Object.values(BUSINESS_SEGMENTS);
  const stageIdx = stage === 'done' ? CHAT_STAGES.length : CHAT_STAGES.findIndex((s) => s.id === stage);
  const missingTeam = answers.employee_ids.length === 0;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      {/* Intuitive Guided Card Header */}
      <div className="border-b border-border bg-muted/60 px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-primary text-xs font-bold text-primary-foreground">
              TI
              <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-card bg-emerald-500" />
            </div>
            <div>
              <strong className="block text-sm font-bold text-foreground">Tina · Sua assistente de escalas</strong>
              <span className="text-[11px] text-muted-foreground">
                {saving || creatingTeam ? 'Gravando suas respostas…' : 'Vamos organizar sua equipe, uma etapa de cada vez.'}
              </span>
            </div>
          </div>
          <Button type="button" variant="outline" size="sm" disabled={saving || creatingTeam} onClick={onSwitchToVisual}>
            Editar horários e detalhes
          </Button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{stage === 'done' ? 'Revise sua configuração' : CHAT_STAGES[stageIdx]?.label.replace(/^\d+\. /, '')}</span>
            <span>{Math.min(stageIdx + 1, CHAT_STAGES.length)} de {CHAT_STAGES.length}</span>
          </div>
          <div className="h-1 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label="Progresso da configuração" aria-valuemin={0} aria-valuemax={CHAT_STAGES.length} aria-valuenow={Math.min(stageIdx + 1, CHAT_STAGES.length)}>
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(stageIdx + 1, CHAT_STAGES.length) / CHAT_STAGES.length * 100}%` }} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Etapas do chat guiado">
          {CHAT_STAGES.map((st, idx) => {
            const isCurrent = stage === st.id;
            const isDone = idx < stageIdx;
            return (
              <button
                key={st.id}
                type="button"
                disabled={saving}
                onClick={() => setStage(st.id)}
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                  isCurrent
                    ? 'border-primary bg-primary text-primary-foreground'
                    : isDone
                      ? 'border-primary/30 bg-primary/10 text-foreground hover:border-primary/60'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {isDone ? '✓ ' : ''}
                {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Chat Body */}
      <div
        className="flex min-h-[100px] max-h-[34dvh] flex-col gap-3 overflow-y-auto bg-background px-3 py-3 sm:px-5"
      >
        {messages.map((m) => {
          const isUser = m.role === 'user';
          return (
            <div key={m.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line ${
                  isUser ? 'rounded-tr-none bg-accent text-foreground' : 'rounded-tl-none bg-muted/50 text-foreground'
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
      <div className="border-t border-border bg-card px-4 py-3 space-y-2.5">
        {stage === 'segment' && (
          <div className="flex flex-wrap gap-1.5">
            {allSegments.map((seg) => (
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
              onClick={() => void applyWorkload('42h/sem (8h24/dia) · Regra 16/12/2026 (EC 141/2026)', 2520, 504, 'suggest')}
              className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
            >
              ✓ 42h/sem · 8h24/dia (Regra 16/12/2026)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyWorkload('40h/sem (8h/dia) · opção da empresa', 2400, 480, 'suggest')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              40h/sem · 8h/dia (opção da empresa)
            </Button>
            <Button variant="outline"
              type="button"
              disabled={saving}
              onClick={() => void applyWorkload('36h/sem (7h12/dia) · Reduzida 5x2', 2160, 432, 'suggest')}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary"
            >
              36h/sem · 7h12/dia (Reduzida)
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
            {activeEmployees.length > 0 && (
              <Button variant="outline"
                type="button"
                disabled={saving}
                onClick={() => void selectAllEmployees()}
                className="rounded-full bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                ✓ Incluir todos ativos ({activeEmployees.length})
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
              {missingTeam && (
                <span className="block text-amber-700 dark:text-amber-300 mt-0.5">
                  Nenhum colaborador vinculado ainda — vincule a equipe antes de gerar a escala.
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {missingTeam ? (
                <Button type="button" variant="outline" size="sm" onClick={() => setStage('team')}>
                  Vincular equipe
                </Button>
              ) : null}
              <Button type="button" variant="outline" size="sm" onClick={onSwitchToVisual}>
                Revisar detalhes
              </Button>
              <Button
                type="button"
                disabled={saving || issues.length > 0 || missingTeam}
                onClick={async () => {
                  if (await onSaveNow(answers, 4, true)) onComplete(true);
                }}
              >
                <Check className="h-4 w-4 mr-1" /> Confirmar e gerar escala 5x2
              </Button>
            </div>
          </div>
        )}
      </div>

      {voiceError && <p role="alert" className="px-3 py-1 text-xs text-destructive">{voiceError}</p>}
      {listening && <p role="status" className="px-3 py-1 text-xs text-muted-foreground">Ouvindo… pare para revisar o texto antes de enviar.</p>}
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
              : 'Escreva ou fale com a Tina…'
          }
          className="h-11 min-w-0 flex-1 rounded-full bg-card px-4 text-base sm:text-sm text-foreground placeholder:text-muted-foreground outline-none border border-transparent focus:border-primary"
        />
        {voiceSupported && <Button type="button" variant="outline" size="icon" disabled={saving || creatingTeam} aria-label={listening ? 'Parar ditado' : 'Ditar resposta'} aria-pressed={listening} onClick={toggleDictation} className="h-9 w-9 shrink-0 rounded-full">
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </Button>}
        <Button variant="outline"
          type="submit"
          disabled={saving || creatingTeam || listening || !input.trim()}
          aria-label="Responder"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:bg-primary/90 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}


