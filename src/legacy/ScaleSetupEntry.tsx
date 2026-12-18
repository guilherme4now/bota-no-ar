import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, LayoutGrid, MessageCircle, PlayCircle, Settings2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';
import ScaleSetupWizard from './ScaleSetupWizard';
import type { SetupConfig } from '@/lib/scale-setup';

export interface ScaleSetupEntryProps {
  companyId: string;
  unitId: string;
  companyName: string;
  onComplete: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showLauncher?: boolean;
  onImportTeam?: () => void;
}

export default function ScaleSetupEntry({
  companyId,
  unitId,
  companyName,
  onComplete,
  open: controlledOpen,
  onOpenChange,
  showLauncher = true,
  onImportTeam,
}: ScaleSetupEntryProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [preferredMode, setPreferredMode] = useState<'chat' | 'visual'>('chat');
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
      if (!Object.prototype.hasOwnProperty.call(body, 'data') || (body.data !== null && (typeof body.data !== 'object' || !body.data.answers))) throw new Error('Configuração indisponível. Tente novamente.');
      return body.data;
    },
  });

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

  if (!showLauncher) return null;

  const isCompleted = query.data?.status === 'completed';
  const isDraft = Boolean(query.data && query.data.status !== 'completed');
  const draftStep = Math.min((query.data?.step ?? 0) + 1, 5);
  const isBrandNewUnit = !query.isPending && !query.error && !query.data;
  const needs42hMigration = Boolean(
    query.data && ((query.data.answers.weekly_minutes ?? 0) > 2520 || query.data.answers.model === '6x1'),
  );

  if (isBrandNewUnit) {
    return (
      <section className="mb-5 rounded-2xl border border-border bg-card p-4 sm:p-6" aria-label="Começar a configurar a escala">
        <h3 className="text-lg font-semibold text-foreground">Vamos montar sua primeira escala?</h3>
        <p className="mt-1 text-sm text-muted-foreground">Escolha como prefere começar. Você poderá revisar tudo antes de publicar.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <button type="button" onClick={() => openWithMode('chat')} className="rounded-xl border border-primary/40 bg-primary/5 p-4 text-left hover:bg-primary/10 focus-visible:outline focus-visible:outline-primary">
            <MessageCircle className="h-6 w-6 text-primary mb-3" aria-hidden="true" />
            <strong className="block text-sm text-foreground">Montar com a assistente</strong>
            <span className="mt-1 block text-xs text-muted-foreground">Responda uma pergunta de cada vez pelo chat guiado.</span>
          </button>
          <button type="button" onClick={() => openWithMode('visual')} className="rounded-xl border border-border bg-background p-4 text-left hover:bg-muted focus-visible:outline focus-visible:outline-primary">
            <LayoutGrid className="h-6 w-6 text-primary mb-3" aria-hidden="true" />
            <strong className="block text-sm text-foreground">Montar passo a passo</strong>
            <span className="mt-1 block text-xs text-muted-foreground">Escolha horários, turnos e equipe nos cards.</span>
          </button>
          {onImportTeam && <button type="button" onClick={onImportTeam} className="rounded-xl border border-border bg-background p-4 text-left hover:bg-muted focus-visible:outline focus-visible:outline-primary">
            <Settings2 className="h-6 w-6 text-primary mb-3" aria-hidden="true" />
            <strong className="block text-sm text-foreground">Já tenho uma equipe</strong>
            <span className="mt-1 block text-xs text-muted-foreground">Cadastre ou importe os contatos no CRM e depois volte à escala.</span>
          </button>}
        </div>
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
              Revise o teto semanal vigente e as regras da sua categoria. Uma jornada acima de 8h por dia requer verificar compensação ou exceção aplicável. Nenhuma jornada será alterada por este aviso.
            </p>
          </div>
          <Button size="sm" onClick={() => openWithMode('visual')}>
            Revisar jornada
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
            : 'Configure pelo chat guiado ou passo a passo nos cards.'}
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
          variant="outline"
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
