# Changelog / Histórico de mudanças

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
