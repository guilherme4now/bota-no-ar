import { lazy, Suspense, useState } from 'react';
import { Phone, Siren } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { emergencies } from '@/lib/protege/content';
const SosPanel = lazy(() => import('./SosPanel'));

// Public telephone numbers, not a dispatch API. Links only open the device's dialer.
// Source: https://www.gov.br/mcom/pt-br/noticias/2026/setembro/emergencia-voce-sabe-para-quem-ligar-quando-precisa-de-ajuda
const services = [
  { number: '190', name: 'Polícia Militar', detail: 'Crime em andamento ou risco à segurança.' },
  { number: '192', name: 'SAMU', detail: 'Urgência ou emergência médica.' },
  { number: '193', name: 'Corpo de Bombeiros', detail: 'Incêndio, acidente ou resgate.' },
] as const;

export function EmergencyContacts() {
  return (
    <div className="grid gap-2" aria-label="Telefones de emergência no Brasil">
      {services.map(service => (
        <a key={service.number} href={`tel:${service.number}`}
          className="flex min-h-12 items-center gap-3 rounded-lg border border-border bg-card p-3 text-left text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          aria-label={`Ligar ${service.number} — ${service.name}`}>
          <Phone size={19} aria-hidden="true" className="shrink-0" />
          <span className="flex-1 min-w-0">
            <strong className="block text-sm">{service.name}</strong>
            <span className="block text-xs text-muted-foreground">{service.detail}</span>
          </span>
          <strong className="text-lg tabular-nums">{service.number}</strong>
        </a>
      ))}
      <p className="text-xs text-muted-foreground">Os links abrem o discador, quando disponível. O Atentai não faz a ligação, não envia sua localização sem sua confirmação e não aciona equipes de resgate automaticamente.</p>
    </div>
  );
}

/** Independent of the private workspace query: no login data, AI or WhatsApp request. */
export function EmergencyQuickAccess({ onChecklist, userId }: { onChecklist: () => void; userId?: string }) {
  const [open, setOpen] = useState(false);
  const [showSos, setShowSos] = useState(false);
  return (
    <Dialog open={open} onOpenChange={value=>{setOpen(value);if(!value)setShowSos(false);}}>
      <DialogTrigger asChild>
        <Button type="button" variant="destructive" className="min-h-11">
          <Siren size={18} aria-hidden="true" /> Emergência
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Siren size={21} aria-hidden="true" /> Precisa de ajuda agora?</DialogTitle>
          <DialogDescription>Se estiver em perigo imediato, procure um local seguro e acione o serviço adequado. Não espere uma resposta do WhatsApp.</DialogDescription>
        </DialogHeader>
        <EmergencyContacts />
        {userId&&<><Button variant="outline" onClick={()=>setShowSos(!showSos)}>{showSos?'Ocultar contatos de confiança':'Avisar contatos de confiança (SOS)'}</Button>{showSos&&<Suspense fallback={<p role="status">Carregando contatos…</p>}><SosPanel userId={userId}/></Suspense>}</>}
        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-sm font-semibold">Orientações rápidas</h3>
          {emergencies.map(flow => (
            <details key={flow.id} className="rounded-lg border border-border p-3 text-sm">
              <summary className="cursor-pointer font-medium">{flow.title}</summary>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted-foreground">
                {flow.steps.map(step => <li key={step}>{step}</li>)}
              </ol>
            </details>
          ))}
        </div>
        <Button variant="outline" onClick={() => { setOpen(false); setShowSos(false); onChecklist(); }}>
          Abrir meu checklist de emergência
        </Button>
      </DialogContent>
    </Dialog>
  );
}
