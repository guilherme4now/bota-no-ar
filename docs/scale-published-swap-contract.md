# Troca de escala publicada: contrato de liberação

A lógica de recomendação é somente leitura e não usa tokens de IA. O painel permite consultar o pedido e abrir planejamento/assistente. **Não habilitar a troca direta no painel até que a RPC transacional seja implementada e homologada no Lovable, conforme AGENTS.md.** Não há fallback de gravação não transacional na API.

## RPC necessária (gerenciada pelo Lovable)
`execute_scale_published_swap`: UUID p_company_id, p_unit_id, p_actor_id, p_target_shift_id, p_original_employee_id, p_substitute_employee_id, p_compensation_shift_id (nullable), p_request_id (nullable); timestamptz p_target_starts_at, p_target_ends_at, p_comp_starts_at, p_comp_ends_at (comp nullable). Retornar boolean true exclusivamente depois de commit sem erros; qualquer falha deve abortar a transação. A API trata ausência/recusa da RPC como 409 e não envia mensagens.

- Restringir execução ao service role; validar gestor e escopo, vínculos ativos, unidade e empresa. Não confiar somente nos IDs.
- Bloquear unidade/período, empregados em ordem estável, pedido e turnos em conjunto com a publicação e férias. Conferir titular, horários esperados, status publicado, turno futuro, pedido pendente vinculado e identidade do solicitante. Repetição e concorrência não devem gerar uma nova troca.
- Revalidar aptidão no turno, disponibilidade, ausências, férias, jornada contratual e limites legais vigentes, compensação, descansos entre jornadas e semanas adjacentes, folgas fixas, domingos e convenção coletiva, cobertura da unidade e regras específicas. Bloquear se houver informação ausente. Não assumir que compensação implica zero hora extra.
- Atualizar os turnos, invalidar confirmações antigas, aprovar o pedido vinculado e registrar auditoria em uma única transação; rollback em qualquer falha. Manter histórico/versionamento coerente.
- Garantir que os fluxos alternativos de decisão não aprovem trocas sem esta transação, inclusive RPC genérica/DB RLS. A API HTTP genérica já recusa aprovação de troca.
- A API envia avisos somente após sucesso explícito; notificação pendente não significa troca desfeita. Implementar outbox idempotente com reconciliação e verificação de titularidade e unicidade dos telefones da empresa antes de automatizar reenvio.

## Homologação obrigatória
Testar concorrência de dois gestores, falha na segunda atualização, funcionário de outra unidade, inativo, férias, folga fixa, período noturno, falta de cobertura, alteração simultânea de regra ou turno, vigência de CCT, repetição, ausência da RPC, aprovação de pedido de outra unidade, reenvio ambíguo e entrega WhatsApp real. Testar reenvio da escala e confirmação exata dos novos turnos. Não divulgar como totalmente operacional sem essas evidências.
