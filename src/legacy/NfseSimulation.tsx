import { useEffect, useRef, useState, type Dispatch } from 'react';
import { MessageCircle, Send, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildClientWhatsappShareUrl, formatCentsBRL } from '@/lib/nfse-whatsapp-parser';
import type { SimulationAction, SimulationState } from '@/lib/nfse-simulation';

const examples = [
  { label: 'Faxina', text: 'Nota de R$ 150,00 para Cliente Exemplo por limpeza residencial' },
  { label: 'Reforma', text: 'Nota de R$ 850,00 para Cliente Exemplo por reforma de casa' },
  { label: 'Consultoria', text: 'Nota de R$ 450,00 para Empresa Exemplo por consultoria empresarial' },
];

export function NfseSimulation({ state, dispatch }: { state: SimulationState; dispatch: Dispatch<SimulationAction> }) {
  const [input, setInput] = useState('');
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [state.messages]);
  const send = (text: string) => { dispatch({ type: 'message', text }); setInput(''); };
  return <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-4">
      <div className="flex items-start gap-3 justify-between flex-wrap">
        <div>
          <h3 className="font-semibold text-base flex items-center gap-2"><MessageCircle className="h-5 w-5 text-primary" /> Simulador WhatsApp</h3>
          <p className="text-xs text-muted-foreground mt-1">Sem CNPJ, A1 ou consumo de créditos. Nada é transmitido.</p>
        </div>
        <span className="text-xs rounded-full bg-muted px-2 py-1">Sem valor fiscal</span>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Exemplos de serviços">
        {examples.map(example => <Button key={example.label} type="button" size="sm" variant="outline" onClick={() => send(example.text)}>{example.label}</Button>)}
      </div>
      <div ref={log} role="log" aria-live="polite" className="rounded-lg bg-muted/30 p-3 space-y-2.5 min-h-48 max-h-80 overflow-y-auto">
        {state.messages.map(message => <p key={message.id} className={message.sender === 'user'
          ? 'ml-auto max-w-[90%] rounded-xl bg-primary text-primary-foreground p-3 text-sm break-words'
          : 'mr-auto max-w-[95%] rounded-xl border border-border bg-card p-3 text-sm break-words'}>{message.text}</p>)}
      </div>
      {state.pending && <section aria-label="Revisar prévia de teste" className="rounded-lg border border-primary/40 bg-primary/5 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-medium">Confira antes de confirmar</h4>
          <strong className="text-lg tabular-nums">{formatCentsBRL(state.pending.valueCents!)}</strong>
        </div>
        <dl className="text-sm space-y-1">
          <div><dt className="text-muted-foreground inline">Cliente: </dt><dd className="inline">{state.pending.takerName || 'Cliente fictício'}</dd></div>
          <div><dt className="text-muted-foreground inline">Serviço: </dt><dd className="inline">{state.pending.description}</dd></div>
          <div><dt className="text-muted-foreground inline">Sugestão de código: </dt><dd className="inline">{state.pending.suggestedService.code} · {state.pending.suggestedService.label}</dd></div>
        </dl>
        <p className="text-xs text-muted-foreground">Código sugerido para treino; não representa enquadramento tributário confirmado.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={() => dispatch({ type: 'confirm' })}>Confirmar teste</Button>
          <Button type="button" variant="outline" onClick={() => dispatch({ type: 'discard' })}>Descartar</Button>
        </div>
      </section>}
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); send(input); }}>
        <input className="flex-1 min-w-0 min-h-11 rounded-md border border-border bg-background px-3 py-2 text-sm"
          aria-label="Mensagem de simulação" placeholder="Ex.: Nota de R$ 150 por faxina" value={input} maxLength={1500}
          onChange={e => setInput(e.target.value)} />
        <Button type="submit" disabled={!input.trim()}><Send className="h-4 w-4" /> Enviar</Button>
      </form>
    </section>
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="font-semibold text-base">Histórico de testes ({state.previews.length})</h3>
        <Button type="button" size="sm" variant="ghost" onClick={() => dispatch({ type: 'reset' })}>Limpar testes</Button>
      </div>
      {!state.previews.length && <p className="text-muted-foreground text-sm">Faça uma simulação e confirme para visualizar a prévia. O histórico fica somente nesta sessão.</p>}
      {state.previews.map(preview => <article key={preview.id} className="rounded-lg border border-border p-3 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2"><strong>{preview.id}</strong>
          <span className="text-xs flex gap-1 items-center text-muted-foreground">{preview.status === 'confirmed' && <CheckCircle2 className="h-3.5 w-3.5 text-primary" />}{preview.status === 'confirmed' ? 'Prévia confirmada' : 'Teste cancelado'}</span></div>
        <p className="font-semibold text-lg tabular-nums">{formatCentsBRL(preview.valueCents)}</p>
        <p className="text-muted-foreground break-words">{preview.name} · {preview.description}</p>
        <p className="text-xs text-muted-foreground">Sem valor fiscal</p>
        {preview.status === 'confirmed' && <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><a href={buildClientWhatsappShareUrl({ companyName: 'Atentaí Fácil', nfseNumber: preview.id, valueCents: preview.valueCents, environment: 'simulation' })} target="_blank" rel="noopener noreferrer">Compartilhar teste</a></Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => dispatch({ type: 'cancel', id: preview.id })}>Cancelar teste</Button>
        </div>}
      </article>)}
    </section>
  </div>;
}
