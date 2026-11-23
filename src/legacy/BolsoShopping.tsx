import { useState, type ComponentProps } from "react";
import { Plus, Trash2, ShoppingBasket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { toggleShoppingItem, type BolsoRoutine } from "@/lib/bolso-shortcuts";

export interface BolsoShoppingProps extends ComponentProps<"section"> {
  state: BolsoRoutine;
  update: (state: BolsoRoutine) => void;
  ready: boolean;
}
export function BolsoShopping({ state, update, ready, className, ...props }: BolsoShoppingProps) {
  const [name, setName] = useState("");
  const remaining = state.items.filter((item) => !item.done).length;
  function add(value: string) {
    const trimmed = value.trim();
    if (!trimmed || !ready) return;
    update({
      ...state,
      items: [...state.items, { id: crypto.randomUUID(), name: trimmed, done: false }],
    });
    setName("");
  }
  return (
    <section className={cn("bolso-shopping", className)} {...props}>
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <div className="min-w-0">
          <span className="module-kicker">Minha rotina</span>
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            <ShoppingBasket className="size-5 shrink-0 text-primary" />
            Lista de supermercado
          </h3>
        </div>
        <span className="shrink-0 text-sm text-muted-foreground">
          {remaining} pendente{remaining === 1 ? "" : "s"}
        </span>
      </header>
      <form
        className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          add(name);
        }}
      >
        <input
          aria-label="Item de supermercado"
          placeholder="O que falta em casa?"
          value={name}
          maxLength={160}
          onChange={(event) => setName(event.target.value)}
          className="h-10 min-w-0 rounded-md border border-input bg-background px-3 text-sm"
        />
        <Button
          size="icon"
          className="h-10 w-10"
          type="submit"
          disabled={!ready || !name.trim()}
          aria-label="Adicionar item"
        >
          <Plus />
        </Button>
      </form>
      {state.items.length === 0 && (
        <div className="py-5">
          <p className="mb-3 text-sm text-muted-foreground">Sua lista está vazia.</p>
          <div className="flex flex-wrap gap-2">
            {["Arroz", "Leite", "Ovos", "Frutas"].map((item) => (
              <Button
                key={item}
                variant="outline"
                size="sm"
                disabled={!ready}
                onClick={() => add(item)}
              >
                <Plus />
                {item}
              </Button>
            ))}
          </div>
        </div>
      )}
      <ul className="mt-3 divide-y divide-border">
        {state.items.map((item) => (
          <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2">
            <label className="flex min-w-0 items-center gap-3 text-sm">
              <Checkbox
                checked={item.done}
                onCheckedChange={() => update(toggleShoppingItem(state, item.id))}
                aria-label={`Comprado: ${item.name}`}
              />
              <span
                className={cn("break-words", item.done && "text-muted-foreground line-through")}
              >
                {item.name}
              </span>
            </label>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Excluir ${item.name}`}
              onClick={() =>
                update({ ...state, items: state.items.filter((row) => row.id !== item.id) })
              }
            >
              <Trash2 />
            </Button>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-muted-foreground">
        Lista pessoal salva neste navegador. Não registra despesas automaticamente.
      </p>
    </section>
  );
}
