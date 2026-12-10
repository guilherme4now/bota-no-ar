# NFS-e Nacional Multi-Tenant Signer (`services/nfse-signer`)

Microserviço Node.js **stateless** adaptado de [`gabrielbuzziv/emissor-nfse-nacional`](https://github.com/gabrielbuzziv/emissor-nfse-nacional) (licença MIT).

Ele existe porque a API do Sistema Nacional NFS-e exige **mTLS com renegociação TLS** usando o certificado A1 (`.pfx`) de cada empresa — algo que runtimes serverless puros não suportam.

## Segurança
- Não armazena nenhum certificado, senha ou nota em disco.
- Exige `Authorization: Bearer <NFSE_SIGNER_TOKEN>` em todas as rotas (exceto `GET /health`).
- Permite chamadas HTTPS apenas para os domínios oficiais do governo (`sefin.nfse.gov.br`, `sefin.producaorestrita.nfse.gov.br`, `adn.nfse.gov.br`, `adn.producaorestrita.nfse.gov.br`).

## Deploy rápido (Railway / Fly.io / Render / Docker)

1. Gere um token forte:
   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```
2. Suba o container usando `services/nfse-signer/Dockerfile` definindo a variável de ambiente:
   - `NFSE_SIGNER_TOKEN=<token_gerado>`
   - `PORT=8080`
3. No **Lovable → Secrets**, configure:
   - `NFSE_SIGNER_URL=https://<url-do-seu-container>`
   - `NFSE_SIGNER_TOKEN=<mesmo_token>`
   - `NFSE_CERT_ENCRYPTION_KEY=<32 bytes em hex, ex: node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))">`
