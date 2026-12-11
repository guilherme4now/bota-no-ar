import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, LayoutGrid, MessageCircle, PlayCircle, Settings2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';
import ScaleSetupWizard from './ScaleSetupWizard';
import { rebalanceShiftsForWorkload } from '@/lib/scale-operating-engine';
import type { SetupAnswers, SetupConfig } from '@/lib/scale-setup';

export interface ScaleSetupEntryProps {
  companyId: string;
  unitId: string;
  companyName: string;
  onComplete: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export default function ScaleSetupEntry({
  companyId,
  unitId,
  companyName,
  onComplete,
  open: controlledOpen,
  onOpenChange,
}: ScaleSetupEntryProps) {
  const queryClient = useQueryClient();
  const [internalOpen, setInternalOpen] = useState(false);
  const [preferredMode, setPreferredMode] = useState<'chat' | 'visual'>('chat');
  const [dismissedInlineChat, setDismissedInlineChat] = useState(false);
  const [migrating42h, setMigrating42h] = useState(false);
  const [migrateError, setMigrateError] = useState('');
  const open = controlledOpen ?? internalOpen;
  const setOpen = (v: boolean) => {
    setInternalOpen(v);
    onOpenChange?.(v);
  };

  const openWithMode = (mode: 'chat' | 'visual') => {
    setPreferredMode(mode);
    setOpen(true);
  };

  const query = useQuery<SetupConfig | null>({
    queryKey: ['scale-setup', companyId, unitId],
    staleTime: 15000,
    retry: false,
    queryFn: async () => {
      const res = await apiFetch(`/scale/setup?company_id=${companyId}&unit_id=${unitId}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível consultar a configuração.');
      return body.data;
    },
  });

  async function migrateUnitTo42h() {
    if (!query.data) return;
    setMigrating42h(true);
    setMigrateError('');
    try {
      const cur = query.data.answers;
      const rebalanced = rebalanceShiftsForWorkload(cur.shifts, cur.daily_minutes || 528, 504);
      const nextConfigs: SetupAnswers['employees_config'] = { ...cur.employees_config };
      for (const [empId, cfg] of Object.entries(nextConfigs)) {
        if (cfg.regime === '5x2_8h48' || cfg.regime === 'scale_6x1' || cfg.weekly_hours > 42) {
          nextConfigs[empId] = {
            ...cfg,
            regime: '5x2_8h24',
            daily_hours: 8.4,
            weekly_hours: 42,
          };
        }
      }
      const nextAnswers: SetupAnswers = {
        ...cur,
        model: cur.model === '6x1' ? '5x2' : cur.model,
        weekly_minutes: 2520,
        daily_minutes: 504,
        shifts: rebalanced.shifts,
        employees_config: nextConfigs,
      };
      const res = await apiFetch('/scale/setup', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          unit_id: unitId,
          answers: nextAnswers,
          step: query.data.step ?? 4,
          version: query.data.version,
          confirmed: query.data.status === 'completed',
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Não foi possível migrar a unidade para 42h.');
      await queryClient.invalidateQueries({ queryKey: ['scale-setup', companyId, unitId] });
      onComplete();
    } catch (err) {
      setMigrateError(err instanceof Error ? err.message : 'Erro ao migrar para 42h.');
    } finally {
      setMigrating42h(false);
    }
  }

  if (open) {
    return (
      <div className="auth-backdrop scale-setup-overlay">
        <div className="scale-crm scale-setup-dialog" role="dialog" aria-modal="true" aria-label="Configuração do Escala 5x2">
          <ScaleSetupWizard
            key={`${unitId}:${preferredMode}`}
            companyId={companyId}
            unitId={unitId}
            companyName={companyName}
            initialMode={preferredMode}
            onClose={() => setOpen(false)}
            onComplete={() => {
              setOpen(false);
              onComplete();
            }}
          />
        </div>
      </div>
    );
  }

  const isCompleted = query.data?.status === 'completed';
  const isDraft = Boolean(query.data && query.data.status !== 'completed');
  const draftStep = Math.min((query.data?.step ?? 0) + 1, 5);
  const isBrandNewUnit = !query.isPending && !query.error && !query.data;
  const needs42hMigration = Boolean(
    query.data && ((query.data.answers.weekly_minutes ?? 0) > 2520 || query.data.answers.model === '6x1'),
  );

  // Para unidade nova ainda sem configuração, abre o Chat guiado da Tina direto na tela
  // para o usuário configurar em 1 minuto (com botão para alternar para Cards ou fechar).
  if (isBrandNewUnit && !dismissedInlineChat) {
    return (
      <section className="mb-6 rounded-2xl border border-primary/25 bg-card shadow-sm overflow-hidden">
        <ScaleSetupWizard
          key={`${unitId}:inline-chat`}
          companyId={companyId}
          unitId={unitId}
          companyName={companyName}
          initialMode="chat"
          onClose={() => setDismissedInlineChat(true)}
          onComplete={onComplete}
        />
      </section>
    );
  }

  return (
    <section className="space-y-2.5 mb-5">
      {needs42hMigration && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-foreground">
          <div className="min-w-0 flex-1 space-y-0.5">
            <strong className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-200">
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              Nova regra 16/12 (EC 141/2026): esta unidade ainda está em {Math.round(((query.data?.answers.weekly_minutes || 2640) / 60) * 10) / 10}h/sem
            </strong>
            <p className="text-xs text-muted-foreground">
              Adeque automaticamente turnos e equipe para <strong>5x2 · 42h/sem (8h24/dia)</strong> com 1 clique — depois exporte o resumo para a contadora (prazo eSocial: 15/01/2027).
            </p>
            {migrateError && <p className="text-xs text-destructive">{migrateError}</p>}
          </div>
          <Button size="sm" disabled={migrating42h} onClick={() => void migrateUnitTo42h()}>
            {migrating42h ? 'Adequando…' : 'Adequar para 42h agora'}
          </Button>
        </div>
      )}

      <div
        className={`scale-crm flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-foreground ${
          isDraft
            ? 'border-amber-300 bg-amber-50/70'
            : isCompleted
            ? 'border-emerald-200 bg-emerald-50/40'
            : 'border-border bg-card'
        }`}
      >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          {isCompleted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" /> Escala configurada
            </span>
          ) : isDraft ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
              <Clock className="h-3.5 w-3.5" /> Rascunho · Etapa {draftStep} de 5
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              Nova unidade
            </span>
          )}
          <strong className="text-sm text-foreground">{companyName}</strong>
        </div>
        <p className="text-xs text-muted-foreground">
          {query.isPending
            ? 'Carregando configuração da unidade…'
            : query.error
            ? 'Não foi possível consultar sua configuração.'
            : isCompleted
            ? `${(query.data?.answers.segment_custom || query.data?.answers.segment || 'geral').toUpperCase()} · ${query.data?.answers.sectors.length} setor(es) · ${query.data?.answers.shifts.length} turno(s) · ${query.data?.answers.employee_ids.length} colaborador(es)`
            : isDraft
            ? 'Configuração em andamento — continue de onde parou.'
            : 'Configure rapidamente pelo Chat guiado (1 min) ou passo a passo nos Cards.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!isCompleted && (
          <Button
            size="sm"
            disabled={query.isPending || !!query.error}
            onClick={() => openWithMode('chat')}
          >
            <MessageCircle className="h-3.5 w-3.5 mr-1.5" />
            Configurar no Chat
          </Button>
        )}
        <Button
          size="sm"
          disabled={query.isPending || !!query.error}
          variant={isCompleted ? 'outline' : 'outline'}
          onClick={() => openWithMode('visual')}
        >
          {isDraft ? <PlayCircle className="h-3.5 w-3.5 mr-1.5" /> : isCompleted ? <Settings2 className="h-3.5 w-3.5 mr-1.5" /> : <LayoutGrid className="h-3.5 w-3.5 mr-1.5" />}
          {isCompleted ? 'Editar configuração' : isDraft ? 'Retomar nos Cards' : 'Configurar nos Cards'}
        </Button>
        {isCompleted && (
          <Button
            size="sm"
            variant="ghost"
            disabled={query.isPending || !!query.error}
            onClick={() => openWithMode('chat')}
          >
            <MessageCircle className="h-3.5 w-3.5 mr-1.5" />
            Ajustar no Chat
          </Button>
        )}
        {query.error && (
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        )}
      </div>
      </div>
    </section>
  );
}
