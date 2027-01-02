import { useEffect, useId, useRef, useState, type Dispatch } from 'react';
import { Brush, CheckCircle2, ChevronDown, ClipboardCheck, FileText, Hammer, History, MessageCircle, Pencil, Send, Share2, ShieldCheck, Trash2, XCircle, BriefcaseBusiness } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ContextHelp, ContextTooltip } from '@/components/ui/context-tooltip';
import { TooltipProvider } from '@/components/ui/tooltip';
import { buildClientWhatsappShareUrl, COMMON_NFSE_SERVICES, formatCentsBRL } from '@/lib/nfse-whatsapp-parser';
import type { SimulationAction, SimulationPreview, SimulationState } from '@/lib/nfse-simulation';
import './nfse-simulation.css';

const examples = [
  { label: 'Faxina', icon: Brush, text: 'Nota de R$ 150,00 para Cliente Exemplo por limpeza residencial' },
  { label: 'Reforma', icon: Hammer, text: 'Nota de R$ 850,00 para Cliente Exemplo por reforma de casa' },
  { label: 'Consultoria', icon: BriefcaseBusiness, text: 'Nota de R$ 450,00 para Empresa Exemplo por consultoria empresarial' },
];

const actionClass = 'min-h-11 h-auto whitespace-normal py-2';
const serviceLabel = (code: string) => COMMON_NFSE_SERVICES.find(service => service.code === code)?.label;

function DocumentFields({ name, description, code, label }: { name: string; description: string; code: string; label?: string | undefined }) {
  return <dl className="grid gap-3 text-sm">
    <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">Cliente fictício</dt><dd className="mt-0.5 break-words font-medium">{name}</dd></div>
    <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">Descrição do serviço</dt><dd className="mt-0.5 break-words">{description}</dd></div>
    <div className="min-w-0"><dt className="text-xs font-medium text-muted-foreground">Código sugerido para treino</dt><dd className="mt-0.5 break-words"><span className="font-medium tabular-nums">{code}</span>{label && <span> · {label}</span>}</dd></div>
  </dl>;
}

function PreviewCard({ preview, expanded, onToggle, onCancel }: { preview: SimulationPreview; expanded: boolean; onToggle: () => void; onCancel: () => void }) {
  const id = useId();
  const confirmed = preview.status === 'confirmed';
  return <article className="rounded-xl border border-border bg-card p-4 space-y-3">
    <div className="flex items-start justify-between flex-wrap gap-2">
      <div className="min-w-0"><span className="text-xs text-muted-foreground font-medium">{preview.id}</span><p className="text-xl font-semibold tabular-nums break-words">{formatCentsBRL(preview.valueCents)}</p></div>
      <span className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${confirmed ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
        {confirmed ? <CheckCircle2 className="size-3.5" aria-hidden="true"/> : <XCircle className="size-3.5" aria-hidden="true"/>}
        {confirmed ? 'Prévia confirmada' : 'Teste cancelado'}
      </span>
    </div>
    <p className="text-sm text-muted-foreground break-words">{preview.name} · {preview.description}</p>
    <Button type="button" variant="outline" className={`${actionClass} w-full justify-between`} aria-expanded={expanded} aria-controls={id} onClick={onToggle}>
      {expanded ? 'Recolher prévia' : 'Visualizar prévia'} <ChevronDown className={expanded ? 'rotate-180' : ''} aria-hidden="true"/>
    </Button>
    <div id={id} hidden={!expanded} className="rounded-lg border border-border bg-muted/25 p-3 space-y-3">
      <div className="border-b border-dashed border-border pb-3 flex items-start gap-2">
        <FileText className="size-5 shrink-0 text-primary" aria-hidden="true"/>
        <div><h4 className="font-semibold text-sm">Prévia de nota de serviço</h4><p className="text-xs font-medium text-muted-foreground">SIMULAÇÃO — SEM VALOR FISCAL</p></div>
      </div>
      <DocumentFields name={preview.name} description={preview.description} code={preview.service} label={serviceLabel(preview.service)}/>
      <div className="flex flex-wrap justify-between gap-1 border-t border-dashed border-border pt-3 text-sm"><span className="text-muted-foreground">Valor do serviço (teste)</span><strong className="tabular-nums">{formatCentsBRL(preview.valueCents)}</strong></div>
      <p className="text-xs text-muted-foreground">{confirmed ? 'Nenhuma nota foi emitida ou enviada ao governo.' : 'O cancelamento ocorreu somente neste simulador.'}</p>
    </div>
    {confirmed && <div className="flex flex-wrap gap-2">
      <ContextTooltip title="Compartilhamento voluntário" description="Abre o WhatsApp com um texto identificado como simulação. Nenhuma mensagem é enviada automaticamente.">
        <Button asChild size="sm" variant="outline" className={actionClass}><a href={buildClientWhatsappShareUrl({ companyName: 'Atentaí Fiscal', nfseNumber: preview.id, valueCents: preview.valueCents, environment: 'simulation' })} target="_blank" rel="noopener noreferrer"><Share2 aria-hidden="true"/> Compartilhar teste</a></Button>
      </ContextTooltip>
      <Button type="button" size="sm" variant="ghost" className={actionClass} onClick={onCancel}><XCircle aria-hidden="true"/> Cancelar teste</Button>
    </div>}
  </article>;
}

export function NfseSimulation({ state, dispatch }: { state: SimulationState; dispatch: Dispatch<SimulationAction> }) {
  const [input, setInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [selection, setSelection] = useState<{ latest: string; open: string | null } | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const composerId = useId();
  const historyHeading = useRef<HTMLHeadingElement>(null);
  const previousLatest = useRef(state.previews[0]?.id ?? '');
  const clearButton = useRef<HTMLButtonElement>(null);
  const clearConfirmButton = useRef<HTMLButtonElement>(null);
  const latest = state.previews[0]?.id ?? '';
  const expandedId = selection?.latest === latest ? selection.open : latest || null;
  const canClear = state.messages.length > 1 || state.previews.length > 0 || Boolean(state.pending) || Boolean(input.trim());
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [state.messages]);
  useEffect(() => { if (confirmClear) clearConfirmButton.current?.focus(); }, [confirmClear]);
  useEffect(() => {
    if (latest && previousLatest.current !== latest) historyHeading.current?.focus();
    previousLatest.current = latest;
  }, [latest]);

  const send = (text: string) => {
    if (!text.trim()) return;
    dispatch({ type: 'message', text });
    setInput('');
  };
  function editPending() {
    const previous = [...state.messages].reverse().find(message => message.sender === 'user');
    if (!state.pending || !previous) return;
    setInput(previous.text);
    dispatch({ type: 'edit' });
    composer.current?.focus();
  }
  function reset() {
    dispatch({ type: 'reset' });
    setInput('');
    setSelection(null);
    setConfirmClear(false);
    composer.current?.focus();
  }
  return <TooltipProvider delayDuration={350} skipDelayDuration={120}>
    <div className="nfse-sim">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><MessageCircle className="size-6" aria-hidden="true"/></div>
          <div><h3 className="font-semibold text-xl leading-tight">Simulador WhatsApp</h3><p className="mt-1 text-sm text-muted-foreground">Experimente como a Tina prepara uma prévia de nota de serviço.</p></div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/5 text-primary px-3 py-1.5 text-xs font-semibold"><ShieldCheck className="size-4" aria-hidden="true"/> Sem valor fiscal</span>
      </header>
      <div className="nfse-sim-grid">
        <section aria-label="Conversa de simulação" className="min-w-0 rounded-2xl border border-border bg-card overflow-hidden">
          <div className="border-b border-border p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground font-semibold" aria-hidden="true">T</div>
              <div><h4 className="font-semibold">Tina</h4><p className="text-xs text-muted-foreground">Assistente fiscal · demonstração local</p></div>
            </div>
            <ol aria-label="Fluxo de simulação" className="nfse-sim-steps text-xs font-medium text-muted-foreground">
              <li><MessageCircle aria-hidden="true"/> Pedido</li><li><ClipboardCheck aria-hidden="true"/> Revisão</li><li><FileText aria-hidden="true"/> Prévia</li>
            </ol>
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Comece com um exemplo</p>
              <div className="flex flex-wrap gap-2" aria-label="Exemplos de serviços">
                {examples.map(({label,icon: Icon,text})=><ContextTooltip key={label} title={label} description="Preenche o pedido com dados fictícios, sem emissão real.">
                  <Button type="button" size="sm" variant="outline" className={actionClass} onClick={()=>send(text)} disabled={Boolean(state.pending)}><Icon aria-hidden="true"/>{label}</Button>
                </ContextTooltip>)}
              </div>
            </div>
          </div>
          <div className="nfse-sim-chat bg-muted/30">
            <div ref={log} role="log" aria-label="Conversa de teste" aria-live="polite" aria-relevant="additions" className="min-h-48 max-h-[25rem] overflow-y-auto space-y-3 p-4 sm:p-5">
              {state.messages.map(message=><div key={message.id} className={`flex items-end gap-2 ${message.sender==='user'?'justify-end':'justify-start'}`}>
                {message.sender==='agent'&&<span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary text-xs font-semibold" aria-hidden="true">T</span>}
                <div className={`min-w-0 max-w-[88%] sm:max-w-[86%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere] ${message.sender==='user'?'rounded-br-sm bg-primary text-primary-foreground':'rounded-bl-sm border border-border bg-card text-foreground'}`}>
                  <span className="sr-only">{message.sender==='user'?'Você: ':'Tina: '}</span>{message.text}
                </div>
              </div>)}
            </div>
          </div>
          {state.pending && <section aria-label="Revisar prévia de teste" className="m-3 sm:m-4 rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex items-start justify-between flex-wrap gap-2">
              <div><h4 className="font-semibold">Confira antes de confirmar</h4><span className="text-xs text-muted-foreground">Prévia aguardando revisão</span></div>
              <strong className="text-xl tabular-nums text-primary">{formatCentsBRL(state.pending.valueCents!)}</strong>
            </div>
            <div className="rounded-lg border border-border bg-card p-3">
              <DocumentFields name={state.pending.takerName || 'Cliente fictício'} description={state.pending.description || ''} code={state.pending.suggestedService.code} label={state.pending.suggestedService.label}/>
            </div>
            <ContextHelp label="Entenda o código sugerido" title="Código fiscal de teste" description="Saiba como interpretar a sugestão sem confundi-la com um enquadramento confirmado.">
              <p>O código é sugerido apenas para treino. Não representa enquadramento tributário confirmado; a classificação real deve ser validada antes de emitir.</p>
            </ContextHelp>
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
              <Button type="button" className={actionClass} onClick={()=>{dispatch({type:'confirm'});composer.current?.focus();}}><CheckCircle2 aria-hidden="true"/> Confirmar teste</Button>
              <Button type="button" variant="outline" className={actionClass} onClick={editPending}><Pencil aria-hidden="true"/> Editar pedido</Button>
            </div>
            <Button type="button" variant="ghost" className={`${actionClass} w-full text-muted-foreground`} onClick={()=>{dispatch({type:'discard'});composer.current?.focus();}}>Descartar</Button>
          </section>}
          <form className="border-t border-border p-4 sm:p-5 space-y-2" onSubmit={event=>{event.preventDefault();send(input);}}>
            <label className="block text-xs font-medium" htmlFor={composerId}>Sua mensagem de teste</label>
            <div className="nfse-sim-compose">
              <textarea ref={composer} id={composerId} rows={2} value={input} maxLength={1500} aria-label="Mensagem de simulação" placeholder="Ex.: Nota de R$ 150 por faxina" onChange={event=>setInput(event.target.value)} className="w-full min-w-0 resize-y rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"/>
              <Button type="submit" className={actionClass} disabled={!input.trim()}><Send aria-hidden="true"/> Enviar</Button>
            </div>
            <p className="text-xs text-muted-foreground">{state.pending ? 'Enviar outro pedido substitui a prévia em revisão. Você também pode confirmar ou descartar acima.' : 'Use somente dados fictícios. Nenhuma solicitação é enviada ao WhatsApp, à IA ou ao emissor.'}</p>
          </form>
        </section>
        <section aria-label="Histórico da simulação" className="min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2"><History className="size-5 shrink-0 text-primary mt-0.5" aria-hidden="true"/><div><h3 ref={historyHeading} tabIndex={-1} className="font-semibold text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded">Histórico de testes ({state.previews.length})</h3><p className="mt-1 text-xs text-muted-foreground">Somente nesta sessão · nenhuma nota emitida</p></div></div>
            <Button ref={clearButton} type="button" size="sm" variant="ghost" className={`${actionClass} text-muted-foreground`} disabled={!canClear||confirmClear} onClick={()=>setConfirmClear(true)}><Trash2 aria-hidden="true"/> Limpar testes</Button>
          </div>
          {confirmClear&&<div role="group" aria-label="Confirmar limpeza" className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
            <p className="text-sm font-medium">Limpar a conversa e todas as prévias desta sessão?</p><p className="text-xs text-muted-foreground">Não é possível desfazer a limpeza local.</p>
            <div className="flex flex-wrap gap-2"><Button ref={clearConfirmButton} type="button" variant="destructive" className={actionClass} onClick={reset}>Limpar tudo</Button><Button type="button" variant="outline" className={actionClass} onClick={()=>{setConfirmClear(false);requestAnimationFrame(()=>clearButton.current?.focus());}}>Voltar</Button></div>
          </div>}
          {!state.previews.length ? <div className="rounded-xl border border-dashed border-border bg-muted/20 p-5 text-center space-y-3">
            <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><FileText className="size-7" aria-hidden="true"/></div>
            <div><h4 className="font-semibold">Sua primeira prévia aparecerá aqui</h4><p className="text-sm text-muted-foreground mt-1">Escolha um serviço, revise os dados e confirme o teste.</p></div>
            <Button type="button" variant="outline" className={actionClass} onClick={()=>composer.current?.focus()}><Pencil aria-hidden="true"/> Escrever um pedido</Button>
          </div> : <div className="space-y-3">
            {state.previews.map(preview=><PreviewCard key={preview.id} preview={preview} expanded={expandedId===preview.id} onToggle={()=>setSelection({latest,open:expandedId===preview.id?null:preview.id})} onCancel={()=>dispatch({type:'cancel',id:preview.id})}/>)}
          </div>}
          <div className="border-t border-border pt-2">
            <ContextHelp label="O que muda na emissão real?" title="Simulação e emissão real" description="Veja as diferenças antes de configurar o ambiente fiscal.">
              <p>O simulador não utiliza CNPJ, certificado digital A1, saldo de créditos ou integração fiscal. A emissão real é uma etapa separada, depende da configuração do emissor e não acontece nesta tela. Se compartilhar um teste, somente um texto demonstrativo é preparado no WhatsApp, mediante sua ação.</p>
            </ContextHelp>
          </div>
        </section>
      </div>
    </div>
  </TooltipProvider>;
}
