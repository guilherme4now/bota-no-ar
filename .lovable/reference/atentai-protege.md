Quero criar dentro do Atentai um novo módulo completo chamado “Atentai Protege”, conectado ao WhatsApp por uma integração oficial.

Antes de alterar qualquer coisa, analise todo o projeto existente. Preserve a identidade visual, as cores, a tipografia, a navegação, os componentes, as rotas, a autenticação e o padrão de código atuais. Não recrie o sistema do zero e não quebre funcionalidades existentes.

Se o projeto ainda não possuir backend, crie uma arquitetura preparada para backend e banco de dados. Caso as credenciais da integração ainda não estejam configuradas, implemente um modo demonstrativo funcional e deixe a integração real isolada em serviços próprios.

# 1. Objetivo do produto

O Atentai Protege deve ajudar o usuário a descobrir quanto está exposto a golpes, roubos, danos patrimoniais e falta de proteção.

A proposta principal é:

“Descubra em dois minutos quanto da sua vida está exposto a prejuízos.”

O módulo deve combinar:

- prevenção de golpes;
- organização patrimonial;
- proteção de bens;
- orientação sobre seguros;
- checklist de emergência;
- alertas educativos pelo WhatsApp.

O produto não deve prometer indenização, recuperação garantida de dinheiro, aprovação de seguro ou proteção absoluta. Use linguagem educativa, confiável e responsável. Informe que as recomendações não substituem uma seguradora, corretora, advogado ou instituição financeira.

# 2. Público-alvo

Pessoas físicas no Brasil que:

- usam Pix e pagamentos digitais;
- possuem celular, carro, moto, imóvel ou equipamentos;
- não sabem exatamente quanto possuem em bens;
- não guardam notas fiscais e documentos organizados;
- não sabem se estão adequadamente protegidas;
- já sofreram golpes, roubos ou prejuízos;
- possuem filhos, idosos ou dependentes financeiros;
- querem receber lembretes de segurança pelo WhatsApp.

# 3. Estrutura do módulo

Criar as seguintes áreas:

1. Dashboard “Minha Proteção”
2. Diagnóstico de Proteção
3. Raio-X Patrimonial
4. Cofre de Bens e Documentos
5. Central Antigolpe
6. Modo Emergência
7. Recomendações de Proteção
8. Conectar WhatsApp
9. Preferências de Comunicação
10. Cartões Compartilháveis

# 4. Dashboard “Minha Proteção”

Criar uma tela inicial moderna, clara e responsiva com:

- saudação personalizada;
- score de proteção de 0 a 100;
- classificação: Crítico, Baixo, Moderado, Bom ou Excelente;
- valor estimado do patrimônio cadastrado;
- valor aproximado ainda exposto;
- quantidade de riscos pendentes;
- progresso geral de proteção;
- botão principal “Fazer meu diagnóstico”;
- botão secundário “Adicionar um bem”;
- botão “Conectar WhatsApp” quando o número ainda não estiver conectado;
- bloco “Seu maior risco hoje”;
- lista das três ações mais importantes;
- status da conexão com WhatsApp;
- resumo dos últimos alertas recebidos.

Exemplo de mensagem:

“Seu nível de proteção está em 42/100. Você possui três pontos vulneráveis que podem ser resolvidos em poucos minutos.”

O dashboard deve parecer um centro de controle pessoal, não uma página de venda de seguros.

# 5. Diagnóstico de Proteção

Criar um fluxo em etapas com:

- barra de progresso;
- uma pergunta por vez;
- salvamento automático;
- possibilidade de voltar;
- possibilidade de editar respostas;
- validação dos campos;
- experiência excelente no celular.

Perguntas:

1. Você mora em imóvel próprio, alugado ou com familiares?
2. Você possui carro ou moto?
3. Qual é o valor aproximado dos seus principais bens?
4. Você possui celular, notebook ou equipamentos de alto valor?
5. Você usa Pix com frequência?
6. Já sofreu algum golpe, roubo ou prejuízo?
7. Você possui seguro residencial, auto, celular, vida ou outro?
8. Há idosos, crianças ou dependentes financeiros na sua família?
9. Você mantém notas fiscais, documentos e comprovantes dos seus bens?
10. Se seu celular fosse roubado hoje, você saberia bloquear suas contas rapidamente?
11. Você usa autenticação em dois fatores?
12. Você sabe quais instituições financeiras estão vinculadas ao seu CPF?

Ao concluir:

- calcular um score demonstrativo de 0 a 100;
- explicar como o score foi formado;
- mostrar os principais riscos;
- mostrar o que o usuário já faz bem;
- apresentar três recomendações prioritárias;
- permitir refazer o diagnóstico;
- permitir editar as respostas;
- gerar um resumo visual compartilhável;
- oferecer o envio do resultado pelo WhatsApp.

O tom deve ser direto, útil e confiável. Não usar medo exagerado, linguagem alarmista ou pressão comercial.

# 6. Score de proteção

Criar uma lógica inicial de score baseada em:

- existência de inventário patrimonial;
- existência de comprovantes;
- uso de autenticação em dois fatores;
- frequência de uso do Pix;
- existência de seguros;
- existência de dependentes;
- preparação para roubo de celular;
- conhecimento sobre bloqueio de contas;
- histórico de incidentes;
- nível de exposição patrimonial.

Classificações:

- 0 a 20: Crítico;
- 21 a 40: Baixo;
- 41 a 60: Moderado;
- 61 a 80: Bom;
- 81 a 100: Excelente.

Deixar essa lógica isolada em um serviço próprio para que os pesos possam ser ajustados futuramente.

# 7. Raio-X Patrimonial

Criar uma área para cadastrar bens com os campos:

- categoria;
- nome do bem;
- valor estimado;
- data de aquisição;
- localização;
- foto;
- nota fiscal;
- garantia;
- número de série, quando aplicável;
- status de proteção;
- observações.

Categorias:

- imóvel;
- veículo;
- celular;
- notebook;
- eletrônicos;
- móveis;
- joias;
- equipamentos profissionais;
- documentos;
- outros.

Mostrar:

- patrimônio total;
- patrimônio por categoria;
- bens sem comprovante;
- bens sem proteção;
- bens sem foto;
- maior concentração de risco;
- valor aproximado exposto.

Criar gráficos simples, legíveis e responsivos. Não poluir a interface.

# 8. Cofre de Bens e Documentos

Criar uma interface de cofre digital com:

- cards dos bens;
- upload de fotos;
- upload de notas fiscais;
- upload de garantias;
- indicação de documento ausente;
- filtros por categoria;
- busca;
- status “Completo”, “Incompleto” ou “Sem proteção”;
- indicação de última atualização.

Se o backend ou storage ainda não estiver configurado, criar uma experiência demonstrativa com dados locais e separar claramente essa camada da lógica real.

Não exibir documentos sensíveis publicamente.

Não enviar documentos, notas fiscais ou dados patrimoniais pelo WhatsApp.

# 9. Central Antigolpe

Criar uma área educativa, interativa e compartilhável chamada “Teste do Golpe”.

Apresentar situações simuladas como:

- falso suporte bancário;
- Pix para chave desconhecida;
- boleto falso;
- falso funcionário de empresa;
- anúncio muito abaixo do preço;
- pedido urgente de dinheiro pelo WhatsApp;
- link de rastreamento falso;
- falso aviso de bloqueio de conta;
- falso processo judicial;
- falso prêmio ou benefício.

Para cada situação:

- mostrar o cenário;
- oferecer três alternativas;
- informar imediatamente se a escolha foi segura;
- explicar o motivo;
- mostrar a ação correta;
- contabilizar a pontuação;
- permitir avançar para a próxima pergunta.

Ao final, mostrar:

“Você acertou 7 de 10 situações.”

Adicionar botão:

“Compartilhar meu resultado”

Gerar um cartão visual sem informações sensíveis com:

- pontuação;
- classificação;
- logo do Atentai;
- convite para outras pessoas fazerem o teste.

Texto sugerido:

“Eu fiz o Teste do Golpe do Atentai e acertei 7 de 10. Você saberia identificar?”

# 10. Modo Emergência

Criar uma tela de ação rápida com quatro opções:

1. Meu celular foi roubado
2. Sofri um golpe ou Pix suspeito
3. Meu veículo foi roubado ou sofreu dano
4. Minha residência sofreu dano ou invasão

Cada fluxo deve mostrar um checklist objetivo com:

- etapas em ordem;
- botão para marcar cada etapa como concluída;
- indicação de progresso;
- botão para enviar o checklist pelo WhatsApp;
- opção de compartilhar apenas o checklist, sem dados sensíveis.

Exemplo para celular roubado:

- bloquear o aparelho;
- bloquear o chip;
- acessar o banco por outro dispositivo;
- alterar senhas;
- registrar ocorrência;
- localizar ou apagar o aparelho;
- reunir documentos para eventual acionamento de seguro;
- avisar contatos importantes.

Adicionar aviso:

“Em caso de risco imediato, procure as autoridades competentes.”

Nunca solicitar pelo WhatsApp:

- senhas;
- códigos bancários;
- tokens;
- códigos de autenticação;
- frases de segurança;
- documentos completos;
- dados de cartão.

# 11. Recomendações de Proteção

Criar uma tela com recomendações personalizadas divididas em:

- Fazer agora;
- Fazer esta semana;
- Avaliar depois.

Exemplos:

- ativar autenticação em dois fatores;
- cadastrar contatos de emergência;
- organizar notas fiscais;
- criar inventário dos bens;
- verificar cobertura residencial;
- conferir proteção do veículo;
- revisar limites e notificações bancárias;
- checar instituições vinculadas ao CPF;
- conversar com uma corretora ou seguradora;
- atualizar documentos e garantias.

Cada recomendação deve conter:

- título;
- explicação curta;
- nível de prioridade;
- tempo estimado;
- botão “Concluir”;
- botão “Por que isso importa?”;
- opção de lembrete pelo WhatsApp.

Não transformar a tela em uma vitrine agressiva de seguros. As recomendações devem priorizar prevenção e educação.

# 12. Integração oficial com WhatsApp

Conecte o Atentai Protege ao WhatsApp utilizando somente uma integração oficial e segura:

- WhatsApp Business Platform / Meta Cloud API; ou
- BSP oficial compatível com a WhatsApp Business Platform.

Não usar:

- WhatsApp Web automatizado;
- QR Code para capturar sessão;
- scraping;
- bibliotecas não oficiais;
- automações que possam bloquear o número.

A integração deve permitir:

- vincular e verificar o número do usuário;
- enviar o link do diagnóstico;
- enviar o resultado do score;
- enviar lembretes;
- enviar alertas educativos;
- enviar checklists de emergência;
- enviar recomendações;
- enviar resultado do Teste do Golpe;
- permitir contato com suporte;
- receber respostas simples do usuário;
- permitir opt-out.

# 13. Tela “Conectar WhatsApp”

Criar uma tela com:

- campo para número de telefone;
- máscara para telefone brasileiro;
- código do país +55;
- explicação dos benefícios;
- checkbox de consentimento;
- botão “Enviar código de verificação”;
- campo para código;
- botão “Confirmar número”;
- confirmação de número conectado;
- data e hora da última sincronização;
- botão “Desconectar WhatsApp”;
- status da conexão.

Texto sugerido:

“Conecte seu WhatsApp para receber lembretes importantes e acessar rapidamente o Atentai Protege quando precisar.”

Exibir o telefone mascarado após a conexão, por exemplo:

“WhatsApp conectado: +55 (11) 9****-1234”

# 14. Preferências de comunicação

Criar uma tela com controles independentes para:

- alertas de segurança;
- lembretes de recomendações;
- atualizações do diagnóstico;
- avisos sobre documentos e bens;
- mensagens de suporte;
- comunicações comerciais.

Todos os controles comerciais devem começar desativados.

O usuário deve conseguir:

- pausar mensagens;
- reativar mensagens;
- cancelar determinado tipo de mensagem;
- desconectar completamente o WhatsApp;
- alterar as preferências a qualquer momento.

Toda mensagem opcional deve possuir uma forma simples de parar de recebê-la.

# 15. Mensagens automáticas pelo WhatsApp

Criar a arquitetura para os seguintes fluxos.

## Após concluir o diagnóstico

Enviar:

- score;
- classificação;
- principal risco;
- recomendação principal;
- link para resultado completo.

Mensagem exemplo:

“Seu diagnóstico Atentai está pronto. Sua proteção está em 42/100 e seu principal ponto de atenção é a falta de organização dos documentos dos seus bens. Veja seu plano: {{link_resultado}}”

## Lembrete de recomendação

Se o usuário não concluir uma recomendação, enviar no máximo um lembrete após período configurável.

Não enviar mensagens repetitivas ou invasivas.

## Alerta educativo

Permitir que o administrador publique alertas sobre:

- golpes recentes;
- Pix suspeito;
- boleto falso;
- falso suporte bancário;
- roubo de celular;
- links perigosos;
- anúncios falsos.

Os alertas devem ser educativos. Não afirmar que o usuário está sendo vítima de um golpe sem evidência.

## Modo Emergência

Quando o usuário iniciar um fluxo de emergência, exibir:

“Você quer receber este checklist no WhatsApp?”

Se o usuário aceitar, enviar as etapas essenciais em ordem e com linguagem curta.

## Teste do Golpe

Após o teste, oferecer:

“Quer receber seu resultado no WhatsApp?”

Enviar somente:

- pontuação;
- classificação;
- link para o resultado;
- convite para compartilhar.

Não enviar patrimônio, documentos ou informações sensíveis.

# 16. Interação pelo WhatsApp

Quando o usuário responder com comandos simples, interpretar:

- “1” para abrir o diagnóstico;
- “2” para ver recomendações;
- “3” para iniciar o Modo Emergência;
- “4” para fazer o Teste do Golpe;
- “5” para falar com suporte;
- “SAIR” para interromper comunicações opcionais.

Se a mensagem não for reconhecida, responder com um menu curto:

“Não entendi. Escolha uma opção:
1. Diagnóstico
2. Recomendações
3. Emergência
4. Teste do Golpe
5. Suporte
Digite SAIR para cancelar mensagens opcionais.”

Não transformar o WhatsApp em um chatbot confuso. O aplicativo deve continuar sendo a experiência principal. O WhatsApp deve funcionar como canal de lembretes, acesso rápido, educação e emergência.

# 17. Backend e Webhooks

Preparar serviços para:

- envio de mensagens;
- recebimento de mensagens;
- validação de webhook;
- confirmação de entrega;
- confirmação de leitura;
- processamento de respostas;
- opt-in;
- opt-out;
- controle de preferências;
- tratamento de falhas;
- retries seguros;
- idempotência;
- logs;
- templates aprovados;
- histórico de mensagens.

Criar variáveis de ambiente:

- WHATSAPP_ACCESS_TOKEN;
- WHATSAPP_PHONE_NUMBER_ID;
- WHATSAPP_BUSINESS_ACCOUNT_ID;
- WHATSAPP_VERIFY_TOKEN;
- WHATSAPP_API_VERSION.

Nunca expor esses tokens no frontend, no código público, no banco sem proteção ou em mensagens de erro.

Criar endpoints protegidos para:

- validação do webhook;
- recebimento de eventos;
- envio de mensagens transacionais;
- consulta de status;
- descadastramento;
- gerenciamento de preferências.

Caso as credenciais não estejam configuradas:

- usar modo mock;
- mostrar claramente que a integração real está pendente;
- não fingir que uma mensagem foi realmente enviada;
- exibir estados “Simulado” e “Aguardando configuração”;
- deixar a integração real pronta para ativação.

# 18. Templates de mensagens

Criar área administrativa para gerenciar templates:

- nome;
- categoria;
- idioma;
- status;
- texto;
- variáveis;
- data da última alteração;
- aprovação da Meta.

Usar somente placeholders seguros:

- {{primeiro_nome}};
- {{score}};
- {{classificacao}};
- {{principal_risco}};
- {{link_resultado}};
- {{link_emergencia}};
- {{link_diagnostico}}.

Não permitir envio livre de mensagens para usuários comuns.

# 19. Privacidade e LGPD

Implementar boas práticas de privacidade:

- coletar consentimento antes do envio;
- registrar data, hora e finalidade do consentimento;
- permitir revogação simples;
- coletar apenas os dados necessários;
- não enviar patrimônio ou documentos pelo WhatsApp;
- não exibir dados sensíveis em cartões compartilháveis;
- mascarar telefone e informações pessoais;
- permitir exclusão da conexão;
- não armazenar tokens no navegador;
- separar mensagens transacionais de mensagens comerciais;
- permitir exclusão dos dados do usuário;
- exibir política de privacidade;
- respeitar preferências de comunicação.

# 20. Design e experiência

Criar um visual premium, confiável e moderno. Evitar aparência de banco tradicional ou site genérico de seguros.

Direção visual:

- fundo claro;
- bastante espaço em branco;
- azul-marinho ou grafite para confiança;
- verde-esmeralda para proteção e progresso;
- amarelo ou laranja somente para alertas;
- cards com bordas suaves;
- ícones simples;
- tipografia moderna e legível;
- ótima experiência mobile;
- layout responsivo;
- contraste adequado;
- acessibilidade.

Criar microinterações leves:

- animação no score;
- feedback ao concluir tarefas;
- transições suaves entre perguntas;
- skeleton loading;
- toast de confirmação;
- modal de compartilhamento;
- estados vazios bem escritos.

Evitar:

- excesso de gradientes;
- textos longos;
- pop-ups invasivos;
- urgência artificial;
- linguagem alarmista;
- promessas financeiras;
- venda agressiva;
- dados sensíveis em notificações;
- botões sem funcionalidade.

# 21. Navegação

Criar navegação clara com:

- Visão geral;
- Diagnóstico;
- Meus bens;
- Antigolpe;
- Emergência;
- Recomendações;
- WhatsApp.

No mobile, usar navegação inferior com os itens mais importantes e menu secundário para as demais áreas.

# 22. Modelo de dados

Organizar o código para suportar futuramente:

- usuários;
- respostas do diagnóstico;
- scores;
- bens;
- documentos;
- recomendações;
- progresso das recomendações;
- resultados do Teste do Golpe;
- incidentes;
- números de WhatsApp;
- consentimentos;
- preferências de comunicação;
- templates;
- mensagens enviadas;
- eventos de entrega e leitura;
- registros de opt-out.

Se o banco ainda não estiver configurado, criar uma camada mock isolada e documentada.

# 23. Requisitos técnicos

- reutilizar o stack existente;
- não quebrar funcionalidades atuais;
- criar componentes reutilizáveis;
- evitar arquivos monolíticos;
- separar frontend, serviços e camada de dados;
- validar formulários;
- tratar loading, vazio e erro;
- proteger rotas privadas;
- manter tokens somente no backend;
- não criar links falsos;
- não simular envio real sem deixar isso explícito;
- preparar integração com autenticação;
- preparar integração com banco;
- garantir ótima responsividade;
- garantir acessibilidade básica;
- garantir que a aplicação compile sem erros;
- testar os fluxos principais.

# 24. Critérios de aceite

A primeira versão será considerada pronta quando possuir:

- dashboard funcional;
- diagnóstico funcional;
- score calculado;
- cadastro de bens;
- inventário patrimonial;
- Central Antigolpe funcional;
- Teste do Golpe com pontuação;
- Modo Emergência;
- recomendações com progresso;
- geração de card compartilhável;
- tela de conexão do WhatsApp;
- preferências de comunicação;
- modo mock para WhatsApp;
- estrutura de webhook;
- tratamento de opt-in e opt-out;
- proteção dos tokens;
- layout responsivo;
- estados de loading, vazio e erro;
- navegação funcional;
- arquitetura preparada para backend e banco.

Depois de implementar, revise toda a aplicação como um usuário comum e corrija:

- botões sem ação;
- textos cortados;
- problemas em telas pequenas;
- inconsistências visuais;
- erros de validação;
- links quebrados;
- fluxos confusos;
- mensagens duplicadas;
- dados sensíveis exibidos indevidamente;
- qualquer funcionalidade que pareça falsa ou incompleta.

Priorize uma experiência simples, confiável, rápida e compartilhável.