import { createFileRoute } from "@tanstack/react-router";
import { LegacyShell } from "@/components/LegacyShell";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de Privacidade | AtentAi" },
      { name: "description", content: "Como a AtentAi coleta, usa e protege seus dados pessoais." },
      { property: "og:title", content: "Política de Privacidade | AtentAi" },
      { property: "og:description", content: "Como a AtentAi coleta, usa e protege seus dados pessoais." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LegacyShell,
});
