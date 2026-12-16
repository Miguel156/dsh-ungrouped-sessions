# Security policy / Política de segurança

## English

### Supported versions

Security fixes are applied to the latest `0.1.x` release. Compatibility is declared for DeepSeek Harness `0.3.0-rc.3` and later `0.3.x` releases via `^0.3.0-rc.3`.

### Reporting a vulnerability

Please report security issues privately through a GitHub Security Advisory:
[Open a private vulnerability report](https://github.com/Miguel156/dsh-ungrouped-sessions/security/advisories/new).

Do not include credentials, session contents, or personal file paths in a public issue.

### What this plugin accesses

- It runs as a DSH Host plugin with the permissions of the active DSH profile.
- It reads and updates DSH workspace records and Session headers through the `workspaceRegistry` and `workspaceController` services, and stores its own assignment state in the profile's `plugin-data` directory.
- To change the effective directory it resolves the Session's Agent through `sessionController` and calls `workingDirectory.set`; this can resume a cold Session.
- It has no runtime dependencies, does not make network requests, does not collect telemetry, and does not execute shell commands or read credentials.
- Like any DSH plugin, it does not sandbox the host. Review the source, pin versions, and install only plugins you trust.

## Português (Brasil)

### Versões suportadas

Correções de segurança são aplicadas à versão `0.1.x` mais recente. A compatibilidade está declarada para o DeepSeek Harness `0.3.0-rc.3` e versões `0.3.x` posteriores via `^0.3.0-rc.3`.

### Relato de vulnerabilidade

Relate problemas de segurança em particular por um GitHub Security Advisory:
[Abrir um relato privado de vulnerabilidade](https://github.com/Miguel156/dsh-ungrouped-sessions/security/advisories/new).

Não inclua credenciais, conteúdo de sessões ou caminhos pessoais em issues públicas.

### O que este plugin acessa

- Ele roda como plugin de Host do DSH com as permissões do perfil DSH ativo.
- Lê e atualiza registros de workspace e cabeçalhos de Session pelos serviços `workspaceRegistry` e `workspaceController`, e guarda seu próprio estado de vínculos no diretório `plugin-data` do perfil.
- Para alterar o diretório efetivo, resolve o Agent da Session por `sessionController` e chama `workingDirectory.set`; isso pode retomar uma Session fria.
- Não possui dependências de runtime, não faz requisições de rede, não coleta telemetria e não executa comandos de shell nem lê credenciais.
- Como qualquer plugin do DSH, não cria sandbox para o host. Revise o código, fixe versões e instale apenas plugins confiáveis.
