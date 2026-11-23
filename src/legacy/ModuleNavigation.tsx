import { useRef, useState, type ComponentProps } from "react";
import { ChevronDown, Search, Check, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { normalizeSearch } from "@/lib/bolso-shortcuts";

export interface ModuleNavItem {
  key: string;
  label: string;
  icon?: LucideIcon;
}
export interface ModuleNavigationProps extends Omit<ComponentProps<"nav">, "onSelect"> {
  items: readonly ModuleNavItem[];
  value: string;
  onSelect: (key: string) => void;
  label: string;
}
export function ModuleNavigation({
  items,
  value,
  onSelect,
  label,
  className,
  ...props
}: ModuleNavigationProps) {
  const [query, setQuery] = useState("");
  const nav = useRef<HTMLElement>(null);
  const primary = items.slice(0, 3);
  const active = items.find((item) => item.key === value);
  const visible =
    active && !primary.some((item) => item.key === value)
      ? [...primary.slice(0, 2), active]
      : primary;
  function select(key: string) {
    onSelect(key);
    // Changing an area should not leave the visitor at the bottom of the previous one.
    if (nav.current && nav.current.getBoundingClientRect().top < 0)
      nav.current.scrollIntoView({ block: "start", behavior: "instant" });
  }
  return (
    <nav ref={nav} aria-label={label} className={cn("module-navigation", className)} {...props}>
      <div className="module-navigation-primary">
        {visible.map((item) => (
          <Button
            key={item.key}
            variant="ghost"
            aria-current={item.key === value ? "page" : undefined}
            className={cn("module-navigation-link", item.key === value && "is-active")}
            onClick={() => select(item.key)}
          >
            {item.icon && <item.icon />}
            <span>{item.label}</span>
          </Button>
        ))}
      </div>
      <DropdownMenu onOpenChange={() => setQuery("")}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            className="module-navigation-more"
            aria-label={`Todas as áreas de ${label}`}
          >
            <span>Mais</span>
            <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64 max-w-[calc(100vw-24px)]">
          <label className="flex items-center gap-2 border-b border-border p-2">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              aria-label={`Buscar área de ${label}`}
              placeholder="Buscar área…"
              className="w-full min-w-0 bg-transparent text-sm outline-none"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => event.stopPropagation()}
            />
          </label>
          {items
            .filter((item) => normalizeSearch(item.label).includes(normalizeSearch(query)))
            .map((item) => (
              <DropdownMenuItem key={item.key} onSelect={() => select(item.key)}>
                {item.icon && <item.icon />}
                <span className="min-w-0 flex-1">{item.label}</span>
                {item.key === value && <Check />}
              </DropdownMenuItem>
            ))}
          {!items.some((item) => normalizeSearch(item.label).includes(normalizeSearch(query))) && (
            <p className="p-3 text-sm text-muted-foreground">Nenhuma área encontrada.</p>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </nav>
  );
}
