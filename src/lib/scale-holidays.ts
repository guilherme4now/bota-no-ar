import { formatInTimeZone } from 'date-fns-tz';
import type { PlanAssignment } from './scale-planning';
import { shiftDurationDetails } from './scale-setup';

export type HolidayScope = 'nacional' | 'estadual' | 'municipal' | 'comemorativa' | 'empresa';

export interface HolidayItem {
  date: string; // YYYY-MM-DD
  name: string;
  scope: HolidayScope;
}

export function getNationalHolidaysBR(year: number): HolidayItem[] {
  return [
    { date: `${year}-01-01`, name: 'Confraternização Universal', scope: 'nacional' },
    { date: `${year}-04-21`, name: 'Tiradentes', scope: 'nacional' },
    { date: `${year}-05-01`, name: 'Dia do Trabalho', scope: 'nacional' },
    { date: `${year}-09-07`, name: 'Independência do Brasil', scope: 'nacional' },
    { date: `${year}-10-12`, name: 'Nossa Senhora Aparecida', scope: 'nacional' },
    { date: `${year}-11-02`, name: 'Finados', scope: 'nacional' },
    { date: `${year}-11-15`, name: 'Proclamação da República', scope: 'nacional' },
    { date: `${year}-11-20`, name: 'Dia Nacional de Zumbi e da Consciência Negra', scope: 'nacional' },
    { date: `${year}-12-25`, name: 'Natal', scope: 'nacional' },
  ];
}

function formatHM(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${h}h`;
}

/** Preserve plain text and prevent employee-controlled spreadsheet formulas. */
function csvText(value: string): string {
  const cleaned = value.replace(/[;\r\n]+/g, ' ').trim();
  const safe = /^[=+@\-\t]/.test(cleaned) ? `'${cleaned}` : cleaned;
  return safe.includes('"') ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface CsvExportOptions {
  shiftNames?: Map<string, string>;
  timezone?: string;
}

export function buildScaleAssignmentsCsv(
  assignments: PlanAssignment[],
  employeeNames: Map<string, string>,
  options: CsvExportOptions = {},
): string {
  const timezone = options.timezone || 'America/Sao_Paulo';
  const shiftNames = options.shiftNames;
  const header = 'Data;Colaborador;Turno;Entrada;Saida;Intervalo_min;Duracao_Relogio;Equiv_CLT_Noturno';
  const sorted = [...assignments].sort((a, b) =>
    a.date.localeCompare(b.date) ||
    a.starts_at.localeCompare(b.starts_at) ||
    (employeeNames.get(a.employee_id) || a.employee_id).localeCompare(employeeNames.get(b.employee_id) || b.employee_id),
  );
  const rows = sorted.map((a) => {
    const dateBr = /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date.split('-').reverse().join('/') : a.date;
    const name = csvText(employeeNames.get(a.employee_id) || a.employee_id);
    const shiftLabel = csvText(shiftNames?.get(a.shift_id) || a.shift_id || 'Turno');
    const startLocal = formatInTimeZone(a.starts_at, timezone, 'HH:mm');
    const endLocal = formatInTimeZone(a.ends_at, timezone, 'HH:mm');
    const pause = a.break_minutes ?? 0;
    const details = shiftDurationDetails(startLocal, endLocal, pause);
    const clockLabel = formatHM(details.clockMinutes);
    const cltLabel = details.isNight ? formatHM(details.cltEquivalentMinutes) : '-';
    return `${dateBr};${name};${shiftLabel};${startLocal};${endLocal};${pause};${clockLabel};${cltLabel}`;
  });
  return `\uFEFF${[header, ...rows].join('\r\n')}`;
}

export function exportScaleAssignmentsCsv(
  assignments: PlanAssignment[],
  employeeNames: Map<string, string>,
  filenamePrefix = 'atentai-escala-5x2',
  options: CsvExportOptions = {},
) {
  const csv = buildScaleAssignmentsCsv(assignments, employeeNames, options);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export interface AccountingSummaryRow {
  employeeName: string;
  sector: string;
  regime: string;
  workedDays: number;
  offDays: number;
  vacationDays: number;
  absenceDays?: number;
  sundaysWorked: number;
  holidaysWorked: number;
  regularMinutes: number;
  rawNightMinutes: number;
  reducedNightMinutes: number;
  nightExtensionRawMinutes: number;
  overtime50Minutes: number;
  overtime100Minutes: number;
  totalWorkedMinutes: number;
}

export function buildAccountingSummaryCsv(rows: AccountingSummaryRow[], periodLabel: string): string {
  const clean = csvText;
  const fmtHM = (mins: number) => {
    const safe = Math.max(0, Math.round(mins));
    const h = Math.floor(safe / 60);
    const m = safe % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };
  const header = [
    'Periodo',
    'Colaborador',
    'Setor',
    'Regime',
    'Dias Trabalhados',
    'Folgas',
    'Ferias',
    'Domingos Trabalhados',
    'Feriados Trabalhados',
    'Horas Normais (CLT)',
    'Horas Noturnas Relogio (22h-05h)',
    'Horas Noturnas Reduzidas (52m30s)',
    'Prorrogacao Pos-05h (Sumula 60 II)',
    'HE 50%',
    'HE 100% (Dom/Feriado)',
    'Total Horas Previstas (CLT)',
    'Ausencias Aprovadas (dias)',
  ].join(';');

  const lines = rows.map((r) =>
    [
      clean(periodLabel),
      clean(r.employeeName),
      clean(r.sector),
      clean(r.regime),
      String(r.workedDays),
      String(r.offDays),
      String(r.vacationDays),
      String(r.sundaysWorked),
      String(r.holidaysWorked),
      fmtHM(r.regularMinutes),
      fmtHM(r.rawNightMinutes),
      fmtHM(r.reducedNightMinutes),
      fmtHM(r.nightExtensionRawMinutes),
      fmtHM(r.overtime50Minutes),
      fmtHM(r.overtime100Minutes),
      fmtHM(r.totalWorkedMinutes),
      String(r.absenceDays ?? 0),
    ].join(';'),
  );

  const note =
    'OBSERVACAO;Estimativa de jornada prevista (Escala 5x2). Intervalos posicionados por estimativa; conferir trabalho que atravessa a meia-noite e semanas de transicao. Nao substitui registro de ponto eletronico (Portaria 671/2021 MTP) nem folha de pagamento/eSocial. Conferir CCT aplicavel.';

  return `\uFEFF${[header, ...lines, '', note].join('\r\n')}`;
}

export function exportAccountingSummaryCsv(
  rows: AccountingSummaryRow[],
  periodLabel: string,
  filenamePrefix = 'atentai-resumo-contabil-5x2',
) {
  const csv = buildAccountingSummaryCsv(rows, periodLabel);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
