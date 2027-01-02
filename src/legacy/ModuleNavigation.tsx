import { useId, useRef, useState, type ComponentProps } from "react";
import { ChevronDown, Search, ArrowUpRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContextTooltip } from "@/components/ui/context-tooltip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { normalizeSearch } from "@/lib/bolso-shortcuts";
import { moduleAreas } from "@/lib/module-destinations";

// Some primary entries are groups, rather than individual destinations.
const groupDetails: Record<string, Record<string, string>> = {
  Bolso: {
    home: "Acesse seus atalhos e sua lista de compras.",
    dashboard: "Acompanhe entradas, saídas, saldo e reserva.",
    chat: "Converse com o assistente, conecte o WhatsApp e ajuste suas preferências.",
  },
  Escala: {
    planning: "Gere a escala, revise a cobertura e consulte as escalas salvas.",
    crm: "Gerencie colaboradores, férias e solicitações.",
    chat: "Converse com a Tina e configure o canal WhatsApp da equipe.",
    "my-shifts": "Consulte seus turnos e folgas.",
    "my-availability": "Informe sua disponibilidade.",
    "my-requests": "Acompanhe suas solicitações de troca.",
  },
  Protege: {
    overview: "Confira seu diagnóstico e recomendações de proteção.",
    scams: "Reconheça golpes e consulte orientações para emergências.",
    assets: "Organize bens, documentos, seguros e vencimentos.",
  },
  NFSe: {
    issue: "Prepare e valide a nota conforme o ambiente fiscal disponível.",
    simulation: "Experimente o fluxo sem emitir uma nota real.",
  },
};

function areaDescription(label: string, key: string) {
  return groupDetails[label]?.[key] ?? moduleAreas[label]?.find(area => area.key === key)?.detail ?? "Abra esta área do Atentaí.";
}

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
  const moreRef = useRef<HTMLButtonElement>(null);
  const directoryId = useId();
  const primary = items.slice(0, 3);
  const active = items.find((item) => item.key === value);
  const isSecondary = Boolean(active && !primary.some(item => item.key === value));
  function select(key: string, fromDirectory = false) {
    onSelect(key);
    setExpanded(false);
    setQuery("");
    if (fromDirectory) moreRef.current?.focus();
    // Changing an area should not leave the visitor at the bottom of the previous one.
    if (nav.current && nav.current.getBoundingClientRect().top < 0)
      nav.current.scrollIntoView?.({ block: "start", behavior: "instant" });
  }
  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={120}>
    <nav ref={nav} aria-label={label} className={cn("module-navigation", className)} {...props}>
      <div className="module-navigation-primary">
        {primary.map((item) => (
          <ContextTooltip key={item.key} title={item.label} description={areaDescription(label, item.key)} side="bottom">
          <Button type="button"
            variant="ghost"
            aria-current={item.key === value ? "page" : undefined}
            className={cn("module-navigation-link", item.key === value && "is-active")}
            onClick={() => select(item.key)}
          >
            {item.icon && <item.icon />}
            <span>{item.label}</span>
          </Button>
          </ContextTooltip>
        ))}
      </div>
      <ContextTooltip title="Todas as áreas" description="Abra o menu para encontrar as outras funções disponíveis neste módulo." side="bottom">
      <Button type="button" ref={moreRef}
        variant="outline"
        className={cn('module-navigation-more', isSecondary && 'is-active')}
        aria-label={`Todas as áreas de ${label}`}
        aria-expanded={expanded}
        aria-controls={expanded ? directoryId : undefined}
        aria-current={isSecondary ? 'page' : undefined}
        onClick={() => {
          setExpanded(!expanded);
          setQuery("");
        }}
      >
        <span>{isSecondary ? active?.label : 'Mais áreas'}</span>
        <ChevronDown />
      </Button>
      </ContextTooltip>
      {expanded && (
        <div id={directoryId} className="module-directory" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setExpanded(false); setQuery(''); moreRef.current?.focus(); } }}>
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
                return (
                  <Button type="button"
                    key={item.key}
                    variant="ghost"
                    className={cn("module-directory-item", value === item.key && "is-active")}
                    aria-current={value === item.key ? "page" : undefined}
                    onClick={() => select(item.key, true)}
                  >
                    <span>
                      <strong>{item.label}</strong>
                      <span>{areaDescription(label, item.key)}</span>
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
    </TooltipProvider>
  );
}
