const LEGAL_PAGES = {
  privacy: {
    kicker: 'Privacidade',
    title: 'Política de Privacidade',
    intro: 'Levamos a proteção dos seus dados a sério. O Atentai coleta apenas as informações necessárias para o funcionamento das ferramentas que você utiliza.',
    sections: [
      { heading: 'Coleta', body: 'Armazenamos e-mail, dados financeiros inseridos por você e informações de escala criadas na plataforma.' },
      { heading: 'Atentai Protege', body: 'No Protege, guardamos respostas educativas, bens, fotos e comprovantes em uma área privada da sua conta. Gestores da organização não têm acesso a esses dados. Você pode editar as informações ou excluir os dados e arquivos do Protege na área WhatsApp do módulo, sem alterar Bolso ou Escala.' },
      { heading: 'Comunicação do Protege', body: 'As funções demonstrativas do WhatsApp não enviam mensagens reais. Os pilotos separados de SOS, chegada, lembretes e Antigolpe dependem de configuração e autorização. O SOS pode compartilhar localização pontual quando confirmado; o aviso de chegada não compartilha GPS. A análise Antigolpe por sinais não verifica a autenticidade de mensagens. A consulta opcional de exposição de e-mail envia o endereço confirmado ao Have I Been Pwned mediante autorização, sem guardar os resultados no Protege. Documentos e valores patrimoniais não são incluídos nas mensagens. A exclusão de dados ativos não apaga mensagens já recebidas, cópias externas ou backups.' },
      { heading: 'Uso', body: 'Seus dados são usados exclusivamente para fornecer as funcionalidades contratadas.' },
      { heading: 'Compartilhamento', body: 'Não vendemos nem compartilhamos seus dados com terceiros, exceto provedores essenciais para o funcionamento do serviço, como hospedagem, inteligência artificial e envio de mensagens.' },
      { heading: 'Segurança', body: 'Os dados são criptografados em trânsito e protegidos por regras de acesso que isolam cada conta e cada organização.' },
      { heading: 'Seus direitos', body: 'Você pode solicitar acesso, correção ou exclusão dos seus dados a qualquer momento pelo canal de contato.' },
    ],
  },
  terms: {
    kicker: 'Termos',
    title: 'Termos de Uso',
    intro: 'Ao usar o Atentai, você concorda com as condições abaixo.',
    sections: [
      { heading: 'Conta', body: 'Você é responsável pela veracidade das informações cadastradas e pela guarda de sua senha.' },
      { heading: 'Conteúdo', body: 'O conteúdo inserido é de sua responsabilidade. Não nos responsabilizamos por decisões tomadas com base em relatórios ou sugestões da plataforma.' },
      { heading: 'Pagamento', body: 'A cobrança é mensal e recorrente. Você pode cancelar a qualquer momento, mantendo o acesso até o fim do período pago.' },
      { heading: 'Uso aceitável', body: 'É proibido utilizar a plataforma para atividades ilegais ou que violem direitos de terceiros.' },
      { heading: 'Alterações', body: 'Podemos atualizar estes termos, notificando usuários ativos com pelo menos 15 dias de antecedência.' },
    ],
  },
};

function LegalPage({ page }) {
  const content = LEGAL_PAGES[page];

  return (
    <main style={{ minHeight: '100vh', padding: '48px 24px', display: 'flex', justifyContent: 'center' }}>
      <article style={{ width: '100%', maxWidth: 760 }}>
        <a href="/" className="secondary-cta" style={{ display: 'inline-flex', borderRadius: 10, padding: '8px 14px', fontSize: 12, marginBottom: 32 }}>Voltar ao início</a>
        <span className="section-label">{content.kicker}</span>
        <h1 style={{ margin: '8px 0 16px', lineHeight: 1.2 }}>{content.title}</h1>
        <p style={{ lineHeight: 1.5, marginBottom: 32, color: '#b7ccdb' }}>{content.intro}</p>
        <ul className="legal-list">
          {content.sections.map((s) => (
            <li key={s.heading}><strong>{s.heading}:</strong> {s.body}</li>
          ))}
        </ul>
        <div style={{ marginTop: 40, padding: 24, borderRadius: 16, border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)' }}>
          <p style={{ marginBottom: 16, color: '#cfe5f3' }}>Pronto para organizar sua rotina com o Atentai?</p>
          <a href="/" className="primary-cta">Criar minha conta</a>
        </div>
      </article>
    </main>
  );
}

export function PrivacyPage() {
  return <LegalPage page="privacy" />;
}

export function TermsPage() {
  return <LegalPage page="terms" />;
}
