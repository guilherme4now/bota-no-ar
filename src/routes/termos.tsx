import { createFileRoute } from "@tanstack/react-router";
import { LegacyShell } from "@/components/LegacyShell";

export const Route = createFileRoute("/termos")({
  head: () => ({
    meta: [
      { title: "Termos de Uso | AtentAi" },
      { name: "description", content: "Termos e condições de uso da plataforma AtentAi." },
      { property: "og:title", content: "Termos de Uso | AtentAi" },
      { property: "og:description", content: "Termos e condições de uso da plataforma AtentAi." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LegacyShell,
});
