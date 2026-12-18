import { useRef, useState, type ComponentProps } from "react";
import { ChevronDown, Search, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { normalizeSearch } from "@/lib/bolso-shortcuts";
import { moduleAreas } from "@/lib/module-destinations";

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
  const [expanded, setExpanded] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const primary = items.slice(0, 3);
  const active = items.find((item) => item.key === value);
  const isSecondary = Boolean(active && !primary.some(item => item.key === value));
  function select(key: string) {
    onSelect(key);
    setExpanded(false);
    setQuery("");
    // Changing an area should not leave the visitor at the bottom of the previous one.
    if (nav.current && nav.current.getBoundingClientRect().top < 0)
      nav.current.scrollIntoView?.({ block: "start", behavior: "instant" });
  }
  return (
    <nav ref={nav} aria-label={label} className={cn("module-navigation", className)} {...props}>
      <div className="module-navigation-primary">
        {primary.map((item) => (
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
      <Button
        variant="outline"
        className={cn('module-navigation-more', isSecondary && 'is-active')}
        aria-label={`Todas as áreas de ${label}`}
        aria-expanded={expanded}
        aria-current={isSecondary ? 'page' : undefined}
        onClick={() => {
          setExpanded(!expanded);
          setQuery("");
        }}
      >
        <span>{isSecondary ? active?.label : 'Mais áreas'}</span>
        <ChevronDown />
      </Button>
      {expanded && (
        <div className="module-directory" onKeyDown={event => { if (event.key === 'Escape') { setExpanded(false); setQuery(''); } }}>
          <label className="module-directory-search">
            <Search size={16} />
            <input
              aria-label={`Buscar área de ${label}`}
              placeholder="Buscar uma área"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="module-directory-grid">
            {items
              .filter((item) => {
                const meta = moduleAreas[label]?.find((area) => area.key === item.key);
                return normalizeSearch(`${item.label} ${meta?.keywords ?? ""}`).includes(
                  normalizeSearch(query),
                );
              })
              .map((item) => {
                const meta = moduleAreas[label]?.find((area) => area.key === item.key);
                return (
                  <Button
                    key={item.key}
                    variant="ghost"
                    className={cn("module-directory-item", value === item.key && "is-active")}
                    aria-current={value === item.key ? "page" : undefined}
                    onClick={() => select(item.key)}
                  >
                    <span>
                      <strong>{item.label}</strong>
                      <span>{meta?.detail ?? "Abrir esta área"}</span>
                    </span>
                    <ArrowUpRight size={15} />
                  </Button>
                );
              })}
          </div>
          {!items.some((item) =>
            normalizeSearch(
              `${item.label} ${moduleAreas[label]?.find((area) => area.key === item.key)?.keywords ?? ""}`,
            ).includes(normalizeSearch(query)),
          ) && <p>Nenhuma área encontrada.</p>}
        </div>
      )}
    </nav>
  );
}
