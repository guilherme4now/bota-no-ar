# Escala — assistência proativa pelo WhatsApp

O bônus de orientação tributária está incluso na assinatura da Escala, usando o saldo de IA já contratado. As consultas oficiais são feitas no servidor, com data, fontes e aviso de indisponibilidade. O WhatsApp restringe o tema tributário aos gestores. Não é consultoria fiscal individual.

## Fluxo disponível no código

- Gestor publica a semana e solicita envio de turnos/lembranças de confirmação.
- Colaborador identificado confirma com o código da versão ou consulta seu dia pelo WhatsApp (sem inferência de IA). Turnos noturnos são considerados pelo intervalo real. Folga só é reconhecida com evidência da semana publicada.
- Relato explícito de impossibilidade de trabalhar segue para a fila de pedidos do gestor, quando há um único turno publicado para a data.
- Gestor revisa alternativas e confirma no painel. A execução exige o RPC transacional documentado em scale-published-swap-contract.md. Nenhum substituto é escalado automaticamente.

## Antes de habilitar lembretes automáticos de folga

Não existe neste repositório uma rotina diária da Escala com consentimento durável e fila de entregas idempotente. Não simular esse recurso nem usar um cron de disparo em massa.

A implantação gerenciada deve adicionar preferências opt-in por funcionário/unidade (inclusive pausa), janela de envio no fuso da unidade e fila durável com chave única empresa/unidade/funcionário/data/tipo/versão. Conferir o turno real, snapshot publicado, férias e telefone inequivocamente vinculado imediatamente antes do envio; ignorar registros não confirmados, dias com turnos noturnos sobrepostos e folgas sem prova. Uma folga regular não é falta nem pedido de cobertura. Não repetir envio ambíguo sem reconciliação do provedor. Usar apenas mensagens autorizadas pelo canal e preservar dados de colegas. Alertas de falta devem usar revisão e aprovação do gestor, jamais convocação automática. Validar em número de teste, consentimento, múltiplas unidades, turnos noturnos, indisponibilidade e falha de entrega antes de produção.
