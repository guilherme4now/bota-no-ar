import { lazy, Suspense, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

const AgentModule = lazy(() => import('./AgentModule'));

// A benefit of Escala, not a separate subscription or a scheduling workspace.
export default function FiscalReformView({ activeOrg, onSectionChange, growthOffer }) {
  const [consultation, setConsultation] = useState(null);
  useEffect(() => { onSectionChange?.('fiscal'); }, [onSectionChange]);
  const openConsultation = prompt => setConsultation(previous => ({
    prompt, sequence: (previous?.sequence || 0) + 1,
  }));

  return (
    <div className="module-shell">
      <header className="module-header">
        <div>
          <span className="module-kicker">Inclusa no plano Escala 5x2</span>
          <h2>Reforma tributária</h2>
        </div>
      </header>
      <section aria-label="Orientação tributária" className="rounded-2xl border border-border bg-card p-4 sm:p-5 space-y-4">
        <p className="text-sm text-muted-foreground">Organize as dúvidas e os próximos passos da sua empresa. Consulte fontes oficiais e confirme as orientações com sua contabilidade antes de decidir.</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            ['Diagnóstico da minha empresa','Entenda o que precisa ser revisado','Pergunte meu regime tributário e atividade. Faça um checklist de adaptação à reforma tributária com fontes oficiais e data de consulta; não invente exigências.'],
            ['Prazos e mudanças','Acompanhe as próximas etapas','Quais prazos e mudanças da reforma tributária afetam meu regime? Pergunte o regime primeiro, consulte fontes oficiais e informe a data.'],
            ['Notas e cadastros','Revise preparativos para documentos fiscais','Ajude a revisar os preparativos para notas e cadastro fiscal na reforma tributária. Pergunte meu regime e operação; cite fontes e não emita documentos.'],
            ['Simular cenários','Compare premissas com a contabilidade','Quero comparar cenários da reforma tributária de forma educativa. Pergunte regime, atividade e valores; explicite premissas e limites e cite fontes oficiais. Não afirme alíquotas sem verificação.'],
          ].map(([label,description,prompt])=><button key={label} type="button" className="text-left rounded-xl border border-border p-4 hover:border-primary focus-visible:outline-primary" onClick={()=>openConsultation(prompt)}><strong className="block text-sm text-foreground">{label}</strong><span className="block text-xs text-muted-foreground mt-1">{description}</span></button>)}
        </div>
        <div className="flex flex-wrap gap-2"><Button variant="outline" className="min-h-10 h-auto whitespace-normal" onClick={()=>openConsultation('Reforma tributária: quais mudanças preciso acompanhar na minha empresa? Consulte fontes oficiais, indique a data da informação e pergunte meu regime tributário se necessário.')}>Consultar reforma tributária</Button><Button variant="outline" asChild><a href="https://www.cgibs.gov.br/noticias" target="_blank" rel="noopener noreferrer">Notícias oficiais do IBS</a></Button></div>
        <p className="text-xs text-muted-foreground">Uso de IA conforme saldo. Pelo WhatsApp conectado da Escala: envie “Reforma tributária”.</p>
      </section>
      {consultation && (
        <section aria-label="Assistente da reforma tributária" className="mt-4">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-base font-semibold">Sua consulta tributária</h3>
            <Button variant="ghost" onClick={() => setConsultation(null)}>Fechar consulta</Button>
          </div>
          <Suspense fallback={<p role="status">Abrindo assistente…</p>}>
            <AgentModule key={consultation.sequence} activeOrg={activeOrg} scaleOnly fiscalOnly compact initialContext="escala" initialInput={consultation.prompt} />
          </Suspense>
        </section>
      )}
      {growthOffer && <div className="mt-4">{growthOffer}</div>}
    </div>
  );
}
