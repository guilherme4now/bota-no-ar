import { useServerFn } from '@tanstack/react-start';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { loadProtegeOperations } from '@/lib/protege/admin.functions';
const labels={profiles:'Perfis pessoais criados',assets:'Bens cadastrados',records:'Registros na Central',sos:'Alertas SOS reservados',reminderConsents:'Consentimentos de lembretes',reminders:'Tentativas de lembretes',checkins:'Avisos de chegada',antiscam:'Tentativas Antigolpe',breach:'Consultas de exposição'} as const;
const channels={sos:'SOS',reminders:'Lembretes',checkins:'Cheguei bem',antiscam:'Tina Antigolpe',breach:'Consulta de vazamentos',registration:'Cadastro por WhatsApp'} as const;
export default function PlatformProtegeTab(){
 const load=useServerFn(loadProtegeOperations);const query=useQuery({queryKey:['platform-protege-operations'],queryFn:()=>load(),retry:false,staleTime:0, gcTime:0});
 const operations=query.data;
 return <div className="admin-section grid gap-4"><div className="flex flex-wrap gap-3 items-center justify-between"><div><h3 className="font-semibold text-lg">Atentaí Protege</h3><p className="text-sm text-muted-foreground">Visão operacional agregada. Os dados pessoais continuam privados.</p></div><Button variant="outline" disabled={query.isFetching} onClick={()=>void query.refetch()}>Atualizar indicadores</Button></div>
 {query.isPending?<p role="status">Carregando indicadores…</p>:query.isError||!operations?<p role="alert">Não foi possível verificar os indicadores ou sua permissão.</p>:<>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(Object.keys(labels) as (keyof typeof labels)[]).map(k=><div key={k} className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted-foreground">{labels[k]}</p><strong className="text-xl">{operations.counts[k]??'Indisponível'}</strong></div>)}</div>
 <h4 className="font-semibold">Configuração dos canais</h4><div className="grid gap-2">{(Object.keys(channels) as (keyof typeof channels)[]).map(k=><div key={k} className="rounded-lg border border-border p-3 flex flex-wrap justify-between gap-2"><span>{channels[k]}</span><span className="text-sm text-muted-foreground">{operations.enabled[k]?'Flag habilitada — homologação não confirmada':'Desativado no servidor'}</span></div>)}</div>
 <p className="text-xs text-muted-foreground">Consultado em {new Date(operations.checkedAt).toLocaleString('pt-BR')}. Contagem de perfis não equivale a assinaturas ativas. Não comprova entrega, funcionamento de cron ou segurança do banco. Ativação permanece nos Secrets do Lovable, após testes.</p>
 </>}
 </div>;
}
