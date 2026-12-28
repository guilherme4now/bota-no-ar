import { describe, expect, it } from 'vitest';
import { createScaleDemoContext } from '../lib/scale-demo';
import { generateMonthlyPlan, analyzeMonthlyPlan, getMonthDays } from '../lib/scale-monthly';
import { generatePlanWithCoverageFallback } from '../lib/scale-generator';
import { employeeEffectiveLimits, makeAssignment, weekDates, type StoredPlan } from '../lib/scale-planning';
import { monthlyCommitSteps, publicationCompatibilityIssues } from '../lib/scale-publication';
import { SCALE_PLANNING_START, SCALE_CUTOFF_PUBLICATION_MESSAGE, assignmentsBeforePlanningStart } from '../lib/scale-planning-period';

const context = () => ({...createScaleDemoContext(), planningStart: SCALE_PLANNING_START, launchCutoffPublicationReady: true});

describe('Início operacional da escala em 16/12/2026', () => {
  it('calcula somente 16 a 31 de dezembro, sem cobranças de cobertura anteriores, e preserva semanas completas seguintes', () => {
    const ctx = context();
    const result = generateMonthlyPlan('2026-12', ctx);
    expect(result.dates).toHaveLength(16);
    expect(result.dates[0]).toBe('2026-12-16');
    expect(result.dates.at(-1)).toBe('2026-12-31');
    expect(result.mondays).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
    expect(result.issues).toEqual([]);
    expect(result.overallCoveragePercent).toBe(100);
    expect(assignmentsBeforePlanningStart(result.allAssignments, ctx.timezone)).toBe(false);
    for (const [i, monday] of result.mondays.entries()) {
      const summary = result.weeklySummaries[monday]!;
      expect(summary.coverage.every(row => row.date >= SCALE_PLANNING_START)).toBe(true);
      for (const employee of ctx.employees) {
        expect(summary.assignments.filter(row => row.employee_id === employee.id)).toHaveLength(i === 0 ? 3 : 5);
      }
      expect(publicationCompatibilityIssues(summary.assignments, monday, ctx)).toEqual([]);
    }
    expect(analyzeMonthlyPlan(result.mondays, result.allAssignments, ctx).flatMap(s => s.issues)).toEqual([]);
    expect(getMonthDays('2027-01', SCALE_PLANNING_START)).toHaveLength(31);
  });
  it('reutiliza a semana publicada de 28/12 a 03/01 sem duplicar turnos ou impedir janeiro', () => {
    const ctx = context();
    const december = generateMonthlyPlan('2026-12', ctx);
    const summary = december.weeklySummaries['2026-12-28']!;
    const published: StoredPlan = {id:'published-boundary',period_start:'2026-12-28',status:'published',version:2,setup_version:ctx.setup_version,created_at:'',assignments:summary.assignments,summary};
    const januaryContext = {...ctx,existing:december.allAssignments.map(row=>({...row,status:'published'}))};
    const january = generateMonthlyPlan('2027-01', januaryContext, 0, undefined, [published]);
    expect(january.dates).toHaveLength(31);
    expect(january.issues).toEqual([]);
    expect(january.publishedMondays).toEqual(['2026-12-28']);
    expect(january.weeklySummaries['2026-12-28']?.assignments).toEqual(published.assignments);
    expect(january.allAssignments.filter(row=>weekDates('2026-12-28').includes(row.date))).toEqual(published.assignments);
    const steps=monthlyCommitSteps(january.mondays,january.allAssignments,[published]);
    expect(steps[0]).toMatchObject({skip:true,planId:published.id});
    expect(steps.slice(1).every(step=>!step.skip&&step.assignments.length>0)).toBe(true);
    expect(()=>generateMonthlyPlan('2027-01',januaryContext,0,undefined,[published,{...published,id:'duplicate'}])).toThrow('duplicidade');
  });
  it('não gera semanas inteiramente anteriores ao início e rejeita datas adulteradas', () => {
    const ctx = context();
    expect(() => generatePlanWithCoverageFallback('2026-12-07', ctx)).toThrow('16/12/2026');
    expect(() => generateMonthlyPlan('2026-11', ctx)).toThrow('16/12/2026');
    const bad = makeAssignment(ctx.employees[0]!.id, ctx.answers.shifts[0]!, '2026-12-15', ctx.timezone);
    expect(publicationCompatibilityIssues([bad], '2026-12-14', ctx)).toEqual(['Não é permitido publicar turnos anteriores a 16/12/2026.']);
    expect(assignmentsBeforePlanningStart([{...bad, date: '2026-12-16'}], ctx.timezone)).toBe(true);
  });
  it('não libera publicação parcial sem migração do Supabase, sem afetar as semanas seguintes', () => {
    const ctx = {...context(), launchCutoffPublicationReady: false};
    const first = generatePlanWithCoverageFallback('2026-12-14', ctx);
    expect(first.issues).toEqual([]);
    expect(publicationCompatibilityIssues(first.assignments, '2026-12-14', ctx)).toEqual([SCALE_CUTOFF_PUBLICATION_MESSAGE]);
    const next = generatePlanWithCoverageFallback('2026-12-21', ctx);
    expect(publicationCompatibilityIssues(next.assignments, '2026-12-21', ctx)).toEqual([]);
  });
  it('contabiliza horas reais anteriores sem criar novos turnos nesses dias', () => {
    const ctx = context();
    const employee = ctx.employees[0]!;
    const shift = ctx.answers.shifts[0]!;
    ctx.existing = ['2026-12-14','2026-12-15'].map(date => ({...makeAssignment(employee.id, shift, date, ctx.timezone), status:'confirmed'}));
    const limits = employeeEffectiveLimits(employee.id, weekDates('2026-12-14'), ctx);
    expect(limits.historicalWeeklyMinutes).toBe(1008);
    expect(limits.requiredWorkdays).toBe(3);
    const summary = generatePlanWithCoverageFallback('2026-12-14', ctx);
    expect(summary.issues).toEqual([]);
    expect(assignmentsBeforePlanningStart(summary.assignments, ctx.timezone)).toBe(false);
  });
});
