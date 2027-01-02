# Prévia de upgrade empresarial — Escala + Fiscal

A etapa implementada é somente **consulta**, não checkout. O plano Escala sempre inclui Reforma Tributária; Fiscal é o módulo adicional. Não foram alterados preços, habilitação de Mercado Pago, contratos, emissão fiscal ou tabelas. Não instalar migrações à mão: pedir ao Lovable o contrato abaixo.

## Regra da prévia

- Somente responsável (owner/admin) da empresa e comprador autenticado de um único contrato empresarial confirmado, sem reembolso/chargeback, com vigência válida.
- A operação adiciona Fiscal à Escala (ou Escala ao Fiscal) sem remover direitos, sem mudar a empresa, sem trocar mensal por anual e sem estender a vigência.
- O preço de destino vem da revisão publicada do catálogo, incluindo promoção automática vigente. Não aplicar cupons digitados à prévia.
- Valor de origem é o efetivamente pago no período confirmado (não o preço atual do catálogo nem o cadastro legado).
- Projeção: `max(0, preço atual do combo − valor pago no período) × tempo restante / duração do período`. Arredondamento para centavos, meia unidade para cima. O resultado não é um crédito líquido nem uma ordem. Exemplo hipotético: R$ 59 pagos, combo de R$ 89 e metade da vigência restante → R$ 15 estimados.
- Se faltar qualquer informação, nenhum valor é estimado para o contrato. A tela explica que a troca permanece em homologação.

## Contrato a homologar no Lovable

Instalar somente após o ledger de Mercado Pago e o catálogo versionado estarem prontos. Implementar RPC service_role exclusiva `mp_read_business_upgrade_basis(p_user_id uuid, p_company_id uuid)`. Revogar EXECUTE de PUBLIC, anon e authenticated, usar search_path fixo e escopo mínimo. A aplicação autentica e valida papel owner/admin; a RPC deve repetir a validação de vínculo do comprador com a empresa e a responsabilidade comercial no banco.

Em uma leitura consistente, localizar exatamente um entitlement empresarial ativo originado de order live integralmente paga, conciliada, sem reembolso, chargeback, estorno pendente, disputa ou suspensão. Confirmar que a order e o entitlement pertencem à mesma empresa e ao próprio comprador solicitado; **não** buscar contrato de outra pessoa e não usar o primeiro vínculo disponível. Não usar datas de criação de pedidos ou preço de tabela no lugar das datas efetivas do entitlement e do valor pago. Verificar que não existe outra contratação ativa sobreposta nos módulos empresariais, migração em andamento ou pedido de upgrade/renovação conflitante. Caso contrário, retornar null ou erro seguro. Nunca devolver informação de outros clientes.

Resultado exato (JSONB, nomes camelCase):

```json
{
  "version": 1,
  "state": "paid_active_unreversed",
  "orderId": " UUID da order conciliada ",
  "companyId": " UUID da empresa ",
  "purchaserId": " UUID do próprio comprador ",
  "interval": "month",
  "modules": ["scale"],
  "paidCents": 5900,
  "periodStart": "2027-01-01T00:00:00-03:00",
  "periodEnd": "2027-02-01T00:00:00-03:00"
}
```

Os UUIDs acima são espaços reservados, nunca dados reais. Período e valor devem vir da conciliação e do contrato válido, não de configuração de teste. Esta consulta não cria order, não reserva cupom e não escreve no ledger.

## Etapa necessária para cobrar proporcionalmente (não implementada neste commit)

1. Definir e aprovar política comercial e de reversão (arredondamento, troca com diferença zero, preço promocional, pedidos em andamento, expiração e estorno).
2. Criar uma reserva transacional separada para upgrade, validando entitlement original, revisão de catálogo e valor proporcional no relógio do banco, empresa, comprador, concorrência, duração, versão de acesso e chave idempotente. Recalcular quando a cotação expirar. Não usar o valor estimado pela UI como preço aceito.
3. Conciliar order do upgrade atômica e exatamente uma vez: preservar o contrato original e o fim da vigência, adicionar apenas os módulos adquiridos depois de pagamento efetivamente confirmado, persistir movimentos financeiros e origem de cada direito. Bloquear compras sobrepostas e êxito parcial. Nenhuma liberação em ambiente de teste.
4. Homologar concorrência entre gestores, reenvio de webhook, divergência de preço, troca simultânea, pagamento pendente, cancelamento e estornos totais/parciais. Só depois liberar operação real mediante autorização explícita.

A prévia de hoje não tem botão de pagar ou aplicar. O checkout normal permanece sujeito às regras anteriores e à homologação de pagamentos. As rotas atuais de emissão fiscal não foram modificadas.
