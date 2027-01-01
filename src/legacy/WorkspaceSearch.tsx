import { useState } from "react";
import { ArrowUpRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { searchWorkspace, type WorkspaceDestination } from "@/lib/workspace-search";
export interface WorkspaceSearchProps {
  items: WorkspaceDestination[];
  onNavigate: (view: string, section?: string) => void;
}
export default function WorkspaceSearch({ items, onNavigate }: WorkspaceSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const results = searchWorkspace(items, query);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="workspace-search-trigger" aria-label="Buscar no Atentai">
          <Search size={16} />
          <span>Buscar no Atentai</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="workspace-search-popover" align="start">
        <label className="workspace-search-input">
          <Search size={16} />
          <input
            autoFocus
            type="search"
            aria-label="Buscar áreas do Atentai"
            placeholder="Escala, gastos, seguros…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="workspace-search-results" aria-live="polite">
          {(query.trim() ? results : items.slice(0, 5)).map((item) => (
            <Button
              key={`${item.view}-${item.section ?? ""}`}
              variant="ghost"
              onClick={() => {
                setOpen(false);
                setQuery("");
                onNavigate(item.view, item.section);
              }}
            >
              {item.label}
              <ArrowUpRight size={15} />
            </Button>
          ))}
          {query.trim() && results.length === 0 && <p>Nenhuma área encontrada.</p>}
        </div>
        <small>Busca nas áreas disponíveis · sem usar tokens</small>
      </PopoverContent>
    </Popover>
  );
}
