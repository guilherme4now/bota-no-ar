import { createFileRoute } from "@tanstack/react-router";
import { LegacyShell } from "@/components/LegacyShell";

export const Route = createFileRoute("/termos")({
  head: () => ({
    meta: [
      { title: "Termos de Uso | Atentai" },
      { name: "description", content: "Termos e condições de uso da plataforma Atentai." },
      { property: "og:title", content: "Termos de Uso | Atentai" },
      { property: "og:description", content: "Termos e condições de uso da plataforma Atentai." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LegacyShell,
});
