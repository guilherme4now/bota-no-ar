# Atentaí — catálogo comercial global (configuração pelo Lovable)

O catálogo tem revisões imutáveis, valores em centavos de real, módulos fixos para planos originais, combos personalizados, campanhas programadas e cupons. A versão publicada mais recente é a única fonte de ofertas para site e menu de assinatura. O usuário confirma antes da publicação. Alterar a oferta NÃO altera contratos existentes e não chama Stripe ou AbacatePay.

## Banco a ser criado pelo Lovable

Não executar migrações manualmente nem editar arquivos gerados. Solicitar ao editor Lovable a criação da seguinte tabela no banco de produção vinculado ao projeto e a verificação dos privilégios:

- `public.commercial_catalog_versions`: `revision bigint PRIMARY KEY CHECK (revision > 0)`; `catalog jsonb NOT NULL CHECK (jsonb_typeof(catalog) = 'object')`; `actor_user_id uuid NOT NULL` (referência ao usuário de autenticação, preservar auditoria); `created_at timestamptz NOT NULL DEFAULT now()`.
- RLS habilitada. Revogar todos os privilégios de anon/authenticated e PUBLIC. Nenhuma política de leitura ou gravação direta pelo cliente. Somente a função de servidor usando service role lê e insere após verificar `is_platform_admin()` na sessão autenticada. Conceder SELECT e INSERT ao service_role, não UPDATE/DELETE; já há proteção por chave primária contra publicações concorrentes. Se existir privilégios automáticos, revisar e remover para esses papéis. Trigger para impedir update/delete acidental se apropriado.
- Não inserir preço novo. O catálogo inicial em código preserva os cinco valores anteriores. Atentaí Fiscal (chave interna legada `facil`) começa inativo, sem preço. O primeiro publish pelo admin gera revisão 1. As campanhas não são dados públicos; somente o resultado da oferta sem código é retornado ao público. Promoções de período e cupons têm início/fim em UTC; interface usa o fuso America/Sao_Paulo.
- Testar com usuário comum, admin de organização, Admin Global e dois logins simultâneos. Confirmar gravação, leitura após reload e conflito por revisão, preços no site e na tela de assinatura. Nenhuma conta existente deve ser migrada.
- Não habilitar nenhuma cobrança na configuração desta tabela.

## Bloqueio de cobrança intencional

Os webhooks existentes tentam gravar `current_period_start/end` e não enviam `plan_id`; o esquema registrado usa `billing_period_start/end`, `plan_id NOT NULL`, e não garante unicidade por usuário. A idempotência existente reivindica o evento antes de confirmar a ativação. O fluxo de homologação não deve cobrar sem o contrato transacional de compra. Stripe e PIX de **assinatura** validam a seleção contra o catálogo do servidor, mas retornam uma mensagem de homologação; recargas de tokens não foram alteradas.

Antes de habilitar pagamento, criar e homologar pelo Lovable um contrato separado com pedido imutável (usuário autenticado, revisão, módulos, período, valor, moeda, desconto/cupom, identificador do provedor), reserva atômica de limite de cupom incluindo concorrência e expiração, vínculo único de evento/pedido e transação de ativação/renovação após confirmação de valor, moeda e estado pago. Registrar assinaturas com preço e período contratados sem reprecificar contratos anteriores. Não aceitar gravações pelo cliente nas tabelas de pagamento ou entitlements. Configurar cancelamentos, estornos, cobrança recorrente Stripe e período pré-pago PIX; verificar direitos dos módulos pessoais Protege e Fácil e organização correta da Escala. Nunca depender de metadata fornecida pelo navegador, retorno de checkout ou horário do dispositivo. Usar dados fictícios e sandbox antes de live. A configuração editorial de limite de uso do cupom não constitui reserva nem consumo até este contrato existir.

A página pública exibe campanhas automáticas aplicáveis sem revelar cupom. A prévia com cupom é autenticada. Desconto não cumulativo, válido para novos contratos; a prévia não representa cobrança. Não ativar campanhas ou alterar preço real sem ação explícita do admin.

## Atualização — Mercado Pago direto

O próximo gateway autorizado é Mercado Pago, Checkout Pro (Orders API). Os novos checkouts legados de tokens também ficam bloqueados; notificações e contratos antigos permanecem. Consulte [mercadopago-lovable.md](mercadopago-lovable.md) para o novo contrato transacional, webhook e homologação. A simples criação do catálogo não habilita cobrança.
