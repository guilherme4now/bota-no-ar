import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { formatCommercialMoney, type BillingInterval, type PublicCommercialPlan } from '@/lib/billing/commercial-catalog';
import { previewBusinessUpgrade } from '@/lib/billing/subscription-upgrade.functions';
import type { UpgradeResponse } from '@/lib/billing/subscription-upgrade';

interface Props {
  companyId: string;
  plan: PublicCommercialPlan;
  interval: BillingInterval;
  revision: number;
}

export default function BusinessUpgradePreview({companyId,plan,interval,revision}:Props) {
  const preview=useServerFn(previewBusinessUpgrade);
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState<UpgradeResponse|null>(null);
  const offer=interval==='month'?plan.monthly:plan.annual;
  if(!offer||revision<1)return null;
  async function simulate(){
    if(busy||!offer)return;
    setBusy(true);setResult(null);
    try{
      const response=await preview({data:{companyId,planId:plan.key,interval,revision,expectedCents:offer.priceCents}});
      setResult(response);
    }catch{setResult({ok:false,message:'Não foi possível consultar o valor. Nenhum pagamento foi iniciado.'});}
    finally{setBusy(false);}
  }
  return <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2">
    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void simulate()}>{busy?'Consultando vigência…':'Simular upgrade proporcional'}</Button>
    <p className="text-xs text-muted-foreground">Consulta sem pagamento, somente para contratação empresarial confirmada, no mesmo período. Não inclui cupom digitado. Não cancela nem altera seu plano.</p>
    {result&&<div role="status" className="text-sm space-y-2">{result.ok?<>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div><dt className="text-xs text-muted-foreground">Valor pago no período</dt><dd className="font-medium">{formatCommercialMoney(result.preview.currentPaidCents)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Preço atual do combo</dt><dd className="font-medium">{formatCommercialMoney(result.preview.targetPeriodCents)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Vigência restante</dt><dd className="font-medium">{result.preview.remainingPercent.toLocaleString('pt-BR')}%</dd></div>
        <div><dt className="text-xs text-muted-foreground">Diferença proporcional estimada</dt><dd className="font-semibold text-primary">{formatCommercialMoney(result.preview.estimatedCents)}</dd></div>
      </dl>
      <p className="text-xs text-muted-foreground">Validade do plano atual: {new Date(result.preview.periodEnd).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}. Estimativa para consulta, não é uma oferta de pagamento. Troca efetiva depende de homologação.</p>
    </>:<p>{result.message}</p>}</div>}
  </div>;
}
