# Changelog / Histórico de mudanças

## 0.2.0 — 2026-12-30

### English

- Breaking: requires DeepSeek Harness `0.4.0-rc.1` or a later `0.4.x` release (`engines.dsh: ^0.4.0-rc.1`). DSH `0.3.x` is no longer supported.
- Adapts the Host to DSH 0.4 Workspace environments. A Workspace owns a default environment with directories; its main directory is read through `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)` instead of the removed `Workspace.path`.
- Uses the native durable Workspace account methods `attachSession`, `detachSession`, and `insertSessionBefore` for cross-Workspace moves and unlinking. The header-cwd index overlay, `Workspace.path` reads, and the fork-specific attach wrapper were removed.
- Preserves the context-menu moves, effective working-directory synchronization, explicit-directory override protection, rollback, restart reconciliation, and v1 state migration.
- Adds the required `defaultEnvironmentId` to the client's transient Ungrouped draft Workspace view.
- Documents a DSH 0.4 limitation: moving changes Workspace membership and the effective main folder, but does not replace the environment a Session recorded on its first turn. Additional folders granted by `dsh-session-environment` may still come from that earlier environment.
- Rewrites the Host test suite around fake Workspace environments and native membership; extends the client tests for the new Workspace view field.

### Português (Brasil)

- Mudança incompatível: requer DeepSeek Harness `0.4.0-rc.1` ou uma versão `0.4.x` posterior (`engines.dsh: ^0.4.0-rc.1`). O DSH `0.3.x` não é mais suportado.
- Adapta o Host aos ambientes de Workspace do DSH 0.4. O Workspace tem um ambiente padrão com diretórios; sua pasta principal é lida por `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`, em vez do removido `Workspace.path`.
- Usa os métodos duráveis nativos de conta de Workspace `attachSession`, `detachSession` e `insertSessionBefore` para movimentos entre Workspaces e desvincular. Foram removidos o overlay do índice por `cwd` do cabeçalho, as leituras de `Workspace.path` e o wrapper de anexação específico para bifurcações.
- Preserva os movimentos pelo menu de contexto, a sincronização do diretório de trabalho efetivo, a proteção de diretório escolhido explicitamente, o rollback, a reconciliação após reinício e a migração do estado v1.
- Adiciona o `defaultEnvironmentId` obrigatório à visão transitória do Workspace de rascunho Desagrupado no cliente.
- Documenta uma limitação do DSH 0.4: mover altera o vínculo ao Workspace e a pasta principal efetiva, mas não substitui o ambiente que a sessão registrou no primeiro turno. Pastas adicionais concedidas por `dsh-session-environment` podem continuar vindo desse ambiente anterior.
- Reescreve a suíte de testes do Host em torno de ambientes e vínculos nativos simulados; amplia os testes do cliente para o novo campo de visão do Workspace.

## 0.1.1 — 2026-12-16

### English

- Adds compatibility with DeepSeek Harness `0.3.0-rc.3`.
- Widens `engines.dsh` from the exact `0.3.0-rc.2` requirement to `^0.3.0-rc.3`, accepting `0.3.0-rc.3` and later `0.3.x` releases while leaving `0.4.0` out.
- No functional code changes; workspace and working-directory behavior is unchanged.

### Português (Brasil)

- Adiciona compatibilidade com o DeepSeek Harness `0.3.0-rc.3`.
- Amplia o `engines.dsh` do requisito exato `0.3.0-rc.2` para `^0.3.0-rc.3`, aceitando `0.3.0-rc.3` e versões `0.3.x` posteriores, mas não `0.4.0`.
- Sem mudanças funcionais no código; o comportamento de workspaces e do diretório de trabalho permanece o mesmo.

## 0.1.0 — 2026-12-14

### English

- Initial public release.
- Starts a new session under **Ungrouped** when no workspace is chosen explicitly, with the composer ready for the first prompt.
- Adds context-menu actions to link an ungrouped session to a workspace, move it to another workspace, or unlink it back to Ungrouped.
- Makes the destination workspace folder the session's effective working directory when a session is linked or moved, while preserving an explicitly chosen directory.
- Keeps custom workspace membership and working-directory state across DSH restarts, and forwards forked sessions to the same workspace folder.
- Adds English and Brazilian Portuguese documentation and localized DSH detail pages.

### Português (Brasil)

- Primeira versão pública.
- Abre uma nova sessão em **Desagrupado** quando nenhum espaço de trabalho é escolhido explicitamente, com o compositor pronto para o primeiro prompt.
- Adiciona ações no menu de contexto para vincular uma sessão desagrupada a um espaço de trabalho, movê-la para outro espaço ou desvinculá-la para Desagrupado.
- Passa a pasta do workspace de destino a ser o diretório de trabalho efetivo da sessão ao vinculá-la ou movê-la, preservando um diretório escolhido explicitamente.
- Mantém o vínculo personalizado e o estado do diretório de trabalho após reinícios do DSH, e encaminha sessões bifurcadas para a mesma pasta do workspace.
- Adiciona documentação em inglês e português do Brasil e páginas de detalhe localizadas no DSH.
