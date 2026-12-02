import { useState, type ComponentProps } from "react";
import {
  Search,
  ArrowUpRight,
  Wallet,
  ShoppingCart,
  ShieldCheck,
  Dumbbell,
  Play,
  Music2,
  House,
  Car,
  Receipt,
  Utensils,
  HeartPulse,
  BookOpen,
  AppWindow,
  SlidersHorizontal,
  MessageCircle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  bolsoShortcuts,
  matchingShortcuts,
  normalizeSearch,
  type BolsoRoutine,
  type BolsoShortcut,
} from "@/lib/bolso-shortcuts";

const icons = {
  cart: ShoppingCart,
  shield: ShieldCheck,
  gym: Dumbbell,
  play: Play,
  music: Music2,
  home: House,
  car: Car,
  receipt: Receipt,
  food: Utensils,
  health: HeartPulse,
  book: BookOpen,
  apps: AppWindow,
};
export interface HomeEntry {
  id: string;
  description?: string | null;
  amount_cents: number;
  entry_date: string;
  kind: string;
}
export interface BolsoHomeProps extends ComponentProps<"section"> {
  state: BolsoRoutine;
  update: (value: BolsoRoutine) => void;
  ready: boolean;
  entries: HomeEntry[];
  onExpense: (shortcut: BolsoShortcut) => void;
  onNavigate: (tab: string) => void;
  onChat: (question: string) => void;
  quickPrompts?: string[];
}
export function BolsoHome({
  state,
  update,
  ready,
  entries,
  onExpense,
  onNavigate,
  onChat,
  quickPrompts,
  className,
  ...props
}: BolsoHomeProps) {
  const [query, setQuery] = useState("");
  const [customize, setCustomize] = useState(false);
  const shortcuts = query.trim()
    ? matchingShortcuts(query)
    : bolsoShortcuts.filter((item) => state.favorites.includes(item.id));
  const matches = query.trim()
    ? entries.filter((entry) =>
        normalizeSearch(`${entry.description || ""} ${entry.entry_date}`).includes(
          normalizeSearch(query),
        ),
      )
    : [];
  return (
    <section className={cn("bolso-home", className)} {...props}>
      <div className="bolso-home-heading">
        <span className="bolso-assistant-mark">
          <Wallet />
        </span>
        <h3>O que vamos organizar hoje?</h3>
      </div>
      <form
        className="bolso-command"
        onSubmit={(event) => {
          event.preventDefault();
          onChat(query.trim());
        }}
      >
        <label className="bolso-command-search">
          <Search className="size-5 shrink-0 text-muted-foreground" />
          <input
            aria-label="Buscar no Bolso"
            placeholder="Busque uma despesa ou pergunte ao Atentai…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
          />
          {query && (
            <Button
              variant="ghost"
              size="icon"
              type="button"
              aria-label="Limpar busca"
              onClick={() => setQuery("")}
            >
              <X />
            </Button>
          )}
        </label>
        <div className="bolso-command-footer">
          <span>Atentai no Bolso · Consultor financeiro</span>
          <Button type="submit" size="sm">
            <MessageCircle />
            <span>{query.trim() ? "Perguntar ao assistente" : "Conversar"}</span>
          </Button>
        </div>
      </form>
      {!query.trim() && quickPrompts && quickPrompts.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Sugestões rápidas do consultor">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onChat(prompt)}
              className="rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground transition hover:border-primary hover:text-foreground text-left"
            >
              {prompt}
            </button>
          ))}
        </div>
      )}
      {query.trim() && (
        <div className="bolso-search-results" aria-live="polite">
          <h4 className="mb-2 text-sm font-semibold">Lançamentos encontrados ({matches.length})</h4>
          {matches.length ? (
            <ul>
              {matches.slice(0, 5).map((entry) => (
                <li
                  key={entry.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 border-b border-border py-2 text-sm"
                >
                  <span className="min-w-0 break-words">
                    {entry.description || "Sem descrição"}
                    <small className="block text-muted-foreground">
                      {entry.entry_date.split("-").reverse().join("/")}
                    </small>
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {(entry.amount_cents / 100).toLocaleString("pt-BR", {
                      style: "currency",
                      currency: "BRL",
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum lançamento corresponde à busca.</p>
          )}
          {matches.length > 5 && (
            <Button variant="link" onClick={() => onNavigate("transactions")}>
              Ver todos os lançamentos
            </Button>
          )}
        </div>
      )}
      <div className="bolso-shortcuts-heading">
        <h4>{query.trim() ? "Atalhos encontrados" : "Despesas e assinaturas"}</h4>
        <Button variant="ghost" size="sm" onClick={() => setCustomize(true)}>
          <SlidersHorizontal />
          Personalizar
        </Button>
      </div>
      <div className="bolso-shortcut-grid">
        {shortcuts.map((item) => {
          const Icon = icons[item.icon];
          return (
            <Button
              key={item.id}
              variant="outline"
              className="bolso-shortcut"
              onClick={() => onExpense(item)}
            >
              <span
                className={cn(
                  "bolso-shortcut-icon",
                  ["netflix", "spotify"].includes(item.id) && "is-subscription",
                )}
              >
                <Icon />
              </span>
              <span>{item.label}</span>
              <ArrowUpRight className="bolso-shortcut-arrow" />
            </Button>
          );
        })}
      </div>
      {!shortcuts.length && (
        <p className="py-3 text-sm text-muted-foreground">
          Nenhum atalho {query.trim() ? "encontrado." : "selecionado. Escolha em Personalizar."}
        </p>
      )}
      <div className="bolso-home-links">
        <Button variant="ghost" size="sm" onClick={() => onNavigate("shopping")}>
          <ShoppingCart />
          Lista de compras
        </Button>
        <Button variant="ghost" size="sm" onClick={() => onNavigate("dashboard")}>
          <Wallet />
          Resumo financeiro
        </Button>
      </div>
      <Dialog open={customize} onOpenChange={setCustomize}>
        <DialogContent className="entry-dialog">
          <DialogHeader>
            <DialogTitle>O que faz parte da sua rotina?</DialogTitle>
            <DialogDescription>
              Escolha as despesas e assinaturas que quer ter à mão.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {bolsoShortcuts.map((item) => {
              const Icon = icons[item.icon];
              return (
                <label
                  key={item.id}
                  className="flex items-center gap-3 rounded-md border border-border p-3 text-sm"
                >
                  <Checkbox
                    disabled={!ready}
                    checked={state.favorites.includes(item.id)}
                    onCheckedChange={(checked) =>
                      update({
                        ...state,
                        favorites: checked
                          ? [...state.favorites, item.id]
                          : state.favorites.filter((id) => id !== item.id),
                      })
                    }
                  />
                  <Icon className="size-4 shrink-0 text-primary" />
                  {item.label}
                </label>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            Preferências salvas neste navegador. Os atalhos não conectam contas nem fazem
            pagamentos.
          </p>
          <Button onClick={() => setCustomize(false)}>Concluir</Button>
        </DialogContent>
      </Dialog>
    </section>
  );
}
