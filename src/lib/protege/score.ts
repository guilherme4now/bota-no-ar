import type { Answers, ProtectionAsset } from './schema';
export interface ProtectionAction {id:keyof Answers|'inventory'; title:string; why:string; time:string; priority:'Agora'|'Esta semana'|'Depois'; section:'assets'|'diagnosis'|'emergency'}
export const protectionActions: ProtectionAction[] = [
{id:'twoFactor',title:'Ative a autenticação em dois fatores',why:'Um segundo fator dificulta o acesso indevido mesmo quando uma senha é descoberta.',time:'5 min',priority:'Agora',section:'diagnosis'},
{id:'phone',title:'Prepare o bloqueio do celular e das contas',why:'Guarde os canais oficiais do banco e da operadora fora do aparelho. Conhecer o procedimento reduz o tempo de resposta.',time:'10 min',priority:'Agora',section:'emergency'},
{id:'receipts',title:'Organize suas notas fiscais',why:'Comprovantes ajudam a demonstrar propriedade e a consultar garantias. Não garantem indenização.',time:'15 min',priority:'Esta semana',section:'assets'},
{id:'inventory',title:'Cadastre seus principais bens',why:'Um inventário permite estimar o patrimônio e localizar informações importantes.',time:'10 min',priority:'Esta semana',section:'assets'},
{id:'banks',title:'Confira as instituições vinculadas ao seu CPF',why:'Consulte o Registrato no site oficial do Banco Central. Nunca compartilhe senha ou código de acesso.',time:'10 min',priority:'Esta semana',section:'diagnosis'},
{id:'pix',title:'Revise limites e notificações do Pix',why:'Ajuste limites aos seus hábitos e confirme destinatários no aplicativo oficial do banco.',time:'5 min',priority:'Agora',section:'diagnosis'},
{id:'insurance',title:'Avalie suas coberturas com um profissional',why:'Coberturas, exclusões e franquias variam. Uma corretora ou seguradora pode avaliar suas necessidades, sem garantia de aprovação.',time:'30 min',priority:'Depois',section:'assets'},
{id:'dependents',title:'Combine um plano com sua família',why:'Cadastre contatos de emergência e combine como verificar pedidos de dinheiro de familiares.',time:'15 min',priority:'Esta semana',section:'emergency'},
{id:'incident',title:'Revise os cuidados após um incidente',why:'Consulte os canais oficiais envolvidos e mantenha evidências; recuperação de dinheiro não é garantida.',time:'15 min',priority:'Agora',section:'emergency'},
];
export function classification(score:number):string {
 const n=Math.max(0,Math.min(100,Math.round(score)));
 return n<=20?'Crítico':n<=40?'Baixo':n<=60?'Moderado':n<=80?'Bom':'Excelente';
}
export function protectionScore(a:Answers,assets:ProtectionAsset[]) {
 const total=assets.reduce((n,b)=>n+b.details.value,0);
 const exposed=assets.filter(b=>!b.details.protected).reduce((n,b)=>n+b.details.value,0);
 const factors=[
 {label:'Inventário',earned:assets.length?10:0,max:10},
 {label:'Comprovantes',earned:a['receipts']==='yes'&&(!assets.length||assets.every(b=>b.details.files.some(f=>f.kind==='receipt')))?10:0,max:10},
 {label:'Dois fatores',earned:a['twoFactor']==='yes'?20:0,max:20},
 {label:'Exposição ao Pix',earned:a['pix']==='never'?5:a['pix']==='sometimes'?3:0,max:5},
 {label:'Seguros informados',earned:a['insurance']==='yes'?10:0,max:10},
 {label:'Dependentes',earned:a['dependents']==='no'?5:0,max:5},
 {label:'Preparo para roubo do celular',earned:a['phone']==='yes'?15:0,max:15},
 {label:'Instituições vinculadas ao CPF',earned:a['banks']==='yes'?10:0,max:10},
 {label:'Histórico de incidentes',earned:a['incident']==='no'?5:0,max:5},
 {label:'Proteção dos bens',earned:total>0?Math.round(10*(total-exposed)/total):0,max:10},
 ];
 const score=factors.reduce((n,f)=>n+f.earned,0);
 const risks=protectionActions.filter(r=>r.id==='inventory'?!assets.length:r.id==='pix'?a['pix']==='often':r.id==='incident'?a['incident']==='yes':r.id==='dependents'?a['dependents']==='yes':a[r.id]!=='yes');
 return {score,classification:classification(score),total,exposed,factors,risks,well:factors.filter(f=>f.earned===f.max)};
}
