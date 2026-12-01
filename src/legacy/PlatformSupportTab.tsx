import { useCallback, useEffect, useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { CheckCircle2, LifeBuoy, LoaderCircle, RefreshCw, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getAdminSupportTickets,
  getAdminTicketReplies,
  replyAdminSupportTicket,
  type AdminSupportReply,
  type AdminSupportTicket,
} from '@/lib/admin/platform-support.functions';

const STATUS_LABEL: Record<string, string> = {
  open: 'Aberto',
  in_progress: 'Em andamento',
  waiting_client: 'Aguardando cliente',
  resolved: 'Resolvido',
};

const PRIORITY_LABEL: Record<string, string> = {
  low: 'Baixa',
  normal: 'Normal',
  high: 'Alta',
  urgent: 'Urgente',
};

export default function PlatformSupportTab() {
  const fetchTickets = useServerFn(getAdminSupportTickets);
  const fetchReplies = useServerFn(getAdminTicketReplies);
  const sendReplyFn = useServerFn(replyAdminSupportTicket);

  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>('all');
  const [selected, setSelected] = useState<AdminSupportTicket | null>(null);
  const [replies, setReplies] = useState<AdminSupportReply[]>([]);
  const [replyBody, setReplyBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTickets();
      setTickets(res.tickets || []);
    } finally {
      setLoading(false);
    }
  }, [fetchTickets]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  async function openTicket(t: AdminSupportTicket) {
    setSelected(t);
    setNotice('');
    try {
      const res = await fetchReplies({ data: { ticketId: t.id } });
      setReplies(res.replies || []);
    } catch {
      setReplies([]);
    }
  }

  async function handleRespond(nextStatus?: 'open' | 'in_progress' | 'waiting_client' | 'resolved') {
    if (!selected) return;
    if (!replyBody.trim() && !nextStatus) return;
    setBusy(true);
    setNotice('');
    try {
      const res = await sendReplyFn({
        data: {
          ticketId: selected.id,
          ...(replyBody.trim() ? { body: replyBody.trim() } : {}),
          ...(nextStatus ? { status: nextStatus } : replyBody.trim() && !isInternal ? { status: 'waiting_client' as const } : {}),
          isInternal,
        },
      });
      setNotice(res.message);
      if (res.ok) {
        setReplyBody('');
        setIsInternal(false);
        await loadTickets();
        const refreshed = await fetchReplies({ data: { ticketId: selected.id } });
        setReplies(refreshed.replies || []);
        if (nextStatus) setSelected({ ...selected, status: nextStatus });
      }
    } finally {
      setBusy(false);
    }
  }

  const visible = tickets.filter((t) => filter === 'all' || t.status === filter);
  const openCount = tickets.filter((t) => t.status === 'open' || t.status === 'in_progress').length;

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <LoaderCircle className="h-4 w-4 animate-spin" /> Carregando tickets de suporte…
      </div>
    );
  }

  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-xs text-muted-foreground">{selected.user_email} · {PRIORITY_LABEL[selected.priority] || selected.priority}</span>
            <h3 className="text-base font-bold text-foreground">{selected.subject}</h3>
          </div>
          <Button variant="outline" size="sm" onClick={() => setSelected(null)}>Voltar à fila</Button>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 text-xs leading-relaxed text-foreground">
          <div className="mb-2 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>Status atual: <strong className="text-foreground">{STATUS_LABEL[selected.status] || selected.status}</strong></span>
            <span>{new Date(selected.created_at).toLocaleString('pt-BR')}</span>
          </div>
          <p className="whitespace-pre-line">{selected.description}</p>
        </div>

        <div className="space-y-2">
          <h4 className="text-xs font-semibold uppercase text-muted-foreground">Histórico da conversa ({replies.length})</h4>
          {replies.map((r) => (
            <div key={r.id} className="rounded-xl border border-border bg-card p-3 text-xs">
              <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
                <span>{r.is_internal ? '🔒 Nota interna (Admin)' : 'Mensagem'}</span>
                <span>{new Date(r.created_at).toLocaleString('pt-BR')}</span>
              </div>
              <p className="whitespace-pre-line text-foreground">{r.body}</p>
            </div>
          ))}
          {replies.length === 0 && <p className="text-xs text-muted-foreground">Nenhuma resposta registrada ainda.</p>}
        </div>

        {notice && <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">{notice}</p>}

        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <textarea
            rows={3}
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            placeholder="Escreva a resposta para o cliente…"
            className="w-full rounded-lg border border-border bg-background p-2.5 text-xs text-foreground"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input type="checkbox" checked={isInternal} onChange={(e) => setIsInternal(e.target.checked)} />
              Nota interna (visível só para equipe)
            </label>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRespond('in_progress')}>
                Em andamento
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRespond('resolved')}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Resolver
              </Button>
              <Button size="sm" disabled={busy || !replyBody.trim()} onClick={() => void handleRespond()}>
                <Send className="h-3.5 w-3.5" /> Enviar resposta
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <LifeBuoy className="h-4 w-4 text-primary" /> Central de Suporte (Admin)
          </h3>
          <p className="text-xs text-muted-foreground">
            {openCount} chamado(s) aguardando atendimento · {tickets.length} total.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void loadTickets()}>
          <RefreshCw className="h-3.5 w-3.5" /> Atualizar
        </Button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[
          ['all', `Todos (${tickets.length})`],
          ['open', 'Abertos'],
          ['in_progress', 'Em andamento'],
          ['waiting_client', 'Aguardando cliente'],
          ['resolved', 'Resolvidos'],
        ].map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => { if (k) setFilter(k); }}
            className={`bolso-pill text-xs ${filter === k ? 'selected' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {visible.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => void openTicket(t)}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-left transition hover:border-primary"
          >
            <div className="min-w-0">
              <strong className="block truncate text-sm font-semibold text-foreground">{t.subject}</strong>
              <span className="block truncate text-xs text-muted-foreground">
                {t.user_email} · {PRIORITY_LABEL[t.priority] || t.priority} · {new Date(t.created_at).toLocaleString('pt-BR')}
              </span>
            </div>
            <span className={`demo-status ${t.status === 'resolved' ? 'approved' : t.status === 'open' ? 'pending' : 'adjustment'}`}>
              {STATUS_LABEL[t.status] || t.status}
            </span>
          </button>
        ))}
        {visible.length === 0 && <p className="empty-state">Nenhum ticket encontrado neste filtro.</p>}
      </div>
    </div>
  );
}
