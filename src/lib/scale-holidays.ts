import type { PlanAssignment } from './scale-planning';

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

export function exportScaleAssignmentsCsv(
  assignments: PlanAssignment[],
  employeeNames: Map<string, string>,
  filenamePrefix = 'atentai-escala-5x2',
) {
  const header = 'Data;Colaborador;Inicio;Fim;Intervalo_min;Turno';
  const rows = assignments.map((a) => {
    const name = (employeeNames.get(a.employee_id) || a.employee_id).replace(/;/g, ' ');
    const shiftLabel = (a.shift_name || a.shift_id || 'Turno').replace(/;/g, ' ');
    return `${a.date};${name};${a.starts_at};${a.ends_at};${a.break_minutes ?? 0};${shiftLabel}`;
  });
  const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
