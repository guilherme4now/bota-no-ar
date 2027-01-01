import { Button } from '@/components/ui/button';

type Summary={income_cents?:number;expense_cents?:number;balance_cents?:number;is_demo?:boolean};
const money=(c:number)=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});

export default function BolsoBalanceSummary({summary,onAdd,onDetails}:{summary:Summary|null;onAdd:()=>void;onDetails:()=>void}){
  if(!summary)return null;
  if(summary.is_demo)return <section aria-label="Resumo financeiro" className="rounded-2xl border border-border bg-card p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
    <div><h3 className="font-semibold">Comece seu controle financeiro</h3><p className="text-sm text-muted-foreground">O resumo de demonstração não representa seu dinheiro. Registre um lançamento real para acompanhar o saldo.</p></div>
    <Button size="sm" onClick={onAdd}>Novo lançamento</Button>
  </section>;
  const {income_cents:income,expense_cents:expense,balance_cents:balance}=summary;
  if(![income,expense,balance].every(v=>typeof v==='number'&&Number.isSafeInteger(v)))return <p role="status" className="text-sm text-muted-foreground mb-4">Resumo financeiro temporariamente indisponível.</p>;
  return <section aria-label="Resumo financeiro" className="rounded-2xl border border-border bg-card p-4 sm:p-5 mb-4">
    <div className="flex justify-between items-center gap-3"><div><p className="text-sm text-muted-foreground">Saldo registrado</p><strong className="text-2xl sm:text-3xl font-semibold tabular-nums">{money(balance!)}</strong></div><Button variant="outline" size="sm" onClick={onDetails}>Ver resumo</Button></div>
    <div className="grid grid-cols-2 gap-3 mt-4 pt-3 border-t border-border"><div><p className="text-xs text-muted-foreground">Entradas</p><strong className="text-base tabular-nums text-primary">{money(income!)}</strong></div><div><p className="text-xs text-muted-foreground">Despesas</p><strong className="text-base tabular-nums">{money(expense!)}</strong></div></div>
    <p className="text-xs text-muted-foreground mt-3">Com base nos lançamentos registrados no Atentaí, não no saldo bancário em tempo real.</p>
  </section>;
}
