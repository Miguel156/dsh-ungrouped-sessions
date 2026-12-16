# Changelog / Histórico de mudanças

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
