import {describe,it,expect,vi} from 'vitest';
import {render,screen,fireEvent} from '@testing-library/react';
import ScaleUnitRulesEditor from '../legacy/ScaleUnitRulesEditor';
import {setupAnswersSchema} from '../lib/scale-setup';
const a1='00000000-0000-4000-8000-000000000001',a2='00000000-0000-4000-8000-000000000002';
const emp=(id:string,n:string)=>({id,display_name:n,job_title:'',active:true,phone:null});
describe('ScaleUnitRulesEditor',()=>{
 it('adiciona grupo que não folga junto e informa conflito de descanso',()=>{
  const onChange=vi.fn();
  const answers=setupAnswersSchema.parse({employee_ids:[a1,a2]});
  render(<ScaleUnitRulesEditor answers={answers} employees={[emp(a1,'Alcione'),emp(a2,'Ouvander')]} onChange={onChange}/>);
  fireEvent.click(screen.getAllByText('Adicionar grupo')[0]!);
  expect(onChange.mock.calls[0]![0].unit_rules.never_off_together[0].employee_ids).toEqual([a1,a2]);
  fireEvent.change(screen.getByLabelText('Domingos de folga por mês dos homens'),{target:{value:'2'}});
  expect(onChange.mock.calls[1]![0].unit_rules.sunday_off.men_per_month).toBe(2);
 });
});
