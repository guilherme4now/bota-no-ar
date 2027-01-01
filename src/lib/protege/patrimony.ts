import { computeAlerts, daysBetween, type CentralAsset, type CentralRecord } from './central';
export type Opportunity={id:string;title:string;detail:string;kind:'coverage'|'renewal'|'warranty'|'cost'};
export function patrimonyOpportunities(records:CentralRecord[],assets:CentralAsset[],today:string):Opportunity[]{
 const result:Opportunity[]=computeAlerts(records,assets,today).filter(a=>/^(dup|nocover|soon|exp|warr)-/.test(a.id)).map(a=>({
   id:a.id,title:a.title,detail:a.detail,kind:a.id.startsWith('dup-')?'cost':a.id.startsWith('nocover-')?'coverage':a.id.startsWith('warr-')?'warranty':'renewal'
 }));
 for(const asset of assets){
   if(asset.warrantyEnd&&daysBetween(today,asset.warrantyEnd)<0)result.push({id:'warranty-expired-'+asset.id,title:'Garantia cadastrada vencida: '+asset.name,detail:'Confira o documento e eventual extensão. Não presume perda de direitos.',kind:'warranty'});
 }
 const active=records.filter(r=>r.kind==='policy'&&r.details.start<=today&&r.details.end>=today);
 const quotes=records.filter(r=>r.kind==='quote'&&!!r.details.validUntil&&r.details.validUntil>=today);
 for(const p of active){
   if(p.kind!=='policy'||!p.assetId)continue;
   for(const q of quotes){
     if(q.kind!=='quote'||q.assetId!==p.assetId||q.details.type!==p.details.type||q.details.premium>=p.details.premium)continue;
     result.push({id:'compare-'+p.id+'-'+q.id,title:'Proposta de menor valor para revisar',detail:'Compare vigência, coberturas, exclusões, periodicidade, franquia e condições. Não representa economia garantida e não é recomendação de cancelamento.',kind:'cost'});
   }
 }
 return result;
}
