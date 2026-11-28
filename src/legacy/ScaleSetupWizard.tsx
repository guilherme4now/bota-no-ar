import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { completionIssues, SETUP_QUESTIONS, setupAnswersSchema, WEEK_DAYS, type SetupAnswers, type SetupConfig } from '@/lib/scale-setup';
import { getSegmentPreset } from '@/lib/scale-segments';
import { readLatestScaleOnboardingSeed } from '@/lib/onboarding/onboarding-modules';
import { apiFetch } from './lib/api';
import ScaleSetupFields, { type SetupEmployee } from './ScaleSetupFields';
import ScalePreferenceEditor from './ScalePreferenceEditor';
import ScaleCrmEditor from './ScaleCrmEditor';
export interface ScaleSetupWizardProps { companyId:string;unitId:string;companyName:string;onClose:()=>void;onComplete:()=>void }
const STEP_LABELS = ['Segmento e Horários', 'Período, Dias e Folgas', 'Setores, Turnos e Cobertura', 'Equipe e Preferências'] as const;
const questions = [
  'Qual o segmento e horários da sua empresa?',
  'Qual período deseja planejar e como funcionam as folgas?',
  'Quais setores, turnos e cobertura mínima por turno?',
  'Quem faz parte da equipe e quais as preferências?',
];
async function read<T>(path:string):Promise<T>{const res=await apiFetch(path);const body=await res.json();if(!res.ok)throw new Error(body.error||'Não foi possível carregar.');return body.data;}
export default function ScaleSetupWizard(props:ScaleSetupWizardProps){
 const {companyId,unitId}=props;
 const query=useQuery({queryKey:['scale-setup',companyId,unitId],staleTime:30000,retry:false,queryFn:()=>read<SetupConfig|null>(`/scale/setup?company_id=${companyId}&unit_id=${unitId}`)});
 const team=useQuery({queryKey:['scale-setup-team',companyId,unitId],staleTime:30000,retry:false,queryFn:()=>read<SetupEmployee[]>(`/scale/crm?company_id=${companyId}&unit_id=${unitId}`)});
 return <section className="scale-crm text-foreground max-w-3xl mx-auto py-6 px-3 sm:px-6">{query.isPending||team.isPending?<p role="status">Preparando sua configuração…</p>:query.error||team.error?<div role="alert"><p>Não foi possível carregar a configuração.</p><Button onClick={()=>{void query.refetch();void team.refetch();}}>Tentar novamente</Button></div>:<SetupSession {...props} initial={query.data??null} employees={team.data??[]}/>}</section>;
}
interface SetupSessionProps extends ScaleSetupWizardProps{initial:SetupConfig|null;employees:SetupEmployee[]}
function buildInitialAnswers(initial: SetupConfig | null): SetupAnswers {
  if (initial?.answers) return setupAnswersSchema.parse(initial.answers);
  const seed = readLatestScaleOnboardingSeed();
  if (!seed) return setupAnswersSchema.parse({});
  const preset = getSegmentPreset(seed.segmentId);
  const shifts = preset.suggestedShifts.map((s) => ({
    id: crypto.randomUUID(),
    name: s.name,
    sector: s.sector,
    start: s.start,
    end: s.end,
    pause: s.pause,
  }));
  const coverage = shifts.flatMap((s) =>
    preset.defaultOperatingDays.map((day) => ({ day, shift_id: s.id, minimum: 1, ideal: 1 })),
  );
  return setupAnswersSchema.parse({
    segment: seed.segmentId,
    opening_time: preset.defaultOpening,
    closing_time: preset.defaultClosing,
    operating_days: preset.defaultOperatingDays,
    holidays: preset.defaultHolidays,
    lunch_break_enabled: preset.closesForLunch,
    lunch_break_start: preset.defaultLunchStart || '12:00',
    lunch_break_end: preset.defaultLunchEnd || '13:00',
    peak_hours_start: preset.peakHours.start,
    peak_hours_end: preset.peakHours.end,
    sectors: preset.sectors,
    jobs: preset.jobs,
    shifts,
    coverage,
    daily_minutes: seed.dailyMinutes,
    weekly_minutes: seed.weeklyMinutes,
  });
}

function SetupSession({companyId,unitId,companyName,onClose,onComplete,initial,employees}:SetupSessionProps){
 const qc=useQueryClient();const [answers,setAnswers]=useState(()=>buildInitialAnswers(initial));const [step,setStep]=useState(Math.min(initial?.step||0,3));const [version,setVersion]=useState(initial?.version||0);
 const [dirty,setDirty]=useState(false);const [saving,setSaving]=useState(false);const [error,setError]=useState('');const [review,setReview]=useState(false);const [preference,setPreference]=useState<string|null>(null);const [crm,setCrm]=useState(false);
 async function save(a:SetupAnswers=answers,next=step,confirmed=false,preferenceConfirmed=false){
  setSaving(true);setError('');
  try{const parsed=setupAnswersSchema.parse(a);const res=await apiFetch('/scale/setup',{method:'POST',body:JSON.stringify({company_id:companyId,unit_id:unitId,answers:parsed,step:next,version,confirmed,preference_confirmed:preferenceConfirmed})});const body=await res.json();if(!res.ok)throw new Error(body.error||'Não foi possível salvar.');setVersion(body.data.version);setDirty(false);await qc.invalidateQueries({queryKey:['scale-setup',companyId,unitId]});return true;}
  catch(e){setError(e instanceof Error?e.message:'Não foi possível salvar.');return false;}finally{setSaving(false);}
 }
 useEffect(()=>{if(!dirty||saving||preference||crm||error)return;const timer=setTimeout(()=>{void save();},1000);return()=>clearTimeout(timer);},[answers,dirty,saving,preference,crm,error]);
 const change=(a:SetupAnswers)=>{setAnswers(a);setDirty(true);setError('');};
 const selected=employees.find(e=>e.id===preference);
 async function leave(){if(!dirty||await save())onClose();}
 async function next(){const nextStep=Math.min(step+1,3);if(await save(answers,nextStep)){if(step===3)setReview(true);else setStep(nextStep);}}
 const issues=completionIssues(answers);
 return <><header className="flex items-center justify-between gap-4 mb-6"><div><span className="module-kicker">{companyName}</span><h3>{review?'Revisar configuração':'Vamos configurar sua escala 5x2'}</h3></div><Button variant="ghost" size="icon" aria-label="Salvar e sair" disabled={saving} onClick={()=>void leave()}><X/></Button></header>
 <div className="flex justify-between text-sm text-muted-foreground mb-2"><span>{review?'Etapa 5 de 5 — Revisão final':`Etapa ${step+1} de 5 — ${STEP_LABELS[step]}`}</span><span role="status">{saving?'Salvando…':error?'Não salvo':dirty?'Aguardando salvar':'Respostas salvas'}</span></div><progress className="w-full h-1 accent-primary mb-8" max={5} value={review?5:step+1} aria-label="Progresso da configuração"/>
 {error&&<p role="alert" className="text-destructive mb-4">{error}</p>}
 {review?<div className="space-y-4"><dl className="grid grid-cols-1 sm:grid-cols-2 gap-5"><div><dt className="text-muted-foreground">Empresa e Segmento</dt><dd>{companyName} · {answers.segment || 'geral'}</dd></div><div><dt className="text-muted-foreground">Período e Jornada</dt><dd>{answers.planning_mode==='month'?`Mês inteiro (${answers.planning_month || 'atual'})`:`Semanal (${answers.planning_week || 'próxima semana'})`} · {answers.daily_minutes/60}h/dia · {answers.weekly_minutes/60}h/semana</dd></div><div><dt className="text-muted-foreground">Funcionamento</dt><dd>{answers.operating_days.map(d=>WEEK_DAYS[d]).join(', ')}{answers.holidays?' e feriados':''}</dd></div><div><dt className="text-muted-foreground">Setores e cargos</dt><dd>{answers.sectors.join(', ')} · {answers.jobs.join(', ')||'Cargos pendentes'}</dd></div><div><dt className="text-muted-foreground">Turnos e cobertura</dt><dd>{answers.shifts.map(s=>`${s.name}: ${s.start}–${s.end}`).join('; ')} ({answers.coverage.length} regras de cobertura)</dd></div><div><dt className="text-muted-foreground">Equipe do CRM</dt><dd>{answers.employee_ids.length} colaboradores selecionados</dd></div></dl><p className="text-muted-foreground">Ao confirmar, você já vai direto para o planejamento para gerar sua escala.</p>{issues.map(i=><p key={i} className="text-destructive">{i}</p>)}</div>:<><h2 className="text-xl font-semibold mb-6">{questions[step]}</h2><fieldset disabled={saving} className="min-w-0"><ScaleSetupFields step={step} answers={answers} employees={employees} onChange={change} onCrm={()=>setCrm(true)} onPreference={setPreference}/></fieldset></>}
 <footer className="flex flex-wrap items-center gap-3 mt-8 pt-5 border-t border-border"><Button variant="ghost" disabled={saving||(!review&&step===0)} onClick={async()=>{if(review){setReview(false);return;}const prev=Math.max(0,step-1);if(await save(answers,prev))setStep(prev);}}><ArrowLeft/>Voltar</Button><Button variant="outline" disabled={saving} onClick={()=>void leave()}>Salvar e sair</Button><Button disabled={saving||(review&&issues.length>0)} onClick={async()=>{if(review){if(await save(answers,3,true))onComplete();}else await next();}}>{review?<Check/>:null}{review?'Confirmar e planejar escala':step===3?'Revisar configuração':'Confirmar e continuar'}</Button></footer>
 {selected&&<ScalePreferenceEditor name={selected.display_name} value={answers.preferences[selected.id]} onClose={()=>setPreference(null)} onSave={async v=>{const a={...answers,preferences:{...answers.preferences,[selected.id]:v}};if(!await save(a,step,false,true))throw new Error('Não foi possível salvar a preferência.');setAnswers(a);}}/>}
 {crm&&<ScaleCrmEditor contact={null} saving={saving} onClose={()=>setCrm(false)} onSave={async values=>{setSaving(true);try{const res=await apiFetch('/scale/crm',{method:'POST',body:JSON.stringify({...values,company_id:companyId,unit_id:unitId})});const body=await res.json();if(!res.ok)throw new Error(body.error);await qc.invalidateQueries({queryKey:['scale-setup-team',companyId,unitId]});setCrm(false);}finally{setSaving(false);}}}/>}
 </>;
}
