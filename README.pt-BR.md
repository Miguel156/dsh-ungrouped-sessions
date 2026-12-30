# Sessões desagrupadas para DeepSeek Harness

[English](README.md) | **Português (Brasil)**

`dsh-ungrouped-sessions` é um plugin comunitário para o [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Ele abre novas sessões em **Desagrupado** quando nenhum espaço de trabalho é escolhido explicitamente e permite vincular ou mover sessões existentes entre espaços de trabalho pelo menu de contexto. Ao vincular ou mover uma sessão para um espaço de trabalho, a pasta principal do ambiente DSH desse workspace também passa a ser o diretório de trabalho efetivo da sessão, para que ferramentas leiam e criem arquivos nela.

![Sessões sendo movidas de Desagrupado para a pasta de um espaço de trabalho](docs/preview.svg)

## Status e requisitos

- **DeepSeek Harness `0.4.0-rc.1`** — testado nesta versão. O `engines.dsh` aceita `0.4.0-rc.1` e versões `0.4.x` posteriores (`^0.4.0-rc.1`); `0.3.x` não é suportado pela linha 0.2.x.
- Feito para a interface Web do DSH distribuída com o DSH Desktop, incluindo a barra lateral de espaços, o seletor do Hero, os menus de contexto e o compositor.
- Sem dependências de runtime, sem etapa de build e sem telemetria.
- O plugin usa os serviços públicos de ambiente, conta de Workspace e diretório de trabalho do DSH; veja [Compatibilidade e limitações](#compatibilidade-e-limitações).
- O pacote é experimental. Plugins executam código de terceiros com as permissões do seu perfil DSH; leia [SECURITY.md](SECURITY.md).

## Recursos

- **Nova sessão sem workspace obrigatório** — o botão/atalho global **Nova sessão** abre um rascunho em **Desagrupado**. O compositor fica habilitado imediatamente para você enviar o primeiro prompt sem escolher um espaço de trabalho.
- **Sem rascunhos antigos aleatórios** — ao criar uma nova sessão desagrupada, só é reaproveitado o rascunho que está selecionado na tela. Rascunhos antigos/ocultos não são reaproveitados, evitando que a nova sessão herde o diretório de um projeto antigo sem relação.
- **Escolhas explícitas de workspace são respeitadas** — o botão **+** de um workspace (**Nova sessão em X**) e o seletor do Hero mantêm o comportamento nativo e abrem a sessão no espaço escolhido.
- **Vincular depois pelo menu de contexto** — em uma sessão com conteúdo, clique com o botão direito (ou use o menu `...` da linha):
  - em **Desagrupado**: **Mover para espaço de trabalho** → destino;
  - em um espaço de trabalho: **Mover para outro espaço de trabalho** → destino, ou **Remover do espaço de trabalho**.
- **A pasta principal do workspace vira o diretório de trabalho** — vincular ou mover para um workspace define a primeira pasta do ambiente padrão desse workspace como diretório de trabalho efetivo da sessão. Mover entre workspaces atualiza o diretório para a pasta nova.
- **Diretórios escolhidos explicitamente são preservados** — se o diretório efetivo foi alterado intencionalmente fora deste plugin (por exemplo, pela API/SDK `workingDirectory.set` do DSH ou pela seleção de outro host de execução), essa escolha é lembrada e não é sobrescrita por movimentos posteriores. Se a sessão for apontada para a própria pasta do workspace de destino, ela volta a herdar normalmente.
- **Persistente e seguro após reinícios** — o DSH 0.4 guarda o vínculo ao Workspace nativamente por id de sessão. O plugin guarda seus metadados de diretório de trabalho por sessão no perfil ativo e reaplica a pasta efetiva quando a pasta principal do Workspace muda.
- **Bifurcações acompanham o workspace** — o DSH 0.4 anexa nativamente uma bifurcação ao Workspace da sessão de origem; o histórico copiado da sessão carrega as mudanças de diretório já feitas na sessão original.

## Instalação

Instale o pacote pelo comando de plugins do DSH ou pela tela **Plugins** do DSH:

```sh
dsh plugin add dsh-ungrouped-sessions
```

Diretamente deste repositório GitHub, sem npm:

```sh
dsh plugin add git+https://github.com/Miguel156/dsh-ungrouped-sessions.git
```

A partir de um checkout local:

```sh
dsh plugin add ./caminho/para/dsh-ungrouped-sessions
```

Use a opção `--profile <nome>` se sua instalação do DSH gerencia vários perfis. Depois de instalar, selecione e ative o bundle **dsh-ungrouped-sessions** em **Plugins**, caso ele não fique ativo automaticamente. O lado Host é carregado quando o DSH inicia ou quando o bundle é ativado; o lado da interface Web é carregado no navegador.

Para desinstalar, use **Plugins** → ação de remoção do bundle.

## Uso

### Iniciar uma nova sessão

1. Clique no botão global **Nova sessão** ou use o atalho.
2. O rascunho abre em **Desagrupado**, com o chip **Desagrupado** e o compositor habilitado.
3. Digite e envie uma mensagem. A sessão continua em **Desagrupado** até você vinculá-la a um espaço de trabalho.

Uma sessão desagrupada nova, sem rascunho selecionado, usa o diretório padrão do Host do DSH. Ela não tem pasta de workspace para herdar até você vinculá-la.

### Vincular, mover ou desvincular uma sessão

Clique com o botão direito em uma sessão existente/com conteúdo e não arquivada, ou use o menu `...` dela:

| Onde a sessão está | Ações no menu de contexto |
|---|---|
| **Desagrupado** | **Mover para espaço de trabalho** → escolha um espaço |
| Em um espaço de trabalho | **Mover para outro espaço de trabalho** → escolha outro espaço |
| Em um espaço de trabalho | **Remover do espaço de trabalho** |

A linha em branco **Nova sessão** não tem menu de contexto (comportamento nativo do DSH). Sessões arquivadas não mostram a ação de mover até serem desarquivadas. Escolhas explícitas como **Nova sessão em X** mantêm o destino escolhido.

### Comportamento do diretório de trabalho

- Vincular ou mover para o workspace **W** aplica como diretório de trabalho efetivo da sessão o diretório principal do ambiente padrão de **W**, lido por `workspaceRegistry.environments.mainDirectory(W.defaultEnvironmentId)`, pelo serviço de diretório de trabalho do DSH. O DSH registra um evento `workspace-root/change` na sessão e atualiza o contexto do modelo.
- Mover de **W1** para **W2** atualiza o diretório efetivo para a pasta de **W2**, enquanto o diretório atual ainda for herdado da última atribuição de workspace feita pelo plugin.
- **Remover do espaço de trabalho** devolve a sessão para **Desagrupado** e mantém a última pasta usada. O próximo vínculo a um workspace atualiza o diretório para a pasta nova, a menos que exista um override explícito.
- O `cwd` original no cabeçalho da sessão continua imutável; o `workingDirectory` projetado pelo DSH é a pasta efetiva exibida e usada pelas ferramentas.
- Processos, shells ou permissões de sandbox que já estavam em execução mantêm seus próprios diretórios. Novas chamadas de ferramentas e novas descobertas de arquivos usam o diretório efetivo novo.
- Arquivos já existentes na pasta antiga **não** são movidos pelo plugin.
- Overrides são detectados pelo serviço de diretório de trabalho do Host. Uma sessão com override explícito mantém o diretório escolhido em movimentos posteriores. Se ela já apontar para a pasta do workspace de destino, o plugin volta a tratá-la como herdeira.
- O vínculo ao workspace e o ambiente DSH registrado para a sessão são coisas separadas. Um movimento atualiza o vínculo e a pasta principal efetiva, mas não troca o ambiente registrado para aquela sessão. Veja [Compatibilidade e limitações](#compatibilidade-e-limitações).

## Estado, privacidade e segurança

O plugin guarda apenas metadados de atribuição por perfil em:

```text
<perfil ativo do DSH>/plugin-data/dsh-ungrouped-sessions/assignments.json
```

O próprio DSH guarda o vínculo ao Workspace e os registros de ambiente no armazenamento dele. O arquivo na versão 2 do plugin registra o `workspaceId` de cada sessão gerenciada (`null` para Desagrupado), o último `managedCwd` aplicado pelo plugin e `explicitCwd: true` quando foi detectado um override explícito. Ele não copia conteúdo de mensagens nem credenciais.

O plugin em si não faz requisições de rede, não coleta telemetria, não possui dependências de runtime e não executa comandos de shell. Ele lê ambientes de workspace, contas de Workspace e cabeçalhos de sessão, pode retomar o Agent de uma sessão fria para atualizar o diretório de trabalho e roda com as permissões do perfil Host ativo do DSH. Ele nunca edita registros de ambiente. Veja [SECURITY.md](SECURITY.md) para relatar uma vulnerabilidade.

## Compatibilidade e limitações

- **Compatível com o DSH `0.4.0-rc.1` e versões `0.4.x` posteriores.** O `engines.dsh` é `^0.4.0-rc.1` porque o plugin usa as APIs de ambiente de workspace e de conta de Workspace introduzidas no DSH 0.4.0. O DSH `0.3.x` não é suportado por esta versão 0.2.x, e uma atualização para `0.5.0` pode exigir ajustes até ser declarada e testada.
- **Sessões em Desagrupado sem workspace** usam o diretório padrão do Host do DSH (ou o último diretório após desvincular) até serem vinculadas; o plugin não inventa uma pasta de workspace.
- **Desvincular não redefine o diretório.** Ele mantém intencionalmente a última pasta e atualiza no próximo vínculo.
- **O vínculo é armazenado nativamente pelo DSH 0.4.** Um movimento concluído usa a conta durável de Workspace do DSH, então a sessão permanece no Workspace de destino mesmo se o plugin for desativado ou removido; apenas futuros movimentos pelo menu de contexto e a reconciliação de diretório dependem do plugin. Eventos `workspace-root/change` já gravados permanecem no histórico da sessão.
- **Mover não substitui o ambiente DSH registrado na sessão.** O DSH registra no primeiro turno o ambiente que a sessão segue e não troca esse registro. O plugin atualiza o vínculo ao Workspace e a pasta principal efetiva, mas outras pastas concedidas por `dsh-session-environment` podem continuar sendo as do ambiente registrado antes. Crie uma sessão nova no Workspace de destino quando ela precisar seguir o ambiente completo desse Workspace. O plugin nunca edita registros de ambiente nem grava `environment/change`.
- **Sem migração de arquivos.** Arquivos criados antes de um movimento permanecem no diretório original.
- **Menu de contexto na linha em branco.** A linha em branco **Nova sessão** do DSH não tem menu de contexto nativo; use uma sessão com conteúdo.

## Desenvolvimento

Requisitos para os testes: Node.js 22 ou mais recente. O plugin em si não tem dependências.

```sh
npm run check
npm test
```

O repositório contém duas suítes de teste sem dependências:

- `test/host.test.mjs` — pasta principal do ambiente, vínculo nativo ao Workspace, movimentos entre Workspaces, âncoras, herança de diretório de trabalho, preservação de override, rollback, reconciliação após recarga e migração de estado, usando serviços falsos do DSH.
- `test/client.test.mjs` — metadados do bundle, recursos de locale, apresentação sintética do rascunho desagrupado e seu `defaultEnvironmentId` obrigatório, política de reaproveitamento de rascunho, navegação e comportamento do menu de contexto.

O workflow do GitHub Actions em `.github/workflows/test.yml` executa as mesmas verificações em pushes e pull requests.

## Links

- [English](README.md)
- [Histórico de mudanças](CHANGELOG.md)
- [Política de segurança](SECURITY.md)
- [Licença (MIT)](LICENSE)
- [Repositório](https://github.com/Miguel156/dsh-ungrouped-sessions)
- [Issues](https://github.com/Miguel156/dsh-ungrouped-sessions/issues)

## Licença

MIT © 2026 Miguel. Veja [LICENSE](LICENSE).
