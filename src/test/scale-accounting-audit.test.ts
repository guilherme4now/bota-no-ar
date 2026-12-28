import { describe, expect, it } from 'vitest';
import { makeAssignment } from '../lib/scale-planning';
import { buildAccountingSummaryCsv, buildScaleAssignmentsCsv } from '../lib/scale-holidays';
import {
  auditUnionCompliance,
  calculateOvertime,
  calculateNightReducedMinutes,
  effectiveCltMinutes,
} from '../lib/scale-union-compliance';

const emp1 = '11111111-1111-4111-8111-111111111111';
const shiftDay = { id: '33333333-3333-4333-8333-333333333331', name: 'Diurno', sector: 'Loja', start: '08:00', end: '17:00', pause: 60 };
const shiftLate = { id: '33333333-3333-4333-8333-333333333332', name: 'Fechamento', sector: 'Loja', start: '13:00', end: '22:00', pause: 60 };
const shiftEarly = { id: '33333333-3333-4333-8333-333333333333', name: 'Abertura', sector: 'Loja', start: '07:00', end: '16:00', pause: 60 };
const shiftNightExt = { id: '33333333-3333-4333-8333-333333333334', name: 'Noite 06h', sector: 'Portaria', start: '22:00', end: '06:00', pause: 60 };

describe('Accounting / DP Labor Law Audit (CLT + Súmulas TST)', () => {
  it('exports employee and shift input as text, not executable spreadsheet formulas', () => {
    const assignment = makeAssignment(emp1, shiftDay, '2026-12-21', 'America/Sao_Paulo');
    const csv = buildScaleAssignmentsCsv([assignment], new Map([[emp1, ' =1+1']]), { shiftNames: new Map([[shiftDay.id, '@SUM(1;2)']]) });
    expect(csv).toContain(";'=1+1;'@SUM(1 2);");
    const accounting = buildAccountingSummaryCsv([{
      employeeName: '+1+1', sector: '-1+1', regime: '5x2', workedDays: 1, offDays: 0, vacationDays: 0, sundaysWorked: 0, holidaysWorked: 0, regularMinutes: 480, rawNightMinutes: 0, reducedNightMinutes: 0, nightExtensionRawMinutes: 0, overtime50Minutes: 0, overtime100Minutes: 0, totalWorkedMinutes: 480,
    }], '=1+1');
    expect(accounting).toContain("'=1+1;'+1+1;'-1+1;5x2;");
  });
  it('pays worked holiday without compensatory_off as 100% overtime (Lei 605/49 Art. 9º / Súmula 146 TST)', () => {
    const holidayDate = '2026-11-20'; // Consciência Negra (sexta)
    const a = makeAssignment(emp1, shiftDay, holidayDate, 'America/Sao_Paulo');
    const specialDates = [
      { date: holidayDate, name: 'Consciência Negra', closed: false, scope: 'nacional' as const, coverage: [] },
    ];

    const ot = calculateOvertime(
      [a],
      [{ id: emp1, display_name: 'Maria' }],
      { [emp1]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } },
      undefined,
      'America/Sao_Paulo',
      { specialDates },
    );

    expect(ot[emp1]?.overtimeSundayMinutes).toBe(480); // 8h integralmente a 100%
    expect(ot[emp1]?.regularMinutes).toBe(0);
    expect(ot[emp1]?.holidayCount).toBe(1);

    // Quando há folga compensatória registrada, não gera HE 100%
    const otComp = calculateOvertime(
      [a],
      [{ id: emp1, display_name: 'Maria' }],
      { [emp1]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } },
      undefined,
      'America/Sao_Paulo',
      {
        specialDates: [
          {
            date: holidayDate,
            name: 'Consciência Negra',
            closed: false,
            scope: 'nacional',
            coverage: [],
            employee_overrides: [{ employee_id: emp1, mode: 'work', compensatory_off: true }],
          },
        ],
      },
    );
    expect(otComp[emp1]?.overtimeSundayMinutes).toBe(0);
    expect(otComp[emp1]?.regularMinutes).toBe(480);
  });

  it('classifies uncompensated Sunday work (>5 days in 5x2 week) as 100% instead of 50% (Súmula 146 TST)', () => {
    // Seg a Sex + Domingo = 6 dias trabalhados na semana 5x2 (sem folga compensatória pelo domingo)
    const weekDays = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-22'];
    const assignments = weekDays.map((d) => makeAssignment(emp1, shiftDay, d, 'America/Sao_Paulo'));

    const ot = calculateOvertime(
      assignments,
      [{ id: emp1, display_name: 'João' }],
      { [emp1]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } },
      undefined,
      'America/Sao_Paulo',
    );

    expect(ot[emp1]?.regularMinutes).toBe(2400); // 40h normais (Seg–Sex)
    expect(ot[emp1]?.overtimeSundayMinutes).toBe(480); // 8h domingo a 100%
    expect(ot[emp1]?.overtimeWeekdayMinutes).toBe(0); // não vazou para 50%
  });

  it('flags DSR + Interjornada < 35h across an off day (Súmula 110 TST)', () => {
    // Sai sábado às 22:00, folga domingo, volta segunda às 07:00 = 33h de descanso (< 35h!)
    const sat = makeAssignment(emp1, shiftLate, '2026-11-21', 'America/Sao_Paulo');
    const mon = makeAssignment(emp1, shiftEarly, '2026-11-23', 'America/Sao_Paulo');

    const report = auditUnionCompliance(
      [sat, mon],
      ['2026-11-21', '2026-11-22', '2026-11-23'],
      [{ id: emp1, display_name: 'Pedro' }],
      { [emp1]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } },
      undefined,
      { timezone: 'America/Sao_Paulo' },
    );

    const dsrCheck = report.checks.find((c) => c.id === 'dsr_35h');
    expect(dsrCheck?.status).toBe('error');
    expect(dsrCheck?.description).toContain('Pedro (33h)');

    // Quando volta às 09:00 de segunda (35h exatas), passa!
    const mon09 = makeAssignment(
      emp1,
      { ...shiftEarly, start: '09:00', end: '18:00' },
      '2026-11-23',
      'America/Sao_Paulo',
    );
    const okReport = auditUnionCompliance(
      [sat, mon09],
      ['2026-11-21', '2026-11-22', '2026-11-23'],
      [{ id: emp1, display_name: 'Pedro' }],
      { [emp1]: { regime: '5x2_8h', dailyHours: 8, weeklyHours: 40 } },
      undefined,
      { timezone: 'America/Sao_Paulo' },
    );
    expect(okReport.checks.find((c) => c.id === 'dsr_35h')?.status).toBe('passed');
  });

  it('supports optional Súmula 60 II TST night extension reduced hours past 05:00', () => {
    const a = makeAssignment(emp1, shiftNightExt, '2026-11-23', 'America/Sao_Paulo');
    // 22:00-06:00 (1h pausa centralizada 01:30-02:30): 6h noturnas (360m -> 411m) + 1h após 05h (60m -> 69m)
    const withoutExt = effectiveCltMinutes(a, 'America/Sao_Paulo', false);
    const withExt = effectiveCltMinutes(a, 'America/Sao_Paulo', true);
    expect(withoutExt).toBe(471); // 411 + 60
    expect(withExt).toBe(480); // 411 + 69
  });

  it('builds UTF-8 BOM Accounting/DP summary CSV with all required columns and Portaria 671 disclaimer', () => {
    const csv = buildAccountingSummaryCsv(
      [
        {
          employeeName: 'Ana Costa',
          sector: 'Portaria',
          regime: '5x2_8h',
          workedDays: 22,
          offDays: 8,
          vacationDays: 0,
          absenceDays: 1,
          sundaysWorked: 2,
          holidaysWorked: 1,
          regularMinutes: 9600,
          rawNightMinutes: 1800,
          reducedNightMinutes: 2057,
          nightExtensionRawMinutes: 60,
          overtime50Minutes: 120,
          overtime100Minutes: 480,
          totalWorkedMinutes: 10200,
        },
      ],
      'Novembro de 2026',
    );

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Horas Noturnas Relogio (22h-05h);Horas Noturnas Reduzidas (52m30s)');
    expect(csv).toContain('HE 50%;HE 100% (Dom/Feriado)');
    expect(csv).toContain('Novembro de 2026;Ana Costa;Portaria;5x2_8h;22;8;0;2;1;160:00;30:00;34:17;01:00;02:00;08:00;170:00;1');
    expect(csv).toContain('Ausencias Aprovadas (dias)');
    expect(csv).toContain('Portaria 671/2021 MTP');
  });
  it('uses the configured unit contract for employees without individual hours', () => {
    const a = makeAssignment(emp1, { ...shiftDay, end: '17:30' }, '2026-12-21', 'America/Sao_Paulo');
    const employees = [{id:emp1,display_name:'Maria'}];
    const rules = {daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'};
    const overtime = calculateOvertime([a],employees,{},rules,'America/Sao_Paulo');
    expect(overtime[emp1]?.regularMinutes).toBe(480);
    expect(overtime[emp1]?.overtimeWeekdayMinutes).toBe(30);
    expect(auditUnionCompliance([a],[a.date],employees,{},rules,{timezone:'America/Sao_Paulo'}).totalOvertime50Hours).toBe(0.5);
    const individual = calculateOvertime([a],employees,{[emp1]:{regime:'5x2_8h48',dailyHours:8.8,weeklyHours:44}},rules,'America/Sao_Paulo');
    expect(individual[emp1]?.overtimeWeekdayMinutes).toBe(0);
  });
  it('reuses exact night intervals without mixing unit timezone, break or mutated results', () => {
    const a = makeAssignment(emp1, shiftNightExt, '2026-11-23', 'America/Sao_Paulo');
    const first = calculateNightReducedMinutes(a.starts_at,a.ends_at,'America/Sao_Paulo',60);
    expect(first.rawNightMinutes).toBe(360);
    expect(first.nightExtensionRawMinutes).toBe(60);
    first.rawNightMinutes = 999;
    expect(calculateNightReducedMinutes(a.starts_at,a.ends_at,'America/Sao_Paulo',60).rawNightMinutes).toBe(360);
    expect(calculateNightReducedMinutes(a.starts_at,a.ends_at,'America/Sao_Paulo',30).rawNightMinutes).toBe(390);
    expect(calculateNightReducedMinutes(a.starts_at,a.ends_at,'UTC',60).rawNightMinutes).toBe(210);
  });
});
