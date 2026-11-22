import { createFileRoute } from '@tanstack/react-router';
import { LegacyShell } from '@/components/LegacyShell';
export const Route=createFileRoute('/protege')({
 head:()=>({meta:[{title:'Atentai Protege | Minha proteção e patrimônio'},{name:'description',content:'Diagnóstico educativo, inventário privado, prevenção de golpes e checklists de emergência no Atentai Protege.'},{property:'og:title',content:'Atentai Protege | Minha proteção'},{property:'og:description',content:'Organize seus bens, identifique pontos de atenção e prepare um plano educativo de proteção pessoal.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'},{name:'robots',content:'noindex'}]}),
 component:LegacyShell,
});
