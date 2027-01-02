import { CalendarDays, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hasModuleAccess } from '@/lib/billing/module-recommendations';

interface Props {
  source: 'scale' | 'reform' | 'fiscal';
  enabledModules: readonly string[];
  canManagePlan: boolean;
  onNavigate: (view: string, section?: string) => void;
}

// A single contextual next step, not a modal or paid AI call. Never put it
// inside the schedule calculator, publication controls or fiscal form.
export default function ModuleGrowthCard({ source, enabledModules, canManagePlan, onNavigate }: Props) {
  const fiscal = source === 'fiscal';
  const hasScale = hasModuleAccess(enabledModules, 'scale');
  const hasFiscal = hasModuleAccess(enabledModules, 'facil');
  if (fiscal && (hasScale || !canManagePlan)) return null;

  const Icon = fiscal ? CalendarDays : FileText;
  const title = fiscal ? 'Organize sua equipe com a Escala 5x2' : 'Da reforma tributária à nota fiscal';
  return (
    <section aria-label="Complemento para sua empresa" className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="size-5" aria-hidden="true" /></div>
        <div className="min-w-0 flex-1 space-y-2">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-sm text-muted-foreground">{fiscal
            ? 'Planeje turnos, folgas e férias. A orientação sobre a Reforma Tributária está inclusa na Escala.'
            : 'No Atentaí Fiscal, você pode conhecer a formalização e simular uma nota de serviço pelo WhatsApp. A emissão oficial depende da integração e da habilitação fiscal.'}</p>
          <div className="flex flex-wrap gap-2">
            {fiscal ? (
              <Button size="sm" variant="outline" onClick={() => onNavigate('subscription', 'scale')}>Ver planos com Escala</Button>
            ) : (
              <>
                <Button size="sm" variant="outline" onClick={() => onNavigate('nfse', hasFiscal ? 'start' : 'simulation')}>{hasFiscal ? 'Abrir Atentaí Fiscal' : 'Simular uma nota'}</Button>
                {canManagePlan && !hasFiscal && <Button size="sm" variant="ghost" onClick={() => onNavigate('subscription', 'facil')}>Ver planos com Fiscal</Button>}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
