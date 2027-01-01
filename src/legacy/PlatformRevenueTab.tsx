import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { CreditCard, LoaderCircle, RefreshCw, TrendingUp, Users, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useMercadoPagoAvailability } from './MercadoPagoOrders';
import {getAdminMercadoPagoSummary} from '@/lib/billing/mercadopago.functions';
import { getAdminRevenueSummary } from '@/lib/admin/platform-ai.functions';

function formatBrl(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function PlatformRevenueTab() {
  const fetchSummary = useServerFn(getAdminRevenueSummary);
  const fetchMp=useServerFn(getAdminMercadoPagoSummary);
  const [mp,setMp]=useState<Awaited<ReturnType<typeof getAdminMercadoPagoSummary>>|null>(null);
  const [data, setData] = useState<Awaited<ReturnType<typeof getAdminRevenueSummary>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState(false);
  const payment=useMercadoPagoAvailability();

  const load = useCallback(async () => {
    setLoading(true);setError(false);
    try {
      const [legacy,commercial]=await Promise.all([fetchSummary(),fetchMp().catch(()=>null)]);setData(legacy);setMp(commercial);
    } catch {setData(null);setError(true);} finally {
      setLoading(false);
    }
  }, [fetchSummary,fetchMp]);

  useEffect(() => {
    void load();
  }, [load]);

  if(error&&!loading)return <div role="alert" className="space-y-2"><p>Não foi possível carregar os indicadores financeiros.</p><Button variant="outline" onClick={()=>void load()}>Tentar novamente</Button></div>;
  if (loading || !data) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" /> Carregando indicadores financeiros…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">Receita & Operação SaaS</h3>
          <p className="text-xs text-muted-foreground">Registros de contratos e tokens. Valores cadastrados não comprovam receita recebida.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </Button>
      </div>

      <section className="rounded-xl border border-border bg-card p-4 space-y-3" aria-label="Recebimentos Mercado Pago">
        <h4 className="font-semibold text-sm">Recebimentos confirmados · Mercado Pago</h4>
        {mp?.available&&mp.summary?<><div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div><p className="text-xs text-muted-foreground">Valor bruto pago</p><strong className="text-xl tabular-nums">{formatBrl(mp.summary.grossPaidCents)}</strong></div>
          <div><p className="text-xs text-muted-foreground">Reembolsos</p><strong className="text-xl tabular-nums">{formatBrl(mp.summary.refundedCents)}</strong></div>
          <div><p className="text-xs text-muted-foreground">Pedidos pagos</p><strong className="text-xl tabular-nums">{mp.summary.paidOrders}</strong></div>
          <div><p className="text-xs text-muted-foreground">Pendentes</p><strong className="text-xl tabular-nums">{mp.summary.pendingOrders}</strong></div>
        </div><p className="text-xs text-muted-foreground">{mp.summary.periodStart.split('-').reverse().join('/')} a {mp.summary.periodEnd.split('-').reverse().join('/')} · apenas ambiente real · valores brutos, sem dedução de tarifas ou impostos</p></>:<p className="text-sm text-muted-foreground">Aguardando o banco de conciliação. Não há relatório de recebimentos confirmado nesta consulta.</p>}
      </section>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Valor dos planos ativos</span>
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{formatBrl(data.mrrCents)}</strong>
          <small className="text-[11px] text-muted-foreground">{data.activeSubscriptions} assinatura(s) registrada(s) como ativa(s)</small>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Usuários na Base</span>
            <Users className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{data.totalUsers}</strong>
          <small className="text-[11px] text-muted-foreground">{data.suspendedUsers} suspenso(s)</small>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Tokens · até 200 registros</span>
            <Zap className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{data.totalRechargedTokens.toLocaleString('pt-BR')}</strong>
          <small className="text-[11px] text-muted-foreground">{data.rechargesCount} recarga(s) · {data.poolConsumedTokens.toLocaleString('pt-BR')} consumidos</small>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Mercado Pago</span>
            <CreditCard className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-lg font-bold text-foreground">
            {payment.loading?'Consultando…':payment.ready?(payment.mode==='test'?'Homologação':'Habilitado'):'Não habilitado'}
          </strong>
          <small className="text-[11px] text-muted-foreground">
            {payment.ready?'Confirmação no servidor obrigatória':'Aguardando credenciais e conciliação homologada'}
          </small>
        </div>
      </div>
    </div>
  );
}
