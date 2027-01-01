import { describe, it, expect } from 'vitest';
import { computeAlerts, summarize, toCSV, type CentralRecord } from '@/lib/protege/central';
const pol=(id:string,end:string,assetId:string|null='a1',insurer='X'):CentralRecord=>({id,kind:'policy',assetId,updatedAt:'',details:{type:'Automotivo',insurer,number:'',holder:'',start:'2026-01-01',end,premium:1000,insuredValue:50000,deductible:2000,coverages:'',exclusions:'',beneficiaries:'',alertDays:30}});
const pay=(id:string,due:string,paidAt=''):CentralRecord=>({id,kind:'payment',assetId:null,updatedAt:'',details:{description:'IPVA',category:'IPVA',due,amount:300,paidAt,policyId:''}});
const asset={id:'a1',name:'Carro',value:60000,hasReceipt:true};
const today='2026-11-23';
describe('alertas do Protege',()=>{
  it('marca seguro vencido como prioridade alta',()=>{expect(computeAlerts([pol('p','2026-11-01')],[asset],today).find(a=>a.id==='exp-p')?.level).toBe('alta');});
  it('avisa renovação dentro da antecedência configurada',()=>{expect(computeAlerts([pol('p','2026-12-10')],[asset],today).some(a=>a.id==='soon-p')).toBe(true);});
  it('aponta bem sem apólice vigente',()=>{expect(computeAlerts([],[asset],today).some(a=>a.id==='nocover-a1')).toBe(true);});
  it('detecta pagamento atrasado e ignora pago',()=>{const al=computeAlerts([pay('x','2026-11-01'),pay('y','2026-11-01','2026-11-02')],[],today);expect(al.map(a=>a.id)).toEqual(['late-x']);});
  it('detecta possível cobertura duplicada',()=>{expect(computeAlerts([pol('p','2027-06-01'),pol('q','2027-06-01','a1','Y')],[asset],today).some(a=>a.id.startsWith('dup-'))).toBe(true);});
  it('soma somente apólices vigentes e gastos pagos no mês',()=>{const s=summarize([pol('p','2027-01-01'),pol('q','2026-01-02'),pay('x','2026-11-05','2026-11-05')],today);expect(s.activePolicies).toBe(1);expect(s.insuredTotal).toBe(50000);expect(s.monthSpend).toBe(300);});
  it('não trata apólice futura como cobertura vigente ou renovação atual',()=>{
    const future=pol('f','2026-12-10');
    if(future.kind!=='policy')throw new Error('fixture inválida');
    future.details.start='2026-12-01';
    const alerts=computeAlerts([future],[asset],today);
    expect(alerts.some(a=>a.id==='nocover-a1')).toBe(true);
    expect(alerts.some(a=>a.id==='soon-f')).toBe(false);
    expect(summarize([future],today)).toMatchObject({activePolicies:0,expiring:0,insuredTotal:0});
  });
  it('neutraliza fórmulas no CSV',()=>{expect(toCSV([{a:'=SOMA(1)'}])).toContain(`"'=SOMA(1)"`);});
});
