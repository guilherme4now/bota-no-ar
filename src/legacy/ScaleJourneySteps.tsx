import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export default function ScaleJourneySteps({ labels, current }: { labels: string[]; current: number }) {
  return <nav aria-label="Etapas do processo" className="space-y-2">
    <p className="text-xs font-medium text-muted-foreground">Etapa {current + 1} de {labels.length} · {labels[current]}</p>
    <ol className="flex gap-1.5 sm:gap-3">
      {labels.map((label, index) => <li key={label} aria-current={index === current ? 'step' : undefined} className="flex-1 min-w-0">
        <div className={cn('h-1 rounded-full', index <= current ? 'bg-primary' : 'bg-muted')} />
        <span className={cn('mt-2 hidden sm:flex items-center gap-1 text-xs leading-tight', index === current ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
          {index < current && <Check className="size-3 shrink-0" aria-hidden="true" />}{label}
        </span>
      </li>)}
    </ol>
  </nav>;
}
