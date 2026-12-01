import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, PlayCircle, Settings2 } from 'lucide-react';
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
}

export default function ScaleSetupEntry({
  companyId,
  unitId,
  companyName,
  onComplete,
  open: controlledOpen,
  onOpenChange,
}: ScaleSetupEntryProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (v: boolean) => {
    setInternalOpen(v);
    onOpenChange?.(v);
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

  if (open) {
    return (
      <div className="auth-backdrop scale-setup-overlay">
        <div className="scale-crm scale-setup-dialog" role="dialog" aria-modal="true" aria-label="Configuração do Escala 5x2">
          <ScaleSetupWizard
            key={unitId}
            companyId={companyId}
            unitId={unitId}
            companyName={companyName}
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

  return (
    <section
      className={`scale-crm flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 mb-5 text-foreground ${
        isDraft
          ? 'border-amber-300 bg-amber-50/70'
          : isCompleted
          ? 'border-emerald-200 bg-emerald-50/50'
          : 'border-border bg-card'
      }`}
    >
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          {isCompleted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <CheckCircle2 className="h-3.5 w-3.5" /> Configuração salva
            </span>
          ) : isDraft ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
              <Clock className="h-3.5 w-3.5" /> Rascunho salvo · Etapa {draftStep} de 5
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              Nova empresa / unidade
            </span>
          )}
          <strong className="text-sm text-foreground">{companyName}</strong>
        </div>
        <p className="text-xs text-muted-foreground">
          {query.isPending
            ? 'Consultando histórico salvo desta empresa…'
            : query.error
            ? 'Não foi possível consultar sua configuração.'
            : isCompleted
            ? `Segmento: ${(query.data?.answers.segment || 'geral').toUpperCase()} · ${query.data?.answers.sectors.length} setores · ${query.data?.answers.shifts.length} turnos · ${query.data?.answers.employee_ids.length} colaboradores`
            : isDraft
            ? 'Você já salvou parte desta configuração. Clique ao lado para retomar exatamente de onde parou.'
            : 'Configure esta empresa/unidade do zero (Cards visuais ou Chat da Tina) — totalmente isolada das demais empresas.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={query.isPending || !!query.error}
          variant={isCompleted ? 'outline' : 'default'}
          onClick={() => setOpen(true)}
        >
          {isDraft ? <PlayCircle className="h-4 w-4 mr-1.5" /> : <Settings2 className="h-4 w-4 mr-1.5" />}
          {isCompleted ? 'Editar configuração' : isDraft ? 'Retomar de onde parou' : 'Começar configuração'}
        </Button>
        {query.error && (
          <Button variant="outline" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        )}
      </div>
    </section>
  );
}
