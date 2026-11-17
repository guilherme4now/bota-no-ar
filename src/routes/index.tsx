import { createFileRoute } from "@tanstack/react-router";
import { LegacyShell } from "@/components/LegacyShell";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "AtentAi | Finanças e Escalas com IA" },
      { name: "description", content: "AtentAi — Organize suas finanças pessoais e escalas de equipe com inteligência artificial, privacidade e controle." },
      { property: "og:title", content: "AtentAi | Finanças e Escalas com IA" },
      { property: "og:description", content: "Organize suas finanças pessoais e escalas de equipe com inteligência artificial." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LegacyShell,
});
