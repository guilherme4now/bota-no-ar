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

## Proteções operacionais da auditoria fiscal (30/12/2026)

- No Render, o serviço existente `atentai-nfse-signer` deve iniciar com `node services/nfse-signer/server.mjs` (raiz do repositório) e usar `/health` como verificação HTTP. O assinador precisa de Node, OpenSSL e `NFSE_SIGNER_TOKEN`. Não crie outro serviço nem altere segredos. O backend Lovable precisa de URL HTTPS, token correspondente e chave AES.
- A primeira tentativa registra a DPS e uma identidade determinística antes de enviar. O banco **deve** ter unicidade de `(company_id, idempotency_key)` e reserva atômica da numeração; verificar no Lovable RLS, grants e RPC `next_nfse_dps_number`. Sem isso não homologar concorrência em produção. Não editar migrações por fora do Lovable.
- Não reenviar operações de resultado incerto. A consulta autenticada recupera a DPS ou o evento no ambiente fiscal original. Um 404 ou timeout não prova rejeição; enquanto a situação não for confirmada, o sistema conserva a pendência. Casos sem confirmação devem ser tratados no emissor oficial e reconciliados por fluxo administrativo homologado.
- Uma operação idêntica é reaproveitada; um segundo documento deliberadamente idêntico necessita de um fluxo separado de autorização que ainda não foi homologado. Não altere dados fiscais para contornar a proteção.
- A API de geração do DANFSe foi suspensa; oferecemos XML autorizado e acesso ao portal oficial até integrar e homologar o gerador local contemplado na NT 008, v1.03. Não retornar PDF simulado como fiscal.
- A emissão integrada de 2027 está bloqueada na interface e no servidor, inclusive com competência retroativa, até validar o DPS 1.02, IBS/CBS, códigos e regimes com os XSD oficiais e testes na produção restrita. O portal oficial permanece disponível.
- O WhatsApp prepara prévias somente; confirmação, agendamento persistente e entrega de documentos dependem de autorização, fila durável, isolamento por empresa e homologação. Não afirmar que uma prévia é uma nota agendada ou emitida.
- Checklist antes de liberar: validar esquema/constraints/grants no banco; testar acesso de duas empresas; validar ida/volta em produção restrita com A1 autorizado; conferir XML, eventos, PDF oficial, duplicidade e recuperação após falha de rede. Não emitir notas reais como teste.

## Homologação Hostinger e reforma tributária (01/01/2027)

- O serviço `nfse-signer-homolog` informado pelo operador está acessível em `https://nfse-homolog.g8prospect.com`; essa informação e o snapshot são relatados pelo operador, não comprovam a versão implantada, a autorização do token ou o acesso ao governo.
- O assinador atualizado bloqueia destinos de produção por padrão. A aplicação testa `POST /ready` autenticado; não considera uma resposta pública de `/health` suficiente. Antes de reservar DPS ou marcar cancelamento pendente, verifica autorização e escopo. O operador deve reconstruir somente o container fiscal e configurar os Secrets do backend, conforme [README do assinador](../services/nfse-signer/README.md).
- A documentação nacional informa a convivência dos endpoints 1.01 e 1.02. Isso não significa que o conteúdo 1.01 atende às exigências de 2027. O bloqueio existente do Atentaí continua ativo até homologação de conteúdo e transporte.
- Para implementar o novo leiaute, obter o pacote oficial de esquemas XSD (publicado em 08/12/2026), Anexo I de DPS/NFS-e (10/12/2026), Anexo II (08/12/2026) e a tabela de operações IBS/CBS vigente. Validar a versão e integridade dos arquivos; não deduzir códigos, alíquotas, obrigatoriedade por regime ou ordem de elementos a partir de exemplos.
- A partir desses arquivos, implementar e testar os grupos IBS/CBS, classificações tributárias, códigos de operação, ambientes/endpoints e regras por regime; validar XML assinado contra XSD e obter respostas confirmadas em produção restrita com certificado autorizado, incluindo consultas e eventos. Só então autorizar liberação real e revisá-la com o responsável fiscal.
- Fonte oficial: https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual. Nesta revisão foi possível conferir a Nota Técnica 009, mas não baixar/validar o pacote XSD e as planilhas; nenhuma implementação de 1.02 ou cálculo IBS/CBS é declarada homologada.

### Validação da conexão e do A1 (sem transmissão fiscal)

1. No backend Lovable, configurar os Secrets descritos no README do assinador. Manter o token existente na VPS e a chave AES original caso haja certificados salvos; nunca colocar valores em código, logs ou conversar com eles em texto aberto.
2. Atentaí Fiscal → Configuração → Verificar conexão; esperar conexão autorizada em homologação. Salvar dados fiscais da empresa de teste e selecionar Produção Restrita. Enviar A1 autorizado somente pelo formulário seguro do próprio Atentaí.
3. Usar **Verificar certificado salvo**: o backend autentica o gestor, abre o pacote criptografado da empresa e valida novamente a identidade e a vigência pelo assinador. Não reserva número, não altera configuração e não envia DPS ao governo.
4. Na instância WhatsApp da empresa, a partir do número vinculado a um gestor, enviar exatamente **teste fiscal**. O diagnóstico usa o mesmo teste autenticado de conexão e informa o estado dos dados e metadados do A1, sem enviar certificado ou emitir nota. Não é um teste de entrega de NFS-e; receber a resposta real confirma apenas o caminho de diagnóstico.
5. Enquanto faltarem XSD e tabelas oficiais validadas, a emissão integrada de 2027 permanece bloqueada, inclusive retroativa. Não usar a indicação de conexão nem o diagnóstico WhatsApp como prova de habilitação fiscal ou homologação de IBS/CBS.
