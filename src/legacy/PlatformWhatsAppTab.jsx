import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCheck,
  Lock,
  MessageCircle,
  RefreshCw,
  Search,
  Send,
  Smartphone,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { apiFetch, evolutionApiFetch } from './lib/api';

function formatPhoneBR(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('55')) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
  }
  if (digits.length === 12 && digits.startsWith('55')) {
    return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
  }
  return raw ? `+${digits || raw}` : 'Contato';
}

function formatShortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function formatDayLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Hoje';
  if (d.toDateString() === yesterday.toDateString()) return 'Ontem';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function getInitials(phone, org) {
  const cleanOrg = String(org || '').replace(/[^a-zA-ZÀ-ÿ0-9 ]/g, '').trim();
  if (cleanOrg && cleanOrg !== '—') {
    const parts = cleanOrg.split(/\s+/);
    return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
  }
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.slice(-2) || 'WA';
}

function moduleBadge(moduleKey) {
  if (moduleKey === 'scale') return { label: 'Escala 5x2', bg: '#e7f8ef', color: '#008069' };
  if (moduleKey === 'wallet') return { label: 'Bolso', bg: '#eef2ff', color: '#3730a3' };
  return { label: 'WhatsApp', bg: '#f0f2f5', color: '#54656f' };
}

const QUICK_REPLIES = [
  'Olá! Recebi sua mensagem aqui no Atentai, já estou verificando para você.',
  'Tudo certo! Sua solicitação foi registrada.',
  'Pode me enviar mais detalhes para eu te ajudar mais rápido?',
];

// Global WhatsApp Web-style mirrored inbox: real conversations grouped by contact with live send/receive.
export default function PlatformWhatsAppTab({ companyId, moduleKey, contactPhone, onNavigate } = {}) {
  const [messages, setMessages] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [contactInstance, setContactInstance] = useState(null);
  const bodyEndRef = useRef(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const params = new URLSearchParams();
      if (companyId) params.set('company_id', companyId);
      if (moduleKey) params.set('module_key', moduleKey);
      if (contactPhone) params.set('phone', contactPhone);
      const res = await apiFetch(`/platform/whatsapp-messages?${params}`);
      if (companyId && moduleKey && contactPhone) {
        const instanceRes = await evolutionApiFetch(`/api/evolution/instances?company_id=${companyId}&module_key=${moduleKey}`);
        if (instanceRes.ok) {
          const instanceBody = await instanceRes.json();
          setContactInstance(instanceBody.instance);
        }
      }
      if (!res.ok) throw new Error();
      const body = await res.json();
      setMessages(body.data || []);
      setError('');
    } catch {
      setError('Não foi possível sincronizar as mensagens do WhatsApp agora.');
      setMessages((m) => m || []);
    } finally {
      if (manual) setRefreshing(false);
    }
  }, [companyId, moduleKey, contactPhone]);

  useEffect(() => {
    load();
    const t = setInterval(() => load(false), 10000);
    return () => clearInterval(t);
  }, [load]);

  const threads = useMemo(() => {
    const map = new Map();
    for (const m of messages || []) {
      const key = `${m.instance_id}|${m.remote_phone}`;
      const inst = m.whatsapp_instances || {};
      if (!map.has(key)) {
        map.set(key, {
          key,
          instanceId: m.instance_id,
          phone: m.remote_phone,
          org: m.companies?.name || 'Cliente Atentai',
          moduleKey: inst.module_key || 'wallet',
          connectionStatus: inst.connection_status || 'open',
          instanceName: inst.instance_name || '',
          last: m,
          items: [],
          inboundCount: 0,
        });
      }
      const entry = map.get(key);
      entry.items.push(m);
      if (m.direction !== 'outbound') entry.inboundCount += 1;
    }
    return [...map.values()];
  }, [messages]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter((t) => {
      if (moduleFilter !== 'all' && t.moduleKey !== moduleFilter) return false;
      if (!q) return true;
      return (
        String(t.phone || '').toLowerCase().includes(q) ||
        formatPhoneBR(t.phone).toLowerCase().includes(q) ||
        String(t.org || '').toLowerCase().includes(q) ||
        String(t.last?.body || '').toLowerCase().includes(q)
      );
    });
  }, [threads, search, moduleFilter]);

  const current = useMemo(() => {
    const found = threads.find((t) => t.key === selected);
    if (found) return found;
    if (contactPhone && contactInstance) {
      return {
        key: `${contactInstance.id}|${contactPhone}`,
        instanceId: contactInstance.id,
        phone: contactPhone,
        org: 'Equipe · Escala 5x2',
        moduleKey: moduleKey || 'scale',
        connectionStatus: contactInstance.connection_status || 'open',
        items: threads.find((t) => t.phone === contactPhone)?.items || [],
      };
    }
    return null;
  }, [threads, selected, contactPhone, contactInstance, moduleKey]);

  const chronologicalItems = useMemo(() => {
    if (!current) return [];
    return [...current.items].reverse();
  }, [current]);

  useEffect(() => {
    if (current && bodyEndRef.current) {
      bodyEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [current?.key, chronologicalItems.length]);

  async function send(e) {
    e.preventDefault();
    if (!current || !text.trim()) return;
    if (contactPhone && !window.confirm(`Enviar esta mensagem para ${formatPhoneBR(current.phone)}?\n\n${text.trim()}`)) return;
    setSending(true);
    setError('');
    try {
      const res = await evolutionApiFetch('/api/evolution/messages/send', {
        method: 'POST',
        body: JSON.stringify({ instance_id: current.instanceId, number: current.phone, text: text.trim() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Falha ao enviar mensagem.');
      setText('');
      await load(false);
    } catch (err) {
      setError(err.message || 'Falha ao enviar mensagem.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="w-full space-y-3">
      {/* Top Bar (hidden when embedded in CRM contact drawer) */}
      {!contactPhone && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-xl bg-[#25D366] text-white shadow-xs">
            <MessageCircle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">Chat WhatsApp · Espelho ao vivo</h2>
            <p className="m-0 text-xs text-muted-foreground">
              Visualize e responda em tempo real as mensagens reais do seu WhatsApp conectado
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-[#25D366] animate-pulse" />
            Sincronização ativa (10s)
          </span>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Atualizar
          </button>
        </div>
      </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs font-medium text-destructive" role="alert">
          {error}
        </div>
      )}

      {/* WhatsApp Web Shell */}
      <div
        className="grid w-full overflow-hidden rounded-2xl border border-[#d1d7db] bg-white shadow-md grid-cols-1 md:grid-cols-[340px_minmax(0,1fr)]"
        style={{ height: 'min(74vh, 680px)', minHeight: 520 }}
      >
        {/* LEFT SIDEBAR: Conversations */}
        <aside
          aria-label="Conversas do WhatsApp"
          className={`${current ? 'hidden md:flex' : 'flex'} h-full flex-col border-r border-[#e9edef] bg-white min-h-0`}
        >
          {/* Sidebar Header */}
          <div className="flex items-center justify-between bg-[#f0f2f5] px-4 py-3 border-b border-[#e9edef]">
            <div className="flex items-center gap-2.5">
              <div className="grid h-9 w-9 place-items-center rounded-full bg-[#008069] text-xs font-bold text-white">
                AT
              </div>
              <div>
                <strong className="block text-sm font-semibold text-[#111b21]">Conversas</strong>
                <span className="text-[11px] text-[#667781]">
                  {threads.length} {threads.length === 1 ? 'contato' : 'contatos'}
                </span>
              </div>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('bolso', 'whatsapp')}
                className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#008069] border border-[#d1d7db] hover:bg-[#e7f8ef] transition"
              >
                + Conectar
              </button>
            )}
          </div>

          {/* Search & Module Filter */}
          <div className="space-y-2 border-b border-[#e9edef] bg-white p-2.5">
            <div className="flex items-center gap-2 rounded-lg bg-[#f0f2f5] px-3 py-1.5">
              <Search className="h-4 w-4 shrink-0 text-[#54656f]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Pesquisar número ou mensagem..."
                className="w-full bg-transparent text-xs text-[#111b21] placeholder:text-[#667781] outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {[
                ['all', 'Todas'],
                ['wallet', 'Bolso'],
                ['scale', 'Escala 5x2'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setModuleFilter(key)}
                  className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                    moduleFilter === key
                      ? 'bg-[#e7fce3] text-[#008069] font-semibold'
                      : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e9edef]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Thread List */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#f0f2f5]">
            {messages === null && (
              <div className="p-6 text-center text-xs text-[#667781]">Carregando conversas…</div>
            )}

            {messages !== null && filteredThreads.length === 0 && (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#e7fce3] text-[#008069]">
                  <Smartphone className="h-6 w-6" />
                </div>
                <strong className="text-sm font-semibold text-[#111b21]">
                  {threads.length === 0 ? 'Nenhuma conversa ainda' : 'Nenhum resultado na busca'}
                </strong>
                <p className="mt-1 text-xs leading-relaxed text-[#667781]">
                  {threads.length === 0
                    ? 'Assim que você conectar seu WhatsApp e enviar ou receber uma mensagem, ela aparecerá espelhada aqui automaticamente.'
                    : 'Tente buscar por outro telefone ou limpar o filtro acima.'}
                </p>
                {threads.length === 0 && onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('bolso', 'whatsapp')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#00a884] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#008f72]"
                  >
                    <Smartphone className="h-3.5 w-3.5" /> Conectar WhatsApp agora
                  </button>
                )}
              </div>
            )}

            {filteredThreads.map((t) => {
              const isSelected = t.key === current?.key;
              const badge = moduleBadge(t.moduleKey);
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSelected(t.key)}
                  className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition ${
                    isSelected ? 'bg-[#f0f2f5]' : 'bg-white hover:bg-[#f5f6f6]'
                  }`}
                >
                  <div className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#dfe5e7] text-xs font-bold text-[#54656f]">
                    {getInitials(t.phone, t.org)}
                    <span
                      className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-white ${
                        t.connectionStatus === 'open' ? 'bg-[#25D366]' : 'bg-amber-400'
                      }`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <strong className="truncate text-[13px] font-semibold text-[#111b21]">
                        {formatPhoneBR(t.phone)}
                      </strong>
                      <span className="shrink-0 text-[11px] text-[#667781]">
                        {formatShortTime(t.last?.created_at)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                        style={{ background: badge.bg, color: badge.color }}
                      >
                        {badge.label}
                      </span>
                      <span className="truncate text-[11px] text-[#667781]">{t.org}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-[#667781]">
                      {t.last?.direction === 'outbound' && (
                        <CheckCheck className="h-3.5 w-3.5 shrink-0 text-[#53bdeb]" />
                      )}
                      <span className="truncate">{t.last?.body || '[mídia]'}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* RIGHT PANE: Active WhatsApp Conversation */}
        <section
          className={`${current ? 'flex' : 'hidden md:flex'} h-full flex-col min-h-0`}
          style={{
            backgroundColor: '#efeae2',
            backgroundImage: 'radial-gradient(rgba(11, 20, 26, 0.05) 1px, transparent 0)',
            backgroundSize: '20px 20px',
          }}
        >
          {!current ? (
            <div className="flex flex-1 flex-col items-center justify-center bg-[#f0f2f5] px-8 text-center">
              <div className="mb-5 grid h-20 w-20 place-items-center rounded-full bg-white shadow-sm border border-[#e9edef]">
                <MessageCircle className="h-10 w-10 text-[#25D366]" />
              </div>
              <h3 className="m-0 text-xl font-light text-[#41525d]">Atentai WhatsApp Web</h3>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-[#667781]">
                Selecione uma conversa na barra lateral para acompanhar o espelho das mensagens do WhatsApp em tempo real e responder seus clientes ou equipe direto daqui.
              </p>
              {threads.length === 0 && onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('bolso', 'whatsapp')}
                  className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#00a884] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#008f72]"
                >
                  <Smartphone className="h-4 w-4" /> Conectar meu WhatsApp
                </button>
              )}
              <div className="mt-8 flex items-center gap-1.5 text-[11px] text-[#8696a0]">
                <Lock className="h-3 w-3" /> Espelhamento seguro vinculado à sua conta Atentai
              </div>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <header className="flex items-center justify-between gap-3 border-b border-[#d1d7db] bg-[#f0f2f5] px-4 py-2.5">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    aria-label="Voltar às conversas"
                    className="grid h-8 w-8 place-items-center rounded-full text-[#54656f] hover:bg-[#e9edef] md:hidden"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#008069] text-xs font-bold text-white">
                    {getInitials(current.phone, current.org)}
                  </div>
                  <div className="min-w-0">
                    <strong className="block truncate text-sm font-semibold text-[#111b21]">
                      {formatPhoneBR(current.phone)}
                    </strong>
                    <span className="flex items-center gap-1.5 text-[11px] text-[#667781]">
                      {current.connectionStatus === 'open' ? (
                        <Wifi className="h-3 w-3 text-[#25D366]" />
                      ) : (
                        <WifiOff className="h-3 w-3 text-amber-500" />
                      )}
                      {current.org} · {current.connectionStatus === 'open' ? 'WhatsApp conectado' : 'Reconectar WhatsApp'}
                    </span>
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{
                    background: moduleBadge(current.moduleKey).bg,
                    color: moduleBadge(current.moduleKey).color,
                  }}
                >
                  {moduleBadge(current.moduleKey).label}
                </span>
              </header>

              {/* Messages Stream */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
                {chronologicalItems.map((m, idx) => {
                  const isOut = m.direction === 'outbound';
                  const dayLabel = formatDayLabel(m.created_at);
                  const prevDayLabel = idx > 0 ? formatDayLabel(chronologicalItems[idx - 1].created_at) : null;
                  const showDayDivider = dayLabel && dayLabel !== prevDayLabel;
                  return (
                    <div key={m.id} className="space-y-2">
                      {showDayDivider && (
                        <div className="my-2 flex justify-center">
                          <span className="rounded-lg bg-white/90 px-3 py-1 text-[11px] font-medium text-[#54656f] shadow-xs">
                            {dayLabel}
                          </span>
                        </div>
                      )}
                      <div className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`relative max-w-[82%] rounded-xl px-3 py-2 text-[13px] leading-relaxed shadow-xs whitespace-pre-line ${
                            isOut
                              ? 'rounded-tr-none bg-[#d9fdd3] text-[#111b21]'
                              : 'rounded-tl-none bg-white text-[#111b21]'
                          }`}
                        >
                          <p className="m-0 break-words">{m.body || '[mídia]'}</p>
                          <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#667781]">
                            <time>{formatShortTime(m.created_at)}</time>
                            {isOut && <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" />}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bodyEndRef} />
              </div>

              {/* Quick Replies Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto border-t border-[#e9edef] bg-[#f7f8fa] px-3 py-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#008069]" />
                {QUICK_REPLIES.map((reply) => (
                  <button
                    key={reply}
                    type="button"
                    onClick={() => setText(reply)}
                    className="shrink-0 rounded-full border border-[#d1d7db] bg-white px-2.5 py-1 text-[11px] text-[#54656f] transition hover:border-[#00a884] hover:text-[#008069]"
                  >
                    {reply.slice(0, 38)}…
                  </button>
                ))}
              </div>

              {/* WhatsApp Composer */}
              <form
                onSubmit={send}
                className="flex items-center gap-2 border-t border-[#d1d7db] bg-[#f0f2f5] px-3 py-2.5"
              >
                <input
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Digite uma mensagem para enviar no WhatsApp..."
                  maxLength={4096}
                  aria-label="Mensagem"
                  className="h-10 flex-1 rounded-full border border-transparent bg-white px-4 text-sm text-[#111b21] placeholder:text-[#667781] shadow-2xs outline-none focus:border-[#00a884]"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  aria-label="Enviar mensagem"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white shadow-xs transition hover:bg-[#008f72] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
