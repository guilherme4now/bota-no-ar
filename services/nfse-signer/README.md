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
