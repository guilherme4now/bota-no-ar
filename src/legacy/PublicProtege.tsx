import { ShieldCheck, ScanEye, FolderLock, Siren } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IntroductionPreview } from "./IntroductionPreview";
export interface PublicProtegeProps {
  onAuth: (mode: string, plan: string) => void;
}
const benefits = [
  { icon: ScanEye, title: "Antigolpe", detail: "Aprenda a reconhecer sinais de fraude." },
  {
    icon: FolderLock,
    title: "Bens e seguros",
    detail: "Organize documentos, apólices e vencimentos.",
  },
  { icon: Siren, title: "Emergência", detail: "Tenha os próximos passos à mão." },
];
export default function PublicProtege({ onAuth }: PublicProtegeProps) {
  return (
    <section className="public-protege" aria-label="Conheça o Atentai Protege">
      <header>
        <ShieldCheck size={24} />
        <h3>Atentai Protege</h3>
        <p>Prevenção de golpes e organização do que é seu.</p>
      </header>
      <div className="public-protege-benefits">
        {benefits.map(({ icon: Icon, title, detail }) => (
          <div key={title}>
            <Icon size={20} />
            <strong>{title}</strong>
            <p>{detail}</p>
          </div>
        ))}
      </div>
      <IntroductionPreview moduleKey="protege" onSeen={() => {}} />
      <Button onClick={() => onAuth("signup", "protege")}>Começar no Protege</Button>
      <p className="public-protege-note">
        Orientações educativas, sem garantia de proteção ou recuperação de valores. O WhatsApp e a
        conversa desta prévia são simulados.
      </p>
    </section>
  );
}
