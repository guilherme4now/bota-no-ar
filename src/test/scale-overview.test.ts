import { describe, expect, it } from 'vitest';
import { scaleOverviewMetrics, readOverviewList } from '@/lib/scale/scale-overview';

describe('painel da escala', () => {
  it('não confunde propostas, colaboradores ou turnos noturnos com presença', () => {
    const data = {employees:[{id:'a',active:true},{id:'b',active:true},{id:'c',active:false}],shifts:[
      {employee_id:'a',starts_at:'2026-12-17T23:00:00-03:00',ends_at:'2026-12-18T07:00:00-03:00',status:'published'},
      {employee_id:'a',starts_at:'2026-12-18T18:00:00-03:00',ends_at:'2026-12-18T22:00:00-03:00',status:'published'},
      {employee_id:'b',starts_at:'2026-12-18T08:00:00-03:00',ends_at:'2026-12-18T16:00:00-03:00',status:'draft'},
      {employee_id:'b',starts_at:'2026-12-19T00:00:00-03:00',ends_at:'2026-12-19T08:00:00-03:00',status:'published'}
    ],requests:[{status:'pending'},{status:'approved'}],conflicts:[{severity:'error'},{severity:'warning'}]};
    expect(scaleOverviewMetrics(data,'America/Sao_Paulo',new Date('2026-12-18T04:00:00Z'))).toMatchObject({today:'2026-12-18',activeEmployees:2,scheduledToday:1,todayShifts:2,upcomingShifts:3,pendingRequests:1,criticalAlerts:1});
  });
  it('não transforma erros ou respostas inválidas em zero', async () => {
    await expect(readOverviewList(new Response('{}',{status:503}))).rejects.toThrow();
    await expect(readOverviewList(Response.json({data:null}))).rejects.toThrow();
    await expect(readOverviewList(Response.json({data:[]}))).resolves.toEqual([]);
  });
});
