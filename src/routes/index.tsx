import { createFileRoute } from "@tanstack/react-router";
import { LegacyShell } from "@/components/LegacyShell";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Atentai | Bolso, Escala 5x2 e Protege" },
      { name: "description", content: "Organize gastos, escalas de equipe e cuidados com seu patrimônio no Atentai. Bolso, Escala 5x2 e Protege com privacidade e controle." },
      { property: "og:title", content: "Atentai | Bolso, Escala 5x2 e Protege" },
      { property: "og:description", content: "Finanças pessoais, turnos da equipe e prevenção educativa de golpes em um só lugar." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LegacyShell,
});
