import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, LayoutGrid, MessageCircle, PlayCircle, Settings2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { apiFetch } from './lib/api';
import ScaleSetupWizard from './ScaleSetupWizard';
import type { SetupConfig } from '@/lib/scale-setup';

export interface ScaleSetupEntryProps {
  companyId: string;
  userId?: string;
  unitId: string;
  companyName: string;
  onComplete: (calculate?: boolean) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  showLauncher?: boolean;
  onImportTeam?: () => void;
  onPlan?: () => void;
}

export default function ScaleSetupEntry({
  companyId,
  userId,
  unitId,
  companyName,
  onComplete,
  open: controlledOpen,
  onOpenChange,
  showLauncher = true,
  onImportTeam,
  onPlan,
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
            userId={userId}
            unitId={unitId}
            companyName={companyName}
            initialMode={preferredMode}
            onClose={() => setOpen(false)}
            onComplete={(calculate) => {
              setOpen(false);
              onComplete(calculate);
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

  if (isBrandNewUnit || (isDraft && !query.error)) {
    return (
      <section className="mb-5 rounded-2xl border border-border bg-card p-5 sm:p-8" aria-label="Configuração da escala">
        <div className="mx-auto max-w-xl space-y-5">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground"><Sparkles className="h-4 w-4" aria-hidden="true" /> Tina · Assistente de escalas</span>
            <h3 className="text-2xl font-semibold tracking-tight text-foreground">{isDraft ? "Vamos continuar sua configuração?" : "Vamos montar sua primeira escala?"}</h3>
            <p className="text-sm leading-relaxed text-muted-foreground">Conte como funciona sua empresa. Eu ajudo a organizar os horários, a equipe e as folgas. Você revisa tudo antes de publicar.</p>
          </div>
          <Button type="button" onClick={() => openWithMode(isDraft ? 'visual' : 'chat')} className="w-full justify-center gap-2 h-12">
            <MessageCircle className="h-5 w-5" aria-hidden="true" /> {isDraft ? "Continuar minha configuração" : "Montar com a assistente"}
          </Button>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button type="button" variant="ghost" onClick={() => openWithMode(isDraft ? 'chat' : 'visual')} className="gap-2">
              <LayoutGrid className="h-4 w-4" aria-hidden="true" /> {isDraft ? "Conversar com a Tina" : "Montar passo a passo"}
            </Button>
            {onImportTeam && <Button type="button" variant="ghost" onClick={onImportTeam} className="gap-2">
              <Settings2 className="h-4 w-4" aria-hidden="true" /> Já tenho uma equipe
            </Button>}
          </div>
          <p className="text-center text-xs text-muted-foreground">{isDraft ? `Rascunho salvo · Etapa ${draftStep} de 5` : "Você pode continuar de onde parou e ajustar sua configuração depois."}</p>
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
              Nova regra 16/12 (EC 141/2026): esta unidade ainda está em {Math.round(((query.data?.answers.weekly_minutes || 2520) / 60) * 10) / 10}h/sem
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
            ? `${(query.data?.answers.segment_custom || query.data?.answers.segment || 'geral').toUpperCase()} · ${query.data?.answers.sectors.length} setor(es) · ${query.data?.answers.shifts.length} turno(s) · ${query.data?.answers.employee_ids.length} pessoa(s) selecionada(s) para a configuração`
            : isDraft
            ? 'Configuração em andamento — continue de onde parou.'
            : 'Configure pelo chat guiado ou passo a passo nos cards.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {isCompleted && onPlan && <Button size="sm" onClick={onPlan}>Criar minha escala</Button>}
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

