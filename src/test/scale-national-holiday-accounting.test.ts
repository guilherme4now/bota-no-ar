import {describe,it,expect} from 'vitest';
import {calculateOvertime,auditUnionCompliance} from '../lib/scale-union-compliance';
import type {PlanAssignment} from '../lib/scale-planning';

const employee={id:'00000000-0000-4000-8000-000000000001',display_name:'Pessoa teste'};
const shift=(date:string):PlanAssignment=>({employee_id:employee.id,shift_id:'00000000-0000-4000-8000-000000000002',date,starts_at:date+'T11:00:00Z',ends_at:date+'T20:00:00Z',break_minutes:60});

describe('Feriados fixos nacionais no cálculo contábil',()=>{
 it('reconhece Natal sem cadastro manual e sinaliza compensação pendente',()=>{
  const assignments=[shift('2026-12-25')];
  const detail=calculateOvertime(assignments,[employee])[employee.id]!;
  expect(detail.holidayCount).toBe(1);
  expect(detail.holidayWorkedMinutes).toBe(480);
  expect(detail.overtimeSundayMinutes).toBe(480);
  expect(auditUnionCompliance(assignments,['2026-12-25'],[employee]).checks.find(c=>c.id==='holidays_100')?.status).toBe('warning');
 });
 it('mantém a compensação explicitamente cadastrada sem apagar o feriado',()=>{
  const detail=calculateOvertime([shift('2027-01-01')],[employee],{},undefined,'America/Sao_Paulo',{specialDates:[{
   date:'2027-01-01',name:'Ano novo',closed:false,scope:'nacional',coverage:[],employee_overrides:[{employee_id:employee.id,mode:'default',compensatory_off:true}]
  }]})[employee.id]!;
  expect(detail.holidayCount).toBe(1);
  expect(detail.overtimeSundayMinutes).toBe(0);
  expect(detail.regularMinutes).toBe(480);
 });
 it('não confunde evento interno com feriado nem permite apagar feriado nacional com evento',()=>{
  const detail=calculateOvertime([shift('2026-12-24'),shift('2026-12-25')],[employee],{},undefined,'America/Sao_Paulo',{specialDates:[
   {date:'2026-12-24',name:'Evento',closed:false,scope:'empresa',coverage:[]},
   {date:'2026-12-25',name:'Evento',closed:false,scope:'empresa',coverage:[]}
  ]})[employee.id]!;
  expect(detail.holidayCount).toBe(1);
  expect(detail.overtimeSundayMinutes).toBe(480);
 });
});
