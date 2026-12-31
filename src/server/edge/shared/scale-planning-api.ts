import type { Json } from '../../../integrations/supabase/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { addDays, format, parseISO, endOfMonth, startOfWeek } from 'date-fns';
import { completionIssues, scaleSetupEmployeeIds, setupAnswersSchema, type SetupAnswers } from '../../../lib/scale-setup';
import { analyzePlan, assignmentSchema, completeCoverage, coverageSchema, makeAssignment, weekDates, type PlanningContext } from '../../../lib/scale-planning';
import { generatePlanWithCoverageFallback } from '../../../lib/scale-generator';
import { restConfigurationIssues } from '../../../lib/scale-rest';
import { specialDateIssues } from '../../../lib/scale-special-dates';
import { publicationCompatibilityIssues } from '../../../lib/scale-publication';
import { SCALE_PLANNING_START, SCALE_CUTOFF_DB_VERSION, assertPlanningWeek, assignmentsBeforePlanningStart, planningDateForWeek, isPartialLaunchWeek } from '../../../lib/scale-planning-period';
import { extractCrmMeta, isArchivedCrmRecord, SCALE_REGIME_HOURS } from '../../../legacy/lib/scaleCrm';
const scope=z.object({company_id:z.string().uuid(),unit_id:z.string().uuid()});
const inputSchema=scope.extend({action:z.enum(['configure','special_dates','generate','save','publish']),confirmed:z.boolean().default(false),period_start:z.string().optional(),shifts:setupAnswersSchema.shape.shifts.optional(),coverage:coverageSchema.optional(),employee_shifts:z.record(z.string().uuid(),z.array(z.string().uuid()).max(16)).optional(),rest_mode:setupAnswersSchema.shape.rest_mode.optional(),fixed_rest_days:setupAnswersSchema.shape.fixed_rest_days.optional(),special_dates:setupAnswersSchema.shape.special_dates.optional(),setup_version:z.number().int().optional(),plan_id:z.string().uuid().nullable().optional(),version:z.number().int().optional(),assignments:z.array(assignmentSchema).max(1500).optional(),variation:z.number().int().min(0).max(20).default(0),week_index:z.number().int().min(0).max(10).default(0)});
/** Use deterministic pages so large teams never silently lose history at the API row cap. */
async function readShiftWindow(client:SupabaseClient,companyId:string,unitId:string,from:string,to:string):Promise<PlanningContext['existing']>{
 const rows:PlanningContext['existing']=[];
 const pageSize=500;
 for(let offset=0;;offset+=pageSize){
  const result=await client.from('scale_shifts').select('employee_id,starts_at,ends_at,break_minutes,status,sector_name',{count:'exact'}).eq('unit_id',unitId).eq('company_id',companyId).neq('status','cancelled').gte('ends_at',from).lte('starts_at',to).order('id',{ascending:true}).range(offset,offset+pageSize-1);
  if(result.error||!Array.isArray(result.data))throw new Error('Não foi possível verificar todos os turnos existentes.');
  rows.push(...result.data);
  if(result.count!=null&&rows.length>=result.count)return rows;
  if(result.data.length<pageSize){
   if(result.count!=null&&rows.length<result.count)throw new Error('O histórico de turnos está incompleto. Tente novamente.');
   return rows;
  }
 }
}
async function loadContext(client:SupabaseClient,companyId:string,unitId:string,monday?:string,includeRecentShifts=false,monthWindow?:{firstMonday:string;lastMonday:string}):Promise<PlanningContext>{
 const [setup,unit,employees,availability,requests,rules]=await Promise.all([
 client.from('scale_setup_configs').select('*').eq('unit_id',unitId).eq('company_id',companyId).is('deleted_at',null).maybeSingle(),client.from('company_units').select('timezone').eq('id',unitId).eq('company_id',companyId).single(),client.from('scale_employees').select('id,display_name,active,scale_crm_records(stage,notes,deleted_at)').eq('unit_id',unitId).eq('company_id',companyId),client.from('scale_employee_availability').select('employee_id,day_of_week,start_time,end_time,is_available').eq('unit_id',unitId).eq('company_id',companyId),client.from('scale_shift_requests').select('requester_employee_id,requested_starts_at,requested_ends_at,request_type').eq('unit_id',unitId).eq('company_id',companyId).eq('status','approved').in('request_type',['time_off','unavailability']),client.from('scale_rules').select('*').eq('unit_id',unitId).eq('company_id',companyId).eq('is_current',true).maybeSingle()]);
 for(const result of [setup,unit,employees,availability,requests,rules])if(result.error)throw new Error('Não foi possível consultar todos os dados da escala.');
 if(!unit.data)throw new Error('Unidade não encontrada.');
 if(!setup.data||setup.data.status!=='completed')throw new Error('Conclua a configuração guiada antes de planejar.');
 const answers=setupAnswersSchema.parse(setup.data.answers);const issues=completionIssues(answers);if(issues.length)throw new Error(issues.join(' '));
 const unitEmployeeIds=new Set((employees.data||[]).map(e=>e.id));
 if(scaleSetupEmployeeIds(answers).some(id=>!unitEmployeeIds.has(id)))throw new Error('A configuração contém colaboradores que não pertencem à unidade ou não puderam ser consultados. Revise os vínculos antes de planejar.');
 const normalizedEmployees=(employees.data||[]).map((e:any)=>{
  const crm=Array.isArray(e.scale_crm_records)?e.scale_crm_records[0]:e.scale_crm_records;
  const archived=isArchivedCrmRecord(crm);
  if(!archived&&crm?.notes&&!answers.employees_config[e.id]){
   const meta=extractCrmMeta(crm.notes);
   if(meta.regime&&meta.regime in SCALE_REGIME_HOURS){
    const h=SCALE_REGIME_HOURS[meta.regime]??{daily_hours:8.4,weekly_hours:42};
    answers.employees_config[e.id]={sector:meta.sector||'Geral',regime:meta.regime as SetupAnswers['employees_config'][string]['regime'],daily_hours:h.daily_hours,weekly_hours:h.weekly_hours,...(meta.sex==='F'?{sunday_rotation_1x1:true}:{})};
   }
  }
  return {id:e.id,display_name:e.display_name,active:Boolean(e.active)&&!archived};
 });
 let existing:PlanningContext['existing']=[];
 if(monday||monthWindow){
  const first=monthWindow?.firstMonday??monday!;
  const last=monthWindow?.lastMonday??monday!;
  const from=format(addDays(parseISO(first),-43),'yyyy-MM-dd');
  const to=format(addDays(parseISO(last),15),'yyyy-MM-dd');
  existing=await readShiftWindow(client,companyId,unitId,from,to);
 }else if(includeRecentShifts){
  const today=format(new Date(),'yyyy-MM-dd');
  existing=await readShiftWindow(client,companyId,unitId,format(addDays(parseISO(today),-43),'yyyy-MM-dd'),format(addDays(parseISO(today),60),'yyyy-MM-dd'));
 }
 const vacationResult=await client.from('scale_vacations').select('*').eq('company_id',companyId).eq('unit_id',unitId).eq('status','approved');
 if(vacationResult.error)throw new Error('Não foi possível consultar férias aprovadas.');
 const r=rules.data;if(r&&monday&&(r.effective_from>planningDateForWeek(monday)||(r.effective_to&&r.effective_to<(weekDates(monday)[6]||monday))))throw new Error('A regra atual de jornada não cobre toda a semana. Revise a vigência.');
 // The database must explicitly advertise the partial-week guard migration.
 // Absence of the capability is safe: full weeks work and partial drafts
 // can be saved, but the first partial week's publication stays blocked.
 let launchCutoffPublicationReady=false;
 if(!monday||isPartialLaunchWeek(weekDates(monday),SCALE_PLANNING_START)){
  try {
   const capability=await client.rpc('scale_launch_cutoff_ready');
   launchCutoffPublicationReady=!capability.error&&capability.data===SCALE_CUTOFF_DB_VERSION;
  } catch { /* The current DB has no cutoff migration yet. */ }
 }
 return {planningStart:SCALE_PLANNING_START,launchCutoffPublicationReady,answers,employees:normalizedEmployees,availability:availability.data||[],absences:requests.data||[],vacations:vacationResult.data||[],existing,timezone:unit.data.timezone,setup_version:setup.data.version,rules:{daily:Math.min(answers.daily_minutes,r?.daily_max_minutes??answers.daily_minutes),weekly:Math.min(answers.weekly_minutes,r?.weekly_max_minutes??answers.weekly_minutes),rest:r?.min_rest_minutes??660,pause:r?.min_intrajourney_break_minutes??60,weeklyRest:r?.weekly_rest_minutes??1440,restDay:r?.rest_day??'flexible'}};
}
/** Keep internal database messages private while giving managers actionable failure information. */
export function scaleCommitFailure(error: {code?:string;message?:string}, publish:boolean, monday:string): string {
 const code=typeof error.code==='string'&&/^[A-Z0-9]{5,8}$/.test(error.code)?error.code:'';
 const message=error.message||'';
 const operation=publish?'publicar a escala':'salvar a proposta';
 const ref=code?` (código ${code})`:'';
 if(/already published/i.test(message))return 'Esta semana já foi publicada. Consulte Minhas escalas.';
 if(code==='PGRST202'||code==='42883')return `O banco não disponibiliza a função de confirmação da escala. A atualização do Supabase é necessária antes de ${operation}.${ref}`;
 if(code==='42501')return `O banco recusou a autorização para ${operation}. Verifique as permissões da função com o suporte.${ref}`;
 if(code==='23505'||code==='23P01')return `O banco detectou um registro duplicado ou turno conflitante. Confira Minhas escalas antes de tentar novamente.${ref}`;
 if(code==='40001'||code==='40P01'||/version|stale|setup.*changed/i.test(message))return `A escala ou configuração pode ter mudado. Atualize o histórico e tente novamente.${ref}`;
 if(isPartialLaunchWeek(weekDates(monday),SCALE_PLANNING_START))return `O banco recusou ${operation} na semana inicial de 16 a 20/12/2026. Precisamos conferir se a proteção transacional aceita a semana parcial sem criar turnos anteriores a 16/12.${ref}`;
 return `Não foi possível confirmar a proposta: o banco recusou a operação de ${operation}. Confira a versão e os turnos existentes; se persistir, informe o código ao suporte.${ref}`;
}
export async function handleScalePlanning(req:Request,client:SupabaseClient,userId:string,commitClient?:Pick<SupabaseClient,'rpc'>):Promise<Response>{
 try{
  const url=new URL(req.url);const raw=req.method==='GET'?Object.fromEntries(url.searchParams):await req.json();const s=scope.parse(raw);
  const {data:allowed,error}=await client.rpc('has_company_access',{p_company_id:s.company_id,p_unit_id:s.unit_id,p_manager_only:true});if(error||!allowed)return Response.json({error:'Apenas gestores autorizados desta unidade.'},{status:403});
  // Historical results remain available even if the current setup was changed.
  if(req.method==='GET' && (url.searchParams.has('result_month')||url.searchParams.has('planning_month'))){
   const planningMonth=url.searchParams.has('planning_month');
   const month=z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(url.searchParams.get(planningMonth?'planning_month':'result_month'));
   const first=parseISO(`${month}-01`);
   const firstMonday=format(startOfWeek(first,{weekStartsOn:1}),'yyyy-MM-dd');
   const lastMonday=format(startOfWeek(endOfMonth(first),{weekStartsOn:1}),'yyyy-MM-dd');
   const plans=await client.from('scale_weekly_plans').select('*').eq('company_id',s.company_id).eq('unit_id',s.unit_id).is('deleted_at',null).gte('period_start',firstMonday).lte('period_start',lastMonday).order('created_at',{ascending:false});
   if(plans.error)throw new Error('Não foi possível consultar as escalas deste mês.');
   if(planningMonth){
    assertPlanningWeek(lastMonday);
    const context=await loadContext(client,s.company_id,s.unit_id,undefined,false,{firstMonday,lastMonday});
    return Response.json({data:{context,plans:plans.data||[]}});
   }
   return Response.json({data:{plans:plans.data||[]}});
  }
  if(req.method==='GET'){const context=await loadContext(client,s.company_id,s.unit_id,undefined,true);const plans=await client.from('scale_weekly_plans').select('*').eq('company_id',s.company_id).eq('unit_id',s.unit_id).is('deleted_at',null).order('created_at',{ascending:false}).limit(20);if(plans.error)throw new Error('Não foi possível ler propostas.');return Response.json({data:{context,plans:plans.data||[]}});}
  if(req.method!=='POST')return Response.json({error:'Método não permitido.'},{status:405});
  const body=inputSchema.parse(raw);if(body.action!=='generate'&&!body.confirmed)return Response.json({error:'Confirme a ação antes de salvar ou publicar.'},{status:400});
  if(body.action==='generate'||body.action==='save'||body.action==='publish'){
   if(!body.period_start)throw new Error('Selecione a semana.');
   weekDates(body.period_start);assertPlanningWeek(body.period_start);
   if(body.assignments?.some(row=>row.date<SCALE_PLANNING_START))throw new Error('Não são permitidos turnos anteriores a 16/12/2026.');
  }
  const c=await loadContext(client,s.company_id,s.unit_id,body.period_start);
  if(body.action==='special_dates'){
   if(!body.special_dates||body.setup_version!==c.setup_version)throw new Error('A configuração mudou. Reabra as datas especiais.');
   const answers={...c.answers,special_dates:body.special_dates};if(scaleSetupEmployeeIds(answers).some(id=>!c.employees.some(e=>e.id===id)))throw new Error('Datas especiais contêm colaboradores de fora da unidade.');const issues=specialDateIssues(answers);if(issues.length)throw new Error(issues.join(' '));
   const result=await client.from('scale_setup_configs').update({answers}).eq('unit_id',s.unit_id).eq('company_id',s.company_id).is('deleted_at',null).eq('version',c.setup_version).select('id').maybeSingle();
   if(result.error||!result.data)throw new Error('Não foi possível salvar as datas especiais.');return Response.json({data:true});
  }
  if(body.action==='configure'){
   if(!body.coverage||!body.employee_shifts||body.setup_version!==c.setup_version)throw new Error('Configuração mudou. Reabra a cobertura.');
   const nextShifts=body.shifts&&body.shifts.length>0?body.shifts:c.answers.shifts;
   if(nextShifts.length>16)throw new Error('A geração automática aceita até 16 turnos por unidade.');
   if(nextShifts.some(sh=>!c.answers.sectors.includes(sh.sector)))throw new Error('Cada turno reorganizado deve pertencer a um setor configurado.');
   if(body.coverage.some(r=>!nextShifts.some(sh=>sh.id===r.shift_id)||!c.answers.operating_days.includes(r.day)))throw new Error('Cobertura inválida para os turnos e dias configurados.');
   for(const [id,ids]of Object.entries(body.employee_shifts))if(!c.answers.employee_ids.includes(id)||ids.some(x=>!nextShifts.some(sh=>sh.id===x)))throw new Error('Vínculo de equipe e turno inválido.');
   const answers={...c.answers,shifts:nextShifts,coverage:body.coverage,employee_shifts:body.employee_shifts,rest_mode:body.rest_mode??c.answers.rest_mode,fixed_rest_days:body.fixed_rest_days??c.answers.fixed_rest_days,special_dates:body.special_dates??c.answers.special_dates};
   if(scaleSetupEmployeeIds(answers).some(id=>!c.employees.some(e=>e.id===id)))throw new Error('Revise os colaboradores: todos devem pertencer a esta unidade.');
   const configIssues=completionIssues(answers);if(configIssues.length)throw new Error(configIssues.join(' '));
   if(!completeCoverage(answers))throw new Error('Complete a cobertura de todos os dias e turnos.');
   const sdIssues=specialDateIssues(answers);if(sdIssues.length)throw new Error(sdIssues.join(' '));
   if(Object.keys(answers.fixed_rest_days).some(id=>!answers.employee_ids.includes(id)))throw new Error('Folga fixa de colaborador fora da configuração.');
   if(restConfigurationIssues(answers,c.employees.filter(e=>e.active&&answers.employee_ids.includes(e.id)).map(e=>e.id)).length)throw new Error('Confirme os dias de folga fixa de cada colaborador.');
   const result=await client.from('scale_setup_configs').update({answers}).eq('unit_id',s.unit_id).eq('company_id',s.company_id).is('deleted_at',null).eq('version',body.setup_version).select('id').maybeSingle();if(result.error||!result.data)throw new Error('Não foi possível salvar a cobertura.');return Response.json({data:true});
  }
  if(!body.period_start)throw new Error('Selecione a semana.');weekDates(body.period_start);
  if(!c.answers.coverage.length)throw new Error('Configure a cobertura mínima e ideal antes de gerar.');
  if(body.action==='generate')return Response.json({data:{summary:generatePlanWithCoverageFallback(body.period_start,c,body.variation,body.week_index),context:c,setup_version:c.setup_version}});
  if(body.setup_version!==c.setup_version)throw new Error('A configuração mudou. Gere uma nova prévia.');
  const assignments=body.assignments;if(!assignments)throw new Error('Prévia ausente.');
  if(assignmentsBeforePlanningStart(assignments,c.timezone))throw new Error('Não são permitidos turnos anteriores a 16/12/2026.');
  // Drafts may lack coverage, but must never contain foreign employee/shift IDs,
  // another week, duplicate workdays, or fabricated timestamps.
  const dates=new Set(weekDates(body.period_start));
  const seen=new Set<string>();
  for(const row of assignments){
   const shift=c.answers.shifts.find(sh=>sh.id===row.shift_id);
   const key=`${row.employee_id}:${row.date}`;
   if(!dates.has(row.date)||seen.has(key)||!shift||!c.employees.some(e=>e.id===row.employee_id&&e.active)||!c.answers.employee_ids.includes(row.employee_id)||!c.answers.employee_shifts[row.employee_id]?.includes(row.shift_id))throw new Error('A proposta contém colaborador, turno, data ou vínculo inválido para esta unidade e semana.');
   const expected=makeAssignment(row.employee_id,shift,row.date,c.timezone);
   if(expected.starts_at!==row.starts_at||expected.ends_at!==row.ends_at||expected.break_minutes!==row.break_minutes)throw new Error('Os horários da proposta não correspondem ao turno configurado.');
   seen.add(key);
  }
  // Check the exact week, not merely an optional client-provided identity.
  // This preflight cannot replace the unit lock/unique constraint in the RPC.
  const activePlans=await client.from('scale_weekly_plans').select('id,period_start,status,version,deleted_at').eq('company_id',s.company_id).eq('unit_id',s.unit_id).eq('period_start',body.period_start).is('deleted_at',null).limit(2);
  if(activePlans.error||!Array.isArray(activePlans.data))throw new Error('Não foi possível conferir os rascunhos desta semana. Tente novamente.');
  const matching=activePlans.data.filter(plan=>plan.period_start===body.period_start&&!plan.deleted_at);
  if(matching.length>1)throw new Error('Há mais de uma escala ativa nesta semana. Não é seguro salvar ou publicar até resolver a duplicidade.');
  const stored=matching[0];
  if(stored?.status==='published')throw new Error('Esta semana já foi publicada. Consulte Minhas escalas.');
  if(body.plan_id){
   if(!stored||stored.id!==body.plan_id||stored.status!=='draft'||stored.version!==body.version)throw new Error('O rascunho não pertence a esta semana ou foi alterado. Reabra o planejamento.');
  }else if(stored){
   throw new Error('Já existe uma proposta nesta semana. Abra a proposta em Minhas escalas ou no histórico antes de salvar ou publicar.');
  }

  if(body.action==='publish'){
   const compatibility=publicationCompatibilityIssues(assignments,body.period_start,c);
   if(compatibility.length)return Response.json({error:'Esta prévia não é compatível com as proteções atuais de publicação.',issues:compatibility},{status:400});
  }
  const summary={...analyzePlan(assignments,body.period_start,c,body.week_index),context:c};if(body.action==='publish'&&summary.issues.length)return Response.json({error:'Resolva os conflitos antes de publicar.',issues:summary.issues},{status:400});
  // Optional server-side dependency for integration tests; never derived from a request.
  const privileged=commitClient??(await import('../../../integrations/supabase/client.server')).supabaseAdmin;
  const result=await privileged.rpc('commit_scale_week',{p_company:s.company_id,p_unit:s.unit_id,p_actor:userId,p_start:body.period_start,p_assignments:JSON.parse(JSON.stringify(assignments)) as Json,p_summary:JSON.parse(JSON.stringify(summary)) as Json,p_setup_version:c.setup_version,p_plan:body.plan_id||null,p_version:body.version||0,p_publish:body.action==='publish'});
  if(result.error)throw new Error(scaleCommitFailure(result.error,body.action==='publish',body.period_start));
  return Response.json({data:{id:result.data,summary}});
 }catch(e){return Response.json({error:e instanceof z.ZodError?'Confira os campos da configuração.':e instanceof Error?e.message:'Não foi possível planejar a escala.'},{status:400});}
}

