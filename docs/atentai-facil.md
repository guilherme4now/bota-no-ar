# Atentaí Fácil — formalização e NFS-e

A área `#/nfse/start` é a entrada do módulo fiscal. Mantém a mesma rota, as áreas de emissão/histórico/configuração e os controles de organização existentes.

- **Autônomo/PFAE:** orientação e acesso ao serviço oficial da Receita Federal, à consulta cadastral e ao emissor nacional. A pessoa confirma a inscrição no portal oficial; não são armazenadas credenciais Gov.br nem simulados CNPJs registrados.
- **MEI e ME/EPP no Simples:** reaproveita o emissor integrado existente e sua configuração fiscal/certificado A1.
- **Conferência do CNPJ:** valida sintaxe e DVs numéricos ou alfanuméricos localmente. Não comprova situação cadastral, titularidade, enquadramento ou habilitação fiscal.
- **Integração atual:** o XML DPS permanece no leiaute 1.01. Os schemas e os builders rejeitam identificadores incompatíveis em vez de descartar letras. Não orientar autônomos PFAE a selecionar MEI/Simples apenas para conseguir emitir.

## Próxima etapa de homologação

1. Confirmar a disponibilidade de inscrição automatizada PFAE por API autorizada (o portal oficial não equivale a uma API pública de inscrição).
2. Validar requisitos de autenticação, regime tributário e habilitação municipal para prestadores CPF/PFAE e CNPJ alfanumérico. Solicitar pelo Lovable os ajustes de schema e isolamento de dados quando necessários.
3. Validar o leiaute DPS 1.02 e ambiente restrito antes da mudança do emissor existente. Avaliar a integração com o SDK MIT `nfse-nacional`, mantendo segredos apenas no backend. Não ativar emissão real para os novos perfis sem homologação.
4. Avaliar as calculadoras oficiais de IBS/CBS adequadas a cada regime e integrar a orientação fiscal à Tina sem autorizar emissão ou inscrição automaticamente.

## Referências

- https://www.gov.br/pt-br/servicos/inscrever-ou-atualizar-cnpj-de-pessoa-fisica-com-atividade-economica
- https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf
- https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual
- https://github.com/andrejfg/gerador-nfse-nacional-bun
- https://github.com/ReceitaFederal/calculadora-rtc-regime-regular
- https://github.com/ReceitaFederal/calculadora-rtc-simples-nacional
- https://github.com/ReceitaFederal/calculadora-rtc-gerador-danfse
