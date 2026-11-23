import { createFileRoute } from "@tanstack/react-router";
import { LegacyShell } from "@/components/LegacyShell";

export const Route = createFileRoute("/privacidade")({
  head: () => ({
    meta: [
      { title: "Política de Privacidade | Atentai" },
      { name: "description", content: "Como o Atentai coleta, usa e protege seus dados pessoais." },
      { property: "og:title", content: "Política de Privacidade | Atentai" },
      { property: "og:description", content: "Como o Atentai coleta, usa e protege seus dados pessoais." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LegacyShell,
});
