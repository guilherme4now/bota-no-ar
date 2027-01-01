# Protege — homologação de produção, SOS, lembretes e privacidade

Não publicar como serviço de emergência garantido. O painel SOS manual permanece disponível sem Evolution; serviços públicos são acionados somente pelo usuário. Esta entrega não enviou WhatsApp real, não executou SQL em produção e não verificou Android/iPhone físicos.

## Lovable (configuração obrigatória)

1. Confirmar projeto Supabase do Atentaí (ref no repositório: vihuugtuoazxxyivbmca). Não aplicar a outro projeto.
2. Aplicar via Lovable o SQL de referência `protege-sos-setup.sql`, depois `protege-reminders-privacy-setup.sql`. Não são migrations automáticas. Verificar tabelas, privilégios service_role, RLS e RPCs. Conferir que as tabelas privadas existentes e bucket foram provisionados; bucket `protege-vault` privado, sem versionamento em aberto e com limite/tipos de arquivo de acordo com o produto. Não excluir arquivos pelo SQL.
3. SOS: seguir `protege-sos.md`. Manter desativado até realizar piloto com contato que consentiu. Nenhuma instância usada por empresas pode ser reutilizada.
4. Lembretes: usar instância separada exclusiva `protege-reminders-...` e credencial dedicada. Configurar Secrets apenas no servidor:
   - `PROTEGE_REMINDERS_EVOLUTION_URL` HTTPS, `PROTEGE_REMINDERS_EVOLUTION_API_KEY`, `PROTEGE_REMINDERS_EVOLUTION_INSTANCE`.
   - `PROTEGE_REMINDERS_VERIFIED_PHONES`: mapa CSV de até dez pares `uuid=55DDDNUMERO`. O operador deve verificar presencialmente ou por fluxo autenticado a posse do telefone antes de cadastrar. Não usar telefone da simulação, Escala, Bolso ou SOS. Não compartilhar números entre contas. Remover a associação quando o piloto terminar, número mudar ou a conta solicitar exclusão.
   - `PROTEGE_REMINDERS_ENABLED=true` somente após verificação; consentimento individual explícito na aba WhatsApp.
5. Agendar POST diário às 09:00 de São Paulo (12:00 UTC em 2027-01-01; reavaliar regras de fuso) para `/api/public/fn/protege-reminders` usando mecanismo de cron do Lovable com `Authorization: Bearer <LOVABLE_CRON_SECRET>` em segredo. A rota usa a autenticação de cron já gerenciada pelo Lovable. Validar chamada e monitorar retornos 503; não registrar token ou telefones. Não repetir automaticamente resultado incerto. Se o agendador falhar durante um dia inteiro, os marcos desse dia serão perdidos: esta versão piloto não possui recuperação de marcos passados.
6. Lembretes: seguros (antecedência cadastrada, 7 e 1 dias dentro dessa antecedência), garantias (30, 7 e 1 dias), pagamentos pendentes (7 e 1 dias); também dia do vencimento e dia seguinte. Um aviso genérico por conta/dia, sem valores ou detalhes pessoais. Não repete após uma reserva, mesmo quando o provedor falha. Aceito ≠ entregue. O usuário pode cancelar; mensagens já iniciadas podem chegar após a revogação. O piloto não é verificação automática de telefone nem webhook de entrega.

## Matriz de homologação (executar com dois usuários e telefones próprios de teste)

- Android Chrome e iPhone Safari: cadastro de contato, teclado, layout, scroll, GPS concedido/negado/timeout, sem GPS, link manual, confirmar pin e recepção no dispositivo real, 2 cliques e perda de rede. Verificar que a localização não aparece em logs, banco ou histórico técnico.
- Evolution: instância isolada, credencial inválida, desconexão, 2xx sem id, resposta incerta, repetição do mesmo request; conferir que a tela não declara entrega sem confirmação. Testar somente contatos de teste que consentiram.
- Cron: sem autorização (401), método errado (405), desabilitado (503), número sem consentimento, número alterado, vencimentos e pagamentos já quitados, isolamento de contas, execução simultânea duas vezes (uma única reserva), dia sem alertas, falha de provedor, cancelar consentimento. Confirmar recebimento de mensagem genérica em telefone próprio.
- Privacidade: cadastrar dados A/B em todos os tipos, documentos órfãos e múltiplas páginas. Excluir A, inspecionar ausência de A em profiles/assets/records/events/SOS/reminder tables e Storage, e presença de B; conferir Bolso, Escala e usuário intactos. Testar falha de Storage e RPC; fluxo deve informar falha, e nova tentativa deve concluir. Antes de excluir, fechar janelas/sessões concorrentes. A exclusão não é uma transação conjunta entre Storage e PostgreSQL, nem bloqueia todos os outros dispositivos de gravarem novamente; não prometer anonimização de cópias externas. Revisar snapshots/backups, versionamento de objetos, logs Evolution, allowlist de números e mensagens já entregues com o responsável pelo tratamento.
- Segurança: testar com tokens A/B e anon o acesso direto a todas as tabelas/objetos, RPCs service-only, URLs assinadas, limites de tamanho/tipo e expiração. Verificar advisors do Supabase e que nenhum segredo está no bundle. Não homologar operação multiusuário antes de passar esses testes.

Somente depois marcar entrega real e segurança de produção verificadas. Não confundir testes automatizados locais com homologação física ou auditoria do banco real.

## Extensão Família e Antigolpe
Consulte [protege-family-antiscam.md](./protege-family-antiscam.md). Reaplique a versão mais recente da referência SQL de privacidade para incluir as novas tabelas no purge. O admin da plataforma mostra somente contagens e flags; homologação física e produção continuam obrigatórias.
