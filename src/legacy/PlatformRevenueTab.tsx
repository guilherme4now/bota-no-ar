import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { CreditCard, LoaderCircle, RefreshCw, TrendingUp, Users, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getAdminRevenueSummary } from '@/lib/admin/platform-ai.functions';

function formatBrl(cents: number) {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default function PlatformRevenueTab() {
  const fetchSummary = useServerFn(getAdminRevenueSummary);
  const [data, setData] = useState<Awaited<ReturnType<typeof getAdminRevenueSummary>> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fetchSummary());
    } finally {
      setLoading(false);
    }
  }, [fetchSummary]);

  useEffect(() => {
    void load();
  }, [load]);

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
          <p className="text-xs text-muted-foreground">Resumo em tempo real de assinaturas, tokens e gateway Stripe.</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>MRR Ativo</span>
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{formatBrl(data.mrrCents)}</strong>
          <small className="text-[11px] text-muted-foreground">{data.activeSubscriptions} assinatura(s) ativa(s)</small>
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
            <span>Tokens Recarregados</span>
            <Zap className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-2xl font-bold text-foreground">{data.totalRechargedTokens.toLocaleString('pt-BR')}</strong>
          <small className="text-[11px] text-muted-foreground">{data.rechargesCount} recarga(s) · {data.poolConsumedTokens.toLocaleString('pt-BR')} consumidos</small>
        </div>

        <div className="rounded-xl border border-border bg-card p-4">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Gateway Stripe</span>
            <CreditCard className="h-4 w-4 text-primary" />
          </div>
          <strong className="mt-2 block text-lg font-bold text-foreground">
            {data.stripeConfigured ? 'Conectada' : 'Pronta p/ ativar'}
          </strong>
          <small className="text-[11px] text-muted-foreground">
            {data.stripeConfigured ? 'Checkout e webhook ativos' : 'Adicione STRIPE_SECRET_KEY + WEBHOOK_SECRET'}
          </small>
        </div>
      </div>
    </div>
  );
}
