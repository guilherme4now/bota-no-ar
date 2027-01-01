# Atentai Protege

The full source brief is preserved in `.lovable/reference/atentai-protege.md`.

## Implemented first version

Authenticated personal dashboard; twelve-step persisted diagnosis; isolated educational score; private asset inventory with private uploads (5 MB JPEG/PNG/WebP/PDF); ten-question anti-scam test; persisted emergency checklists; recommendation progress; downloadable non-sensitive PNG result cards; simulated WhatsApp connection, preferences, command handling, opt-out and history. No organization administrator access to personal assets or diagnosis.

Data uses owner-only RLS and server functions, optimistic profile version checks and private Storage policies. Files never use public URLs or WhatsApp. No financial credentials are requested or stored.

## Official WhatsApp integration boundary

`src/lib/protege/whatsapp.ts` is a **simulation adapter only**: it never performs an HTTP send, asserts phone ownership, or fabricates delivery/read callbacks. Local code entry proves nothing about real ownership. Every message is explicitly `simulated`; commercial preferences default off. The current Evolution integration is untouched and must not be reused for this module.

Activation requires the Lovable WhatsApp Business connector, business number setup, verification/approved authentication template, a durable outbound ledger and inbox, and the signed `POST /api/public/whatsapp/webhook` contract. The webhook must persist callbacks before acknowledgement, reconcile out-of-order statuses and implement durable recovery, inbound commands and SAIR before real sending is enabled. There is deliberately no fake accepting webhook in this release. Real sending, scheduled one-time reminders, admin educational alerts, template CRUD, phone verification and delivery/read history remain pending; no secrets or provider credentials have been added.

The mock reminder is user-triggered and at most once per recommendation, not a scheduled reminder. The score is illustrative, never a risk probability or insurance appraisal. Completing a recommendation is self-reported progress and does not change diagnostic answers or the score.

## SOS de contatos de confiança

O botão de emergência possui cadastro pessoal de contatos, posição GPS pontual sob consentimento, envio manual pelo WhatsApp e um piloto opcional de envio automático isolado. O fluxo geral de WhatsApp permanece simulado. O piloto automático fica bloqueado até a configuração explícita da instância Evolution dedicada, lista de contas autorizadas e registro durável no banco via Lovable. Não reutiliza instâncias da Escala/Bolso/empresa, não faz rastreamento contínuo e não confirma entrega/leitura. Consulte [docs/protege-sos.md](../../../docs/protege-sos.md).
