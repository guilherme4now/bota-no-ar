# Plano de homologação — Escala 5x2 (PR #15, branch audit/scale-5x2-hardening)

Escopo: somente homologação do módulo Escala 5x2. Nada é publicado, nenhuma migration roda no banco de produção, nenhum WhatsApp é enviado e a branch principal não é alterada até aprovação humana ao final.

## O que foi confirmado agora (somente leitura)

- PR #15 está aberto, sem conflitos, com 5 commits e 29 arquivos (+1286/−322), ponta em `5e978ff`. A branch está 5 commits à frente e 0 atrás da principal, que está em `5ffc85d` tanto no GitHub quanto no Lovable.
- O PR não contém migrations: altera apenas aplicação, testes e `docs/scale-hardening-release.md`. Os contratos `scale-published-swap-contract.md` e `scale-proactive-whatsapp.md` já estão na principal.
- A prévia atual roda a principal, por isso mostra a versão antiga.
- O backend atual é único: a prévia e o site publicado usam o mesmo banco. Trocar a branch sincronizada para a de auditoria mostraria o código novo, mas gravando em dados reais. Esse caminho fica descartado.
- Banco real hoje: `approve_shift_request(uuid, boolean)` existe sem permissão de execução para usuários autenticados (só serviço); `commit_scale_week` também só para serviço; `execute_scale_published_swap` não existe; não há função de cancelamento integral de publicação. Todas as tabelas de Escala e WhatsApp consultadas têm RLS ativo.
- Não confirmado: os 415 testes locais (não executei a branch) e o conteúdo exato das políticas de RLS, que entram na etapa 3.

## Ambiente de homologação proposto

Um rascunho (draft) do projeto no Lovable, que nasce da principal e recebe banco de teste próprio: mesma estrutura, nenhum dado de produção.

```text
GitHub: audit/scale-5x2-hardening (PR #15) ──cópia fiel dos 29 arquivos──┐
                                                                         v
Principal (5ffc85d) ──> Rascunho "Homologação Escala 5x2" ──> banco de teste vazio
        │                       │                                   │
        v                       v                                   v
Produção (intocada)     prévia própria do rascunho          dados fictícios
```

Condição de parada: se a criação informar que o rascunho ficou ligado ao banco de produção, nada é gravado e o rascunho é apagado. A alternativa passa a ser um projeto separado (remix), que copia estrutura sem dados.

## Etapas

1. Criar o rascunho "Homologação Escala 5x2" e conferir no resultado que ele usa banco de teste próprio.
2. Incorporar o PR sem sobrescrever nada: copiar os 29 arquivos exatamente como estão em `5e978ff`, sem reescrita manual. Conferir que a diferença do rascunho contra a principal é idêntica à do PR (mesmos arquivos e contagens). A principal, o PR e o histórico Git ficam como estão; nenhum merge, rebase ou force-push.
3. Inventário do banco de teste, antes de qualquer gravação: funções, permissões de execução, políticas de RLS e restrições de `scale_rules`, `scale_rule_versions`, `scale_shifts`, `scale_shift_requests`, `scale_publications`, `scale_schedule_versions`, `scale_weekly_plans`, `scale_shift_confirmations`, `scale_vacations`, além da existência de `publish_schedule`. Comparar com a produção por leitura e registrar divergências.
4. Rodar no rascunho a suíte completa, typecheck e build, e registrar o número real de testes aprovados (esperado: 415).
5. Carregar dados fictícios apenas no banco de teste (lista abaixo).
6. Executar os roteiros de aceitação na prévia do rascunho, em navegador real, desktop e celular.
7. Entregar relatório de homologação: aprovado, reprovado e bloqueado por item, com evidências. Só então decidir sobre o merge do PR e sobre a fase seguinte (migrations e RPCs).

## Dados fictícios

- 2 empresas (para provar isolamento entre empresas), 3 unidades, sendo uma em fuso diferente de São Paulo.
- 2 gestores por empresa (para concorrência) e 10 a 12 funcionários por unidade principal, com nomes inventados e e-mails `@homolog.atentai.test`.
- Telefones claramente inválidos; nenhuma instância de WhatsApp conectada.
- Regras 5x2 vigentes, uma semana publicada, uma em rascunho, um turno avulso, férias aprovadas, ausência de dia inteiro, pedido de troca pendente, um turno noturno que cruza meia-noite e uma semana que cruza virada de mês.

## Roteiros de aceitação

Testes reais (interface + banco de teste):
- Primeiro acesso e navegação no celular (viewport Android e iPhone) e no desktop, sem rolagem horizontal.
- Área do funcionário: vê apenas os próprios turnos publicados; não acessa dados de colegas, de outra unidade ou de outra empresa, pela tela e por chamada direta.
- Gerar, revisar, salvar e publicar semana 5x2; turno publicado fica travado.
- Semana com turno avulso não pode ser confirmada; descanso de 35h é exigido inclusive na virada de semana.
- Rascunho de outra semana ou com versão antiga é recusado ao salvar e ao publicar.
- Ausência: datas no fuso da unidade, período invertido ou sem fuso recusado, cobertura mínima mantida.
- Dois gestores ao mesmo tempo na mesma semana; duplo clique e nova tentativa sem duplicar turnos.
- Falha de leitura de alertas ou histórico aparece como erro, nunca como "sem conflitos".
- Recarregar a página e retomar de onde parou.

Proteções que devem continuar bloqueadas (o teste aprova se o bloqueio aparecer):
- Edição de regra vigente.
- Cancelamento de escala publicada.
- Troca efetiva de turnos publicados.
- Aprovação de pedidos pelo caminho antigo.
- Publicação de regimes que o contrato atual do banco não suporta.

Fora desta rodada, por dependerem de trabalho ainda não feito:
- Transações reais de regras, troca, cancelamento, aprovação de ausência e conversão de rascunho avulso (exigem migrations aditivas e RPCs, primeiro no banco de teste).
- WhatsApp real: sem envio. Fica apenas a verificação de que nenhum aviso sai sem telefone único e consentimento. O envio real exige número de homologação autorizado, informado por você.
- Aparelhos físicos Android e iPhone: aqui só há emulação de tela; o teste em aparelho real é manual, pelo link da prévia do rascunho.

## Bloqueios e dependências

- Banco de teste próprio do rascunho (etapa 1). Sem ele, parar.
- Número de WhatsApp autorizado para a fase seguinte.
- Validação do RH e da convenção coletiva aplicável: a homologação técnica não equivale a conformidade trabalhista, e nada será anunciado como tal.
- As proteções da branch permanecem até as transações reais serem validadas.

## Reversão

- Apagar o rascunho descarta o código e o banco de teste; produção, principal e PR não são tocados.
- Como nada é publicado nem migrado em produção, não há reversão a fazer no site.
- Se um roteiro reprovar, a correção vai para a branch do PR e a homologação é repetida a partir da etapa 2.

## Detalhes técnicos

- A cópia dos arquivos usa o conteúdo bruto do GitHub no commit `5e978ff`; arquivos gerados e protegidos (lockfile, tipos do banco, `.gitignore`) não fazem parte do PR e não são tocados.
- As leituras de produção ficam restritas a catálogo (funções, permissões, políticas), sem linhas de dados.
- Testes de navegador usam contas fictícias criadas no banco de teste, nunca as contas `@atentai.com.br`.
- Depois da homologação, a ordem sugerida das migrations aditivas é: versionamento atômico de regras; aprovação atômica de pedidos que não são troca; `execute_scale_published_swap`; cancelamento integral; conversão de rascunho avulso e travas em `commit_scale_week`; outbox e consentimento do WhatsApp. Cada uma entra primeiro no banco de teste, com teste de concorrência e rollback, antes de qualquer proposta para produção.
