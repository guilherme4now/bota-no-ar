# SOS pessoal do Protege: ativação segura no Lovable

O botão, contatos de confiança, GPS pontual e envio **manual** pelo WhatsApp estão disponíveis com o armazenamento já existente do Protege. Não há coleta de GPS contínua e não há envio sem confirmação. O envio automático é bloqueado por padrão, sem histórico durável, credencial dedicada e autorização do usuário. A instância da empresa, Escala ou Bolso jamais é usada como fallback.

## Ativação do piloto automático

1. No Lovable, solicite a criação da tabela e RPC do arquivo de referência [protege-sos-setup.sql](./protege-sos-setup.sql) no projeto do Atentaí. Não executar no banco de outra empresa. Verificar RLS, privilégios (somente service_role) e o índice de histórico. O arquivo não é migração executável neste repositório.
2. Na Evolution, conectar uma instância exclusiva de SOS, cujo nome inicia com `protege-` (ou `protege_`). Não reutilizar instância cadastrada em whatsapp_instances. Preferir credenciais restritas à instância e, para produção, validar disponibilidade, consentimento e termos do canal.
3. Configurar no painel de Secrets do Lovable (somente servidor):
   - `PROTEGE_EVOLUTION_URL`: URL HTTPS do servidor Evolution.
   - `PROTEGE_EVOLUTION_API_KEY`: credencial dedicada, jamais exposta no cliente.
   - `PROTEGE_EVOLUTION_INSTANCE`: nome exato da instância exclusiva.
   - `PROTEGE_SOS_ALLOWED_USERS`: UUIDs de contas pessoais autorizadas para o piloto, separados por vírgula. Não usar e-mails.
   - `PROTEGE_SOS_ENABLED`: `true` apenas após as verificações anteriores.
4. Testar com um contato próprio que consentiu. Verificar pin, identificação do remetente e texto sem GPS. Pressionar duas vezes e repetir o mesmo request_id; o provedor deve receber uma única solicitação por destinatário. Conferir registro e ausência de coordenadas no ledger. Testar também GPS negado, timeout, conta não autorizada, credencial inválida e tabela indisponível.
5. Confirmar recebimento do WhatsApp fisicamente no dispositivo de testes. `accepted` indica aceitação pela Evolution com identificador de mensagem, não entrega ou leitura. Não há webhook de confirmação de entrega nesta etapa. Nunca reenviar automaticamente um resultado incerto.
6. Definir e homologar a retenção/exclusão do histórico SOS em produção antes de expandir o piloto. Contatos ficam no perfil pessoal do Protege; o histórico técnico é separado e será removido pelo fluxo completo após aplicar também protege-reminders-privacy-setup.sql. Não armazenar coordenadas exatas nem mensagens no ledger.

O aplicativo nunca chama autoridades. Se o envio automático estiver indisponível, existe o botão de ligação e o envio manual, que abre o WhatsApp para o usuário apertar Enviar.
