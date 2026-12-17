# Trocas publicadas — pré-requisito de publicação (issue #2)

A API usa a RPC `execute_scale_published_swap` e não grava turno, confirmação ou solicitação fora da transação. **Não publicar este PR em produção até implementar a RPC pelo editor Lovable**, conforme AGENTS.md. Quando a função não existe ou recusa, a API retorna 409 sem enviar aviso.

Contrato: argumentos UUID p_company_id, p_unit_id, p_actor_id, p_target_shift_id, p_original_employee_id, p_substitute_employee_id, p_compensation_shift_id (nullable), p_request_id (nullable); timestamps p_target_starts_at, p_target_ends_at, p_comp_starts_at, p_comp_ends_at (comp nullable). Retorno boolean true exclusivamente após sucesso; a função deve falhar/rollback caso qualquer validação falhe.

- Permissão de execução somente role de serviço; conferir gestor, empresa, unidade, funcionários ativos e acesso. Nunca confiar só nos IDs recebidos.
- Serializar alterações concorrentes de ambos funcionários (ordem estável); bloquear períodos/turnos pertinentes, comparar titular e timestamps esperados, status publicado, turno futuro e distinto, solicitação pendente da mesma unidade e coerente com turno/titular. Repetição não cria nova troca.
- Revalidar vínculo e aptidão no turno, ausências, disponibilidade, sobreposição, jornada diária/semanal contratual e legal pela data, descansos entre jornadas, folgas semanais (inclusive semanas adjacentes), domingos e CCT, cobertura mínima de todos turnos afetados. Recusar se faltar informação necessária. Não presumir zero hora extra só porque há compensação.
- Atualizar ambos turnos, remover confirmações antigas, aprovar solicitação e gravar trilha de auditoria em uma única transação. Erro reverte tudo. API envia avisos só após commit; relatório diferencia envio bem-sucedido e pendências.
- Testar no ambiente de homologação: duas aprovações simultâneas, falta de cobertura, falta de vínculo, compensação de outra unidade, solicitação inválida, rollback após falha na segunda alteração, tentativa sem gestor e reenvio. Validar entrega real WhatsApp e confirmar novamente os turnos exatos; confirmação atual ainda precisa de escopo persistente da mensagem.
