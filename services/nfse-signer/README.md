# NFS-e Nacional Multi-Tenant Signer (`services/nfse-signer`)

Microserviço Node.js **stateless** adaptado de [`gabrielbuzziv/emissor-nfse-nacional`](https://github.com/gabrielbuzziv/emissor-nfse-nacional) (licença MIT).

Ele existe porque a API do Sistema Nacional NFS-e exige **mTLS com renegociação TLS** usando o certificado A1 (`.pfx`) de cada empresa — algo que runtimes serverless puros não suportam.

## Segurança
- Não armazena nenhum certificado, senha ou nota em disco.
- Exige `Authorization: Bearer <NFSE_SIGNER_TOKEN>` em todas as rotas (exceto `GET /health`).
- Por padrão (`NFSE_SIGNER_SCOPE=restricted`), permite chamadas HTTPS **somente** aos domínios oficiais de produção restrita do SEFIN e ADN. Bloqueia produção antes de ler o certificado. O modo `mixed` é reservado a instalações de produção previamente homologadas; não configure esse modo na VPS de homologação.
- `GET /health` verifica disponibilidade; `POST /ready` com Bearer verifica autorização, escopo e capacidade atual do leiaute (1.01), sem certificado nem envio ao governo. Não comprova a homologação fiscal de 2027.

## Deploy rápido (Railway / Fly.io / Render / Docker)

1. Gere um token forte:
   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
2. Suba o container usando `services/nfse-signer/Dockerfile` definindo a variável de ambiente:
   - `NFSE_SIGNER_TOKEN=<token_gerado>`
   - `PORT=8080`
   - `NFSE_SIGNER_SCOPE=restricted`
3. No **Lovable → Secrets**, configure:
   - `NFSE_SIGNER_URL=https://<url-do-seu-container>`
   - `NFSE_SIGNER_TOKEN=<mesmo_token>`
   - `NFSE_CERT_ENCRYPTION_KEY=<32 bytes em hex, ex: node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))">`

4. Para conectar exclusivamente a homologação, configure também no backend `NFSE_SIGNER_REQUIRE_RESTRICTED=true`.
5. Abra Configuração → Conexão fiscal → Verificar conexão. O resultado esperado é “Conexão autorizada · exclusiva de homologação”. Não envie certificado ou nota real para validar a conectividade.

### Hostinger: atualização do container existente

Use o código atualizado de `services/nfse-signer` para reconstruir somente `nfse-signer-homolog`, mantendo seu token existente, volume/configuração do proxy, projeto separado, porta local 51500 e HTTPS já configurado. Confirme antes e depois que os containers do Evolution continuam ativos. Não execute comandos globais de Docker, não altere redes ou portas do Evolution e não gere uma nova chave AES se já existirem certificados criptografados. O token e a chave devem permanecer nos gerenciadores de segredos.

A instância anterior do assinador não possui `/ready`; o Atentaí mostra atualização necessária até a instalação desta versão. Para uma instância **já autorizada em produção** que precise manter funções legadas de consulta/cancelamento, revise o escopo antes de atualizar: a nova configuração padrão é restrita.

## Pré-validação do leiaute 1.02 — IBS/CBS (2027)

Após reconstruir o container de homologação, o Atentaí Fácil oferece **Validar prévia 1.02**. O gestor informa os dados da operação e os códigos IBS/CBS confirmados pelo responsável fiscal; o servidor usa o A1 criptografado da própria empresa. O assinador confere CNPJ e vigência, assina temporariamente em memória, valida o XML pelo XSD oficial e verifica digest e assinatura RSA. A prévia não reserva DPS, não cria registro de nota, não consulta nem transmite à SEFIN, não devolve XML assinado e não equivale a homologação oficial.

Escopo inicial: DPS regular de prestação doméstica, prestador numérico, tomador igual ao destinatário, Simples/MEI conforme cadastro, sem substituição, operações especiais ou cálculo automático de alíquotas. Os códigos informados são validados estruturalmente; o indicador de operação é filtrado pela coluna indNFSe do Anexo VII. A adequação do CST, classificação, regras tributárias, regime, local e operação exige conferência fiscal. Não é decidida pela IA nem pelo XSD.

**A emissão integrada de 2027 permanece bloqueada.** Antes de liberar, validar os endpoints 1.02 do SEFIN/ADN, tabelas vigentes e regras condicionais do Anexo I, cancelamento/eventos do Anexo II, aceite oficial com A1, reconciliação e fluxo WhatsApp real. Nenhuma alteração de preços, pagamentos, Evolution ou dados de empresas nesta atualização.

Fontes oficiais: [Produção restrita NFS-e](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/producao-restrita), pacote **Esquemas XSD Produção Restrita 20261208**, **Anexo I 1.02 (20261210)** e **Anexo II 1.02 (20261208)**, e [Anexo VII IndOp IBS/CBS v1.03.00 NT009](https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc/anexovii-indop_ibscbs_v1-03-00-nt009.xlsx/@@download/file).

Em `schemas/1.02`, os quatro XSD necessários à DPS são cópias byte a byte, sem alterações, do ZIP oficial acima (SHA-256 do ZIP: `1674752917cda3f7d7ba318c4550e2dd9a1c5af93009680f24f42616db4529e3`). Fonte: Portal Nacional NFS-e, Governo Federal, documentação técnica, licença do portal CC BY-ND 3.0 Brasil; preservadas as atribuições internas dos esquemas. Anexos Excel não são redistribuídos.

Teste local:
```bash
python3 -m pip install lxml cryptography
bunx vitest run src/test/nfse-102-preview.test.ts src/test/nfse-transport.test.ts
```
As chaves e certificados sintéticos de teste são gerados temporariamente e removidos. Nunca use certificado real no CI ou repositório.
