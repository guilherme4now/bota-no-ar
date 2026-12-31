import { describe, expect, it } from 'vitest';
import { generatePlan, generatePlanWithCoverageFallback } from '../lib/scale-generator';
import { generateMonthlyPlan } from '../lib/scale-monthly';
import { analyzePlan, minimumCoveragePercent, netMinutes, weekDates, type PlanResult, type PlanningContext } from '../lib/scale-planning';
import { setupAnswersSchema } from '../lib/scale-setup';

const monday = '2027-01-04';
const uuid = (n: number) => 'aaa00000-0000-4000-8000-' + String(n).padStart(12, '0');
const days = [0,1,2,3,4,5,6];
function context(fixed = true, minimum = 6): PlanningContext {
  const shifts = [
    {id: uuid(101), name: 'Manhã', sector:'Operação', start:'06:00', end:'15:00', pause:60},
    {id: uuid(102), name: 'Tarde', sector:'Operação', start:'13:00', end:'22:00', pause:60},
  ];
  const employees = Array.from({length:40}, (_, i) => ({id:uuid(i+1), display_name:'Pessoa teste '+(i+1), active:true}));
  return {
    answers: setupAnswersSchema.parse({
      model:'5x2', sectors:['Operação'], shifts, operating_days:days,
      daily_minutes:480, weekly_minutes:2400, rest_mode:fixed?'fixed':'variable',
      employee_ids:employees.map(e=>e.id),
      employee_shifts:Object.fromEntries(employees.map((e,i)=>[e.id,[shifts[Math.floor(i/20)]!.id]])),
      fixed_rest_days:fixed?Object.fromEntries(employees.map((e,i)=>[e.id,[i%20%7,(i%20%7+1)%7]])): {},
      coverage:days.flatMap(day=>shifts.map(s=>({day,shift_id:s.id,minimum,ideal:minimum}))),
    }),
    employees, existing:[], availability:[], absences:[], vacations:[],
    timezone:'America/Sao_Paulo', setup_version:1,
    rules:{daily:480,weekly:2400,rest:660,pause:60,weeklyRest:1440,restDay:'flexible'},
  };
}
function assertWorkdays(result: PlanResult, ctx: PlanningContext, date:string) {
  expect(result.assignments).toHaveLength(200);
  expect(result.total_minutes).toBe(96000);
  for (const e of ctx.employees) {
    const rows=result.assignments.filter(a=>a.employee_id===e.id);
    expect(new Set(rows.map(a=>a.date)).size).toBe(5);
    expect(rows.reduce((n,a)=>n+netMinutes(a),0)).toBe(2400);
    expect(rows.every(a=>a.break_minutes===60 && ctx.answers.employee_shifts[e.id]?.includes(a.shift_id))).toBe(true);
    if(ctx.answers.rest_mode==='fixed')expect(result.preferences.find(p=>p.employee_id===e.id)?.off).toEqual(
      [...ctx.answers.fixed_rest_days[e.id]!].sort((a,b)=>a-b));
  }
  expect(result.assignments.every(a=>weekDates(date).includes(a.date))).toBe(true);
}
function log(name:string,start:number,result:object) {
  const elapsed=Math.round(performance.now()-start);
  console.info('[stress-40] '+name+' '+JSON.stringify({elapsed_ms:elapsed,...result}));
  return elapsed;
}

describe('Estresse 5x2: 40 colaboradores, dois turnos, operação sete dias',()=>{
  it('geração semanal com folgas fixas e cobertura completa',()=>{
    const ctx=context(true,13);
    const start=performance.now();
    const result=generatePlan(monday,ctx);
    log('fixed-week', start, {rows:result.assignments.length,coverage:result.coverage_percent,issues:result.issues.length});
    assertWorkdays(result,ctx,monday);
    expect(result.issues).toEqual([]);
    expect(result.coverage_percent).toBe(100);
    expect(analyzePlan(result.assignments,monday,ctx).issues).toEqual([]);
  },30_000);
  it('geração semanal com folgas variáveis e demanda atendível',()=>{
    const ctx=context(false,13);
    const start=performance.now();
    const result=generatePlan(monday,ctx);
    log('variable-week',start,{rows:result.assignments.length,coverage:result.coverage_percent,issues:result.issues.length});
    assertWorkdays(result,ctx,monday);
    expect(result.issues).toEqual([]);
    expect(result.coverage_percent).toBe(100);
  },30_000);
  it('geração semanal com folgas variáveis e déficit real de cobertura',()=>{
    const ctx=context(false,16);
    const start=performance.now();
    const result=generatePlanWithCoverageFallback(monday,ctx);
    log('variable-understaffed',start,{rows:result.assignments.length,coverage:result.coverage_percent,issues:result.issues.length});
    assertWorkdays(result,ctx,monday);
    expect(result.coverage_percent).toBeLessThan(100);
    expect(result.issues).toEqual(result.coverage_issues);
    expect(result.issues.length).toBeGreaterThan(0);
  },30_000);
  it('geração mensal com histórico acumulado e os 40 colaboradores',()=>{
    const ctx=context(true,13);
    const progress:number[]=[];
    const start=performance.now();
    const result=generateMonthlyPlan('2027-01',ctx,0,(week)=>progress.push(week));
    log('fixed-month',start,{weeks:result.mondays.length,rows:result.allAssignments.length,coverage:result.overallCoveragePercent,issues:result.issues.length});
    expect(result.issues).toEqual([]);
    expect(result.overallCoveragePercent).toBe(100);
    expect(progress).toHaveLength(result.mondays.length);
    expect(result.allAssignments).toHaveLength(200*result.mondays.length);
    const history=[...ctx.existing];
    for(const week of result.mondays) {
      const summary=result.weeklySummaries[week]!;
      const chained={...ctx,existing:[...history]};
      assertWorkdays(summary,chained,week);
      expect(analyzePlan(summary.assignments,week,chained).issues).toEqual([]);
      history.push(...summary.assignments.map(a=>({...a,status:'confirmed'})));
    }
  },60_000);
  it('gera mês com déficit real sem relaxar jornada, folgas ou vínculos',()=>{
    const ctx=context(true,16);
    const start=performance.now();
    const result=generateMonthlyPlan('2027-01',ctx);
    log('fixed-month-understaffed',start,{weeks:result.mondays.length,rows:result.allAssignments.length,coverage:result.overallCoveragePercent,issues:result.issues.length});
    expect(result.usedBestEffortFallback).toBe(true);
    expect(result.overallCoveragePercent).toBeGreaterThan(0);
    expect(result.overallCoveragePercent).toBeLessThan(100);
    const history=[...ctx.existing];
    for(const week of result.mondays){
      const summary=result.weeklySummaries[week]!;
      const chained={...ctx,existing:[...history]};
      assertWorkdays(summary,chained,week);
      const reviewed=analyzePlan(summary.assignments,week,chained);
      expect(reviewed.issues).toEqual(reviewed.coverage_issues);
      expect(reviewed.issues.length).toBeGreaterThan(0);
      history.push(...summary.assignments.map(a=>({...a,status:'confirmed'})));
    }
  },60_000);
  it('não cria turnos nem inventa vínculos para uma configuração inválida',()=>{
    const ctx=context();
    ctx.answers.employee_shifts[ctx.employees[0]!.id]=[];
    expect(()=>generatePlanWithCoverageFallback(monday,ctx)).toThrow(/Vincule/);
    const result=generateMonthlyPlan('2027-01',ctx);
    expect(result.allAssignments).toEqual([]);
    expect(result.overallCoveragePercent).toBe(0);
    expect(result.issues.length).toBe(result.mondays.length);
  },30_000);
});

describe('Cobertura honesta com equipe limitada',()=>{
  it('não arredonda cobertura incompleta para 100%',()=>{
    expect(minimumCoveragePercent([{date:monday,shift_id:uuid(101),minimum:300,ideal:300,actual:299}])).toBe(99);
  });
  it('distribui o déficit de dez pessoas em sete turnos sem criar vínculos ou dias extras',()=>{
    const ctx=context(false);
    const minima=[2,3,1,1,1,1,1];
    const shifts=minima.map((_,i)=>({id:uuid(101+i),name:'Posto '+i,sector:'Operação',start:'08:00',end:'17:00',pause:60}));
    const employees=ctx.employees.slice(0,10);
    const links=minima.flatMap((count,i)=>Array.from({length:count},()=>shifts[i]!.id));
    ctx.employees=employees;
    ctx.answers=setupAnswersSchema.parse({...ctx.answers,shifts,employee_ids:employees.map(e=>e.id),
      employee_shifts:Object.fromEntries(employees.map((e,i)=>[e.id,[links[i]]])),
      coverage:days.flatMap(day=>shifts.map((s,i)=>({day,shift_id:s.id,minimum:minima[i],ideal:minima[i]}))),
    });
    const result=generatePlanWithCoverageFallback(monday,ctx);
    expect(result.assignments).toHaveLength(50);
    expect(result.coverage_percent).toBe(71);
    expect(result.coverage.reduce((n,r)=>n+Math.max(0,r.minimum-r.actual),0)).toBe(20);
    for(const date of weekDates(monday))expect(result.coverage.filter(r=>r.date===date).reduce((n,r)=>n+Math.max(0,r.minimum-r.actual),0)).toBeLessThanOrEqual(4);
    for(const e of employees){
      const rows=result.assignments.filter(a=>a.employee_id===e.id);
      expect(rows).toHaveLength(5);
      expect(rows.every(a=>ctx.answers.employee_shifts[e.id]?.includes(a.shift_id))).toBe(true);
    }
  },30_000);
});

describe('Estresse de contratos de 42 horas na transição', () => {
  it('gera 200 turnos de 8h24, cinco dias por pessoa e cobertura integral com 40 colaboradores', () => {
    const ctx = context(true, 13);
    ctx.answers = setupAnswersSchema.parse({
      ...ctx.answers,
      daily_minutes: 504,
      weekly_minutes: 2520,
      shifts: [
        { id: uuid(101), name: 'Manhã', sector: 'Operação', start: '06:00', end: '15:24', pause: 60 },
        { id: uuid(102), name: 'Tarde', sector: 'Operação', start: '12:36', end: '22:00', pause: 60 },
      ],
      employees_config: Object.fromEntries(ctx.employees.map(e => [e.id, {
        sector: 'Operação', regime: '5x2_8h24', daily_hours: 8.4, weekly_hours: 42,
      }])),
    });
    ctx.rules = { ...ctx.rules, daily: 504, weekly: 2520 };
    const start = performance.now();
    const result = generatePlan(monday, ctx);
    log('42h-fixed-week', start, {rows: result.assignments.length, coverage: result.coverage_percent, issues: result.issues.length});
    expect(result.assignments).toHaveLength(200);
    expect(result.total_minutes).toBe(100800);
    expect(result.coverage_percent).toBe(100);
    expect(result.issues).toEqual([]);
    for (const employee of ctx.employees) {
      const shifts = result.assignments.filter(a => a.employee_id === employee.id);
      expect(new Set(shifts.map(a => a.date)).size).toBe(5);
      expect(shifts.every(a => netMinutes(a) === 504 && a.break_minutes === 60)).toBe(true);
      expect(shifts.reduce((sum, a) => sum + netMinutes(a), 0)).toBe(2520);
    }
    expect(analyzePlan(result.assignments, monday, ctx).issues).toEqual([]);
  }, 30_000);
});
