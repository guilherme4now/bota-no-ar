# Atentaí — roteiro operacional e de lançamento

Aumentar a VPS do Evolution e aumentar a capacidade do Supabase são decisões independentes. Não contratar capacidade extra somente pelo número de contas cadastradas.

| Camada | Indicadores para acompanhar | Ação quando há gargalo sustentado |
|---|---|---|
| Evolution / VPS Hostinger | CPU, RAM, disco, tráfego, instâncias conectadas, atraso da fila, reconexões, erros 429/5xx | Medir por instância, limitar concorrência, revisar retenção, backups e filas; dimensionar a VPS ou separar a carga quando necessário. |
| Supabase | usuários ativos mensais, egress, storage, CPU/RAM/IO do Postgres, conexões e queries lentas, erros e latência | Revisar índices/queries/isolamento, pool de conexões, cache e limites antes de subir compute, storage ou plano. |
| Aplicação / Lovable | tempo de resposta e erros de rotas, funções concorrentes, falhas de autenticação, tempo para gerar escala | Medir p50/p95/p99, testar carga com dados artificiais e isolar tarefas pesadas. |
| IA e WhatsApp | custo de tokens por operação, mensagens aceitas versus entregues, fila e falhas | Limites por usuário/empresa, deduplicação, retentativas apenas seguras e monitoramento. |
| Comercial | pedidos reservados, pendentes, pagos, reembolsos, falhas de conciliação, custos e receita efetivamente recebida | Conferir ledger antes de liberar acesso; validar sandbox antes de produção. |

## Critérios de homologação
- Verificar caminhos de cadastro, login, escolha do módulo, preço vigente, promoções, mudança de planos e histórico. Primeiro publish do catálogo pode ser feito sem alterar preços.
- Usar pelo menos dois usuários e organizações independentes e um administrador global. Confirmar que dados e preços publicados são mostrados ao público, enquanto cupons e versões internas são protegidos.
- Validar celular Android/iOS e desktop: navegação, teclado, contraste, zoom, scroll, seleção mensal/anual, retorno por erro e confirmação de publicação.
- Dados sintéticos: medir 10, 50 e 100 sessões simultâneas em homologação; expandir por etapas de acordo com resultados. Simular mensagens sem enviá-las a contatos reais. Não assumir que número de cadastros equivale a acessos simultâneos.
- Habilitar pagamento somente após completar o contrato de dados e homologação documentada em mercado pago; não alterar credenciais ou infraestrutura automaticamente.

Referências oficiais: https://www.hostinger.com/support/how-to-check-vps-resources-usage-at-hostinger/ e https://supabase.com/docs/guides/platform/billing-on-supabase.
