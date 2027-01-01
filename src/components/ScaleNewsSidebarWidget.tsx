import { useEffect, useState, type FormEvent } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { ExternalLink, Newspaper, Plus, RefreshCw } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  getScaleNewsUpdates,
  upsertScaleNewsUpdate,
  type ScaleNewsItem,
} from '@/lib/scale/scale-news.functions';

const CATEGORY_LABEL: Record<ScaleNewsItem['category'], string> = {
  legislacao: 'Legislação',
  cct: 'CCT / Sindicato',
  clt: 'CLT',
  produto: 'Atentai',
};

export function ScaleNewsSidebarWidget({
  collapsed = false,
  canPublish = false,
  variant = 'topbar',
}: {
  collapsed?: boolean;
  canPublish?: boolean;
  variant?: 'topbar' | 'sidebar';
}) {
  const fetchNews = useServerFn(getScaleNewsUpdates);
  const publishNews = useServerFn(upsertScaleNewsUpdate);
  const [items, setItems] = useState<ScaleNewsItem[]>([]);
  const [source, setSource] = useState<'database' | 'fallback'>('fallback');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    title: '',
    summary: '',
    category: 'legislacao' as ScaleNewsItem['category'],
    impact_tag: 'Escala 5x2',
    source_url: '',
  });

  async function loadNews() {
    setLoading(true);
    try {
      const res = await fetchNews();
      setItems(res.items || []);
      setSource(res.source);
    } catch {
      // Keep existing items gracefully
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadNews();
  }, []);

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      const res = await publishNews({ data: form });
      setNotice(res.message);
      if (res.ok) {
        setForm({ title: '', summary: '', category: 'legislacao', impact_tag: 'Escala 5x2', source_url: '' });
        setShowForm(false);
        await loadNews();
      }
    } catch {
      setNotice('Não foi possível salvar a atualização.');
    } finally {
      setSaving(false);
    }
  }

  const latest = items[0];

  return (
    <>
      {variant === 'topbar' ? (
        <button
          type="button"
          className="topbar-news-pill"
          aria-label="Radar de mudanças da Escala 5x2"
          title={latest ? `Radar Escala 5x2: ${latest.title}` : 'Notícias e mudanças na Escala 5x2'}
          onClick={() => setOpen(true)}
        >
          <span className="topbar-news-dot" aria-hidden="true" />
          <Newspaper size={14} />
          <span className="topbar-news-label">Radar 5x2</span>
          {items.length > 0 && <span className="topbar-news-count">{items.length}</span>}
        </button>
      ) : (
        <div className="sidebar-news-wrap">
          <button
            type="button"
            className="sidebar-news-card"
            title="Notícias e mudanças na Escala 5x2"
            onClick={() => setOpen(true)}
          >
            <span className="sidebar-news-head">
              <Newspaper size={14} />
              {!collapsed && <strong>Radar Escala 5x2</strong>}
            </span>
            {!collapsed && (
              <span className="sidebar-news-title">
                {latest ? latest.title : 'Mudanças na legislação 5x2 e CLT'}
              </span>
            )}
            {!collapsed && <span className="sidebar-news-cta">Ver atualizações →</span>}
          </button>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Newspaper className="h-4 w-4 text-primary" />
              Radar de Mudanças · Escala 5x2
            </DialogTitle>
            <DialogDescription>
              Atualizações sobre a escala 5x2, CLT e Convenções Coletivas sincronizadas com o banco de dados do Atentai.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <span className="text-[11px] text-muted-foreground">
              Fonte: {source === 'database' ? 'Banco de dados ao vivo' : 'Base padrão (aguardando migration 0003)'}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => void loadNews()} disabled={loading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Atualizar
              </Button>
              {canPublish && (
                <Button type="button" size="sm" onClick={() => { setShowForm((v) => !v); setNotice(''); }}>
                  <Plus className="h-3.5 w-3.5" />
                  Nova atualização
                </Button>
              )}
            </div>
          </div>

          {notice && (
            <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
              {notice}
            </p>
          )}

          {showForm && canPublish && (
            <form onSubmit={handlePublish} className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
              <label className="block text-xs font-medium">
                Título da mudança
                <input
                  required
                  minLength={5}
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="Ex.: Nova regra aprovada para jornada 5x2 de 40h"
                  className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
                />
              </label>
              <label className="block text-xs font-medium">
                Resumo prático para o gestor
                <textarea
                  required
                  minLength={10}
                  maxLength={600}
                  rows={3}
                  value={form.summary}
                  onChange={(e) => setForm({ ...form, summary: e.target.value })}
                  placeholder="Explique o que mudou e como ajustar no Atentai Escala..."
                  className="mt-1 w-full rounded-md border border-border bg-background p-2.5 text-xs"
                />
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="block text-xs font-medium">
                  Categoria
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as ScaleNewsItem['category'] })}
                    className="admin-select mt-1 w-full text-xs"
                  >
                    <option value="legislacao">Legislação</option>
                    <option value="cct">CCT / Sindicato</option>
                    <option value="clt">CLT</option>
                    <option value="produto">Atentai</option>
                  </select>
                </label>
                <label className="block text-xs font-medium">
                  Link oficial (opcional)
                  <input
                    type="url"
                    value={form.source_url}
                    onChange={(e) => setForm({ ...form, source_url: e.target.value })}
                    placeholder="https://..."
                    className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowForm(false)}>
                  Cancelar
                </Button>
                <Button type="submit" size="sm" disabled={saving}>
                  {saving ? 'Salvando…' : 'Publicar no banco'}
                </Button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {items.map((item) => (
              <article key={item.id} className="rounded-xl border border-border bg-card p-3.5 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                    {CATEGORY_LABEL[item.category] || 'Escala 5x2'} · {item.impact_tag}
                  </span>
                  <span className="text-[11px] text-muted-foreground">
                    {(() => {
                      const d = new Date(item.published_at);
                      return Number.isNaN(d.getTime()) || d.getFullYear() < 2020 ? 'Atualizado' : d.toLocaleDateString('pt-BR');
                    })()}
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-foreground">{item.title}</h4>
                <p className="text-xs leading-relaxed text-muted-foreground">{item.summary}</p>
                {item.source_url && (
                  <a
                    href={item.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    Ler fonte oficial <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </article>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
