import { z } from "zod";

export const bolsoShortcuts = [
  {
    id: "market",
    label: "Supermercado",
    icon: "cart",
    description: "Supermercado",
    keywords: "compras mercado alimentação",
  },
  {
    id: "insurance",
    label: "Seguro",
    icon: "shield",
    description: "Seguro",
    keywords: "apólice proteção carro vida saúde",
  },
  {
    id: "gym",
    label: "Academia",
    icon: "gym",
    description: "Academia",
    keywords: "saúde treino mensalidade",
  },
  {
    id: "netflix",
    label: "Netflix",
    icon: "play",
    description: "Assinatura Netflix",
    keywords: "aplicativos streaming assinatura filmes",
  },
  {
    id: "spotify",
    label: "Spotify",
    icon: "music",
    description: "Assinatura Spotify",
    keywords: "aplicativos música assinatura",
  },
  {
    id: "home",
    label: "Moradia",
    icon: "home",
    description: "Moradia",
    keywords: "aluguel condomínio casa",
  },
  {
    id: "transport",
    label: "Transporte",
    icon: "car",
    description: "Transporte",
    keywords: "uber combustível ônibus gasolina",
  },
  {
    id: "bills",
    label: "Contas da casa",
    icon: "receipt",
    description: "Contas da casa",
    keywords: "água luz energia internet telefone",
  },
  {
    id: "food",
    label: "Restaurantes",
    icon: "food",
    description: "Restaurante",
    keywords: "ifood delivery alimentação almoço",
  },
  {
    id: "health",
    label: "Saúde",
    icon: "health",
    description: "Saúde",
    keywords: "farmácia remédio consulta plano",
  },
  {
    id: "education",
    label: "Educação",
    icon: "book",
    description: "Educação",
    keywords: "escola faculdade curso mensalidade",
  },
  {
    id: "apps",
    label: "Outros apps",
    icon: "apps",
    description: "Assinatura de aplicativo",
    keywords: "aplicativos assinatura apple google youtube prime",
  },
] as const;
export type BolsoShortcut = (typeof bolsoShortcuts)[number];
export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
export function matchingShortcuts(query: string) {
  const terms = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return bolsoShortcuts.filter((item) =>
    terms.every((term) => normalizeSearch(`${item.label} ${item.keywords}`).includes(term)),
  );
}
export const routineSchema = z.object({
  favorites: z.array(z.string()),
  items: z.array(z.object({ id: z.string(), name: z.string(), done: z.boolean() })),
});
export type BolsoRoutine = z.infer<typeof routineSchema>;
export const defaultRoutine = (): BolsoRoutine => ({
  favorites: ["market", "insurance", "gym", "netflix", "spotify", "home"],
  items: [],
});
export const routineStorageKey = (userId: string) => `atentai:bolso:routine:v1:${userId}`;
export function readRoutine(raw: string | null): BolsoRoutine {
  if (!raw) return defaultRoutine();
  try {
    const result = routineSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : defaultRoutine();
  } catch {
    return defaultRoutine();
  }
}
export function toggleShoppingItem(state: BolsoRoutine, id: string): BolsoRoutine {
  return {
    ...state,
    items: state.items.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
  };
}
