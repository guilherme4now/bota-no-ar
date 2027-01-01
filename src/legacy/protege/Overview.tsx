import { useState } from 'react';
import {
  AlertTriangle,
  HeartHandshake,
  ArrowRight,
  ClipboardCheck,
  LockKeyhole,
  MessageCircle,
  Plus,
  ScanEye,
  ShieldCheck,
  Siren,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { protectionScore } from '@/lib/protege/score';
import { money } from '@/lib/protege/schema';
import { useProtection } from './ProtectionContext';
import { WhatsAppPhoneSimulator } from '@/components/WhatsAppPhoneSimulator';

import { analyzeSuspiciousText, type ScamAnalysis } from '@/lib/protege/antiscam';

export function Overview() {
  const { data, navigate } = useProtection();
  const report = protectionScore(data.state.answers, data.assets);
  const pending = report.risks.filter((r) => !data.state.completed.includes(r.id));
  const [suspectText, setSuspectText] = useState('');
  const [analysis, setAnalysis] = useState<ScamAnalysis | null>(null);

  function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (!suspectText.trim()) return;
    setAnalysis(analyzeSuspiciousText(suspectText));
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-6">
        {/* Live Anti-Scam Analyzer */}
        <section className="rounded-xl border border-border bg-card p-4 space-y-3" aria-label="Analisador de sinais de golpe do Atentai Protege">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="protection-eyebrow">Tina Antigolpe · Por sinais</span>
              <h3 className="text-base font-semibold text-foreground">Recebeu mensagem, link ou pedido de PIX suspeito?</h3>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-0.5 text-[11px] font-medium text-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              Análise no dispositivo
            </span>
          </div>
          <p className="text-xs text-muted-foreground">Cole apenas o texto da mensagem, ou a transcrição do áudio/print. Remova dados pessoais e códigos. A análise não abre links nem envia o conteúdo ao servidor.</p>
          <form onSubmit={handleAnalyze} className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                maxLength={8000}
                value={suspectText}
                onChange={(e) => { setSuspectText(e.target.value); setAnalysis(null); }}
                placeholder="Cole mensagem, link ou transcrição de áudio/print…"
                aria-label="Colar mensagem ou link suspeito"
                className="h-10 w-full sm:flex-1 rounded-lg border border-border bg-background px-3 text-sm text-foreground"
              />
              <Button type="submit" size="sm" className="h-10 w-full sm:w-auto px-4" disabled={!suspectText.trim()}>
                <ScanEye className="h-4 w-4 mr-1.5" /> Analisar golpe
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Oi mãe, troquei de número, preciso de um PIX urgente agora',
                'Seu banco bloqueou sua conta! Clique em bit.ly/atualizar agora',
              ].map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => {
                    setSuspectText(example);
                    setAnalysis(analyzeSuspiciousText(example));
                  }}
                  className="rounded-full border border-border bg-muted/30 px-3 py-1 text-[11px] text-muted-foreground transition hover:border-primary hover:text-foreground text-left"
                >
                  Testar exemplo: “{example.slice(0, 38)}…”
                </button>
              ))}
            </div>
          </form>

          {analysis && (
            <div
              role="status"
              className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                analysis.level === 'alto'
                  ? 'border-destructive/40 bg-destructive/10 text-destructive'
                  : analysis.level === 'medio'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200'
                  : 'border-border bg-muted/40 text-foreground'
              }`}
            >
              <strong className="flex items-center gap-1.5 text-sm">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {analysis.headline}
              </strong>
              <ul className="list-disc pl-4 space-y-0.5">
                {analysis.signals.map((sig) => (
                  <li key={sig}>{sig}</li>
                ))}
              </ul>
              <p className="font-medium">{analysis.nextStep}</p>
              {analysis.level !== 'baixo' && (
                <div className="pt-1 flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="destructive" onClick={() => navigate('emergency')}>
                    <Siren className="h-3.5 w-3.5 mr-1" /> Abrir Modo Emergência
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => navigate('scams')}>
                    Treinar no Teste do Golpe
                  </Button>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="grid gap-3 sm:grid-cols-2" aria-label="Mais proteção">
          <button type="button" onClick={()=>navigate('family')} className="rounded-xl border border-border bg-card p-4 text-left hover:bg-muted"><HeartHandshake className="mb-2 text-primary" size={22}/><strong className="block">Protege Família</strong><span className="text-sm text-muted-foreground">Contatos de confiança e Cheguei bem</span></button>
          <button type="button" onClick={()=>navigate('digital')} className="rounded-xl border border-border bg-card p-4 text-left hover:bg-muted"><ShieldCheck className="mb-2 text-primary" size={22}/><strong className="block">Segurança digital</strong><span className="text-sm text-muted-foreground">Tina no WhatsApp e consulta de exposição</span></button>
        </section>
        <section className="protection-overview">
          <div>
            <span className="protection-eyebrow">
              <ShieldCheck size={17} />
              Minha proteção
            </span>
            <h2>
              Mais preparo.
              <br />
              Menos vulnerabilidades.
            </h2>
            <p>Cuide do que é seu, um passo de cada vez.</p>
            <div className="protection-actions">
              <Button onClick={() => navigate('diagnosis')}>
                <ClipboardCheck />
                {data.state.diagnosticCompleted ? 'Revisar diagnóstico' : 'Fazer meu diagnóstico'}
              </Button>
              <Button variant="outline" onClick={() => navigate('assets')}>
                <Plus />
                Adicionar um bem
              </Button>
            </div>
            <span className="protection-private">
              <LockKeyhole size={14} />
              Seus bens e documentos são privados.
            </span>
          </div>
          <div
            className="protection-score"
            aria-label={`Proteção ${data.state.diagnosticCompleted ? report.score : 'ainda não avaliada'}`}
          >
            <ShieldCheck size={32} />
            <strong>
              {data.state.diagnosticCompleted ? report.score : '—'}
              <small>/100</small>
            </strong>
            <span>{data.state.diagnosticCompleted ? report.classification : 'Diagnóstico pendente'}</span>
            <progress max="100" value={data.state.diagnosticCompleted ? report.score : 0} />
            <small>Score demonstrativo, não é avaliação de seguro.</small>
          </div>
        </section>

        <section className="protection-metrics" aria-label="Resumo patrimonial">
          {[
            ['Patrimônio cadastrado', money(report.total)],
            ['Sem proteção informada', money(report.exposed)],
            ['Ações pendentes', data.state.diagnosticCompleted ? String(pending.length) : '—'],
            ['Plano concluído', `${report.risks.filter(r=>data.state.completed.includes(r.id)).length}/${report.risks.length}`],
          ].map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </section>

        <section className="protection-next">
          <div>
            <span className="protection-eyebrow">{data.state.diagnosticCompleted ? 'Seu maior ponto de atenção' : 'Comece por aqui'}</span>
            <h3>{data.state.diagnosticCompleted ? pending[0]?.title ?? 'Mantenha seus cuidados em dia' : 'Descubra seus pontos de atenção'}</h3>
            <p>
              {data.state.diagnosticCompleted
                ? pending[0]?.why ?? 'Revise seu diagnóstico quando algo mudar na sua rotina.'
                : 'Responda 12 perguntas e receba um plano educativo para sua rotina.'}
            </p>
            <Button variant="outline" onClick={() => navigate(data.state.diagnosticCompleted ? 'recommendations' : 'diagnosis')}>
              Ver meu plano
              <ArrowRight />
            </Button>
          </div>
          <div>
            <h3>Próximos passos</h3>
            {(data.state.diagnosticCompleted ? pending.slice(0, 3) : report.risks.slice(0, 3)).map((r, i) => (
              <Button key={r.id} variant="ghost" className="protection-task" onClick={() => navigate(r.section)}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                <span>{r.title}</span>
                <ArrowRight />
              </Button>
            ))}
          </div>
        </section>

        <section className="protection-connection">
          <MessageCircle />
          <div>
            <h3>WhatsApp do Protege</h3>
            <p>{data.state.mockPhone ? 'Conexão demonstrativa · nenhum envio real' : 'Integração oficial aguardando configuração'}</p>
          </div>
          <Button variant="outline" onClick={() => navigate('whatsapp')}>
            {data.state.mockPhone ? 'Ver preferências' : 'Testar WhatsApp'}
          </Button>
        </section>
      </div>
      <WhatsAppPhoneSimulator product="protege" className="hidden xl:block xl:sticky xl:top-6" />
    </div>
  );
}
