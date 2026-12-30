import { useState } from 'react';
import { ArrowUpRight, Building2, CheckCircle2, FileText, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { checkCnpjFormat, CNPJ_STATUS_URL, NATIONAL_NFSE_PORTAL_URL, PFAE_PORTAL_URL } from '@/lib/nfse-identity';

interface Props {
  companyConfigured: boolean;
  backendReady: boolean;
  hasCompany: boolean;
  onConfigure: () => void;
  onIssue: () => void;
  onSimulation: () => void;
}

export function NfseEasyStart({ companyConfigured, backendReady, hasCompany, onConfigure, onIssue, onSimulation }: Props) {
  const [profile, setProfile] = useState<'autonomous' | 'business' | null>(null);
  const [cnpj, setCnpj] = useState('');
  const [checked, setChecked] = useState(false);
  const result = checked ? checkCnpjFormat(cnpj) : null;
  const external = { target: '_blank', rel: 'noopener noreferrer' };
  const canUseCompany = hasCompany && backendReady;
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-border bg-card p-4 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h3 className="text-lg font-semibold">Seu trabalho, sua nota fiscal.</h3>
          <p className="text-sm text-muted-foreground">Escolha seu perfil para saber como se formalizar e emitir uma nota de serviço.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <button type="button" aria-pressed={profile === 'autonomous'} onClick={() => setProfile('autonomous')} className={`rounded-xl border p-4 text-left space-y-2 transition hover:border-primary ${profile === 'autonomous' ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <UserRound className="h-5 w-5 text-primary" />
            <span className="block font-semibold">Sou autônomo</span>
            <span className="block text-xs text-muted-foreground">Diarista, prestador de serviços ou profissional que trabalha por conta própria.</span>
          </button>
          <button type="button" aria-pressed={profile === 'business'} onClick={() => setProfile('business')} className={`rounded-xl border p-4 text-left space-y-2 transition hover:border-primary ${profile === 'business' ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <Building2 className="h-5 w-5 text-primary" />
            <span className="block font-semibold">Tenho MEI ou empresa</span>
            <span className="block text-xs text-muted-foreground">Já tenho um CNPJ e quero configurar ou emitir NFS-e.</span>
          </button>
        </div>
        {profile === 'autonomous' && (
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h4 className="font-semibold text-sm">CNPJ técnico (PFAE)</h4>
            <p className="text-sm text-muted-foreground">Nem todo autônomo precisa de CNPJ técnico. Confira seu enquadramento com a Receita Federal ou um contador. A inscrição não transforma a pessoa física em empresa.</p>
            <ol className="space-y-2 text-sm list-decimal pl-5">
              <li>Acesse o serviço oficial e entre com sua conta Gov.br.</li>
              <li>Se estiver obrigado à inscrição, preencha e confirme seus dados na Receita Federal.</li>
              <li>Consulte a situação cadastral e verifique onde pode emitir NFS-e para seu perfil e município.</li>
            </ol>
            <div className="flex flex-col sm:flex-row gap-2">
              <Button className="whitespace-normal h-auto min-h-9 py-2 text-center" asChild><a href={PFAE_PORTAL_URL} {...external}>Inscrever ou atualizar CNPJ <ArrowUpRight className="h-4 w-4" /></a></Button>
              <Button className="whitespace-normal h-auto min-h-9 py-2 text-center" asChild variant="outline"><a href={NATIONAL_NFSE_PORTAL_URL} {...external}>Acessar emissor oficial <ArrowUpRight className="h-4 w-4" /></a></Button>
            </div>
            <p className="text-xs text-muted-foreground flex gap-2 items-start"><ShieldCheck className="h-4 w-4 shrink-0 text-primary" /> O cadastro é concluído no Gov.br. O Atentaí não solicita sua senha e ainda não emite diretamente com CPF ou CNPJ técnico. Confirme a habilitação no portal ou na prefeitura.</p>
          </div>
        )}
        {profile === 'business' && (
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h4 className="font-semibold text-sm">Emitir pela sua empresa</h4>
            <p className="text-sm text-muted-foreground">O emissor integrado atende ao fluxo existente de MEI e ME/EPP do Simples Nacional com CNPJ numérico e certificado A1. Outros perfis e CNPJ alfanumérico precisam de homologação específica.</p>
            {canUseCompany ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={onConfigure} variant={companyConfigured ? 'outline' : 'default'}>Configurar dados fiscais</Button>
                {companyConfigured && <Button onClick={onIssue}>Emitir nota fiscal <FileText className="h-4 w-4" /></Button>}
              </div>
            ) : <p className="text-xs text-muted-foreground">A integração exige uma organização com acesso fiscal e configuração disponível.</p>}
            <Button className="whitespace-normal h-auto min-h-9 py-2 text-center" asChild variant="outline"><a href={NATIONAL_NFSE_PORTAL_URL} {...external}>Acessar emissor oficial <ArrowUpRight className="h-4 w-4" /></a></Button>
          </div>
        )}
      </section>
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-semibold">Conferir meu CNPJ</h3>
        <p className="text-sm text-muted-foreground">Valide os dígitos do formato numérico ou alfanumérico. A consulta oficial confirma se o cadastro realmente existe.</p>
        <form className="flex flex-col sm:flex-row sm:items-end gap-2" onSubmit={event => { event.preventDefault(); setChecked(true); }}>
          <label className="text-sm font-medium flex-1 min-w-0">
            CNPJ
            <input className="w-full mt-1" value={cnpj} onChange={e => { setCnpj(e.target.value); setChecked(false); }} placeholder="00.000.000/0000-00" autoComplete="off" required maxLength={30} />
          </label>
          <Button type="submit" variant="outline">Conferir formato</Button>
        </form>
        {result && <div role="status" className={`text-sm flex gap-2 items-start ${result.valid ? 'text-foreground' : 'text-destructive'}`}>
          {result.valid && <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />}
          {result.valid ? (result.alphanumeric ? 'Formato alfanumérico válido. Emissão integrada ainda não homologada para esse formato.' : 'Formato numérico válido. Isso não confirma a situação cadastral nem a titularidade.') : 'CNPJ inválido. Confira os 14 caracteres e os dígitos verificadores.'}
        </div>}
        <Button className="whitespace-normal h-auto min-h-9 py-2 text-center" asChild variant="outline"><a href={CNPJ_STATUS_URL} {...external}>Consultar cadastro na Receita <ArrowUpRight className="h-4 w-4" /></a></Button>
      </section>
      <div className="rounded-xl border border-border bg-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div><h3 className="text-sm font-semibold">Experimente emitir uma nota</h3><p className="text-xs text-muted-foreground">Simule por mensagem, sem gerar documento fiscal real.</p></div>
        <Button variant="outline" onClick={onSimulation}>Testar simulação</Button>
      </div>
    </div>
  );
}
