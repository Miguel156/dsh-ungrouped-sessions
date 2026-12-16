# Ungrouped sessions for DeepSeek Harness

**English** | [Português (Brasil)](README.pt-BR.md)

`dsh-ungrouped-sessions` is a community plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). It starts new sessions under **Ungrouped** when no workspace is chosen explicitly, and lets you link or move existing sessions between workspaces from the context menu. Linking or moving a session into a workspace also makes that workspace folder the session's effective working directory, so tools read and create files there.

![Sessions being moved from Ungrouped into a workspace folder](docs/preview.svg)

## Status and requirements

- **DeepSeek Harness `0.3.0-rc.3`** — tested on this release. `engines.dsh` accepts `0.3.x` releases before `0.4.0` (`^0.3.0-rc.3`).
- Built for the DSH Web UI shipped with DSH Desktop, including its workspace sidebar, Hero picker, context menus, and composer.
- No runtime dependencies, build step, or telemetry.
- The plugin uses DSH's workspace and working-directory services and a few workspace registry internals; see [Compatibility and known limitations](#compatibility-and-known-limitations).
- The package is experimental. Plugins run third-party code with the permissions of your DSH profile; read [SECURITY.md](SECURITY.md).

## Features

- **New session without a mandatory workspace** — the global **New session** button/shortcut opens a draft under **Ungrouped**. The composer is enabled immediately so the first prompt can be sent without choosing a workspace.
- **No random old drafts** — when creating a new ungrouped session, only the draft currently selected on screen is reused. Hidden old blank drafts are not recycled, preventing a new session from inheriting an unrelated old project directory.
- **Explicit workspace choices are respected** — a workspace's **+** button (**New session in X**) and the Hero picker keep their native behavior and open the session in the chosen workspace.
- **Link later from the context menu** — on a session with content, right-click (or use the row's `...` menu):
  - in **Ungrouped**: **Move to workspace** → destination;
  - in a workspace: **Move to another workspace** → destination, or **Remove from workspace**.
- **Workspace folder becomes the working directory** — linking or moving a session into a workspace sets the session's effective working directory to that workspace folder. Moving between workspaces updates it to the new folder.
- **Explicit directory overrides are preserved** — if the effective directory was deliberately changed outside this plugin (for example through DSH's `workingDirectory.set` API/SDK or by selecting another execution host), the override is remembered and not overwritten by later moves. Pointing the session at the destination workspace's own folder returns it to normal inheritance.
- **Durable and restart-safe** — custom membership and working-directory metadata are stored per session in the active profile.
- **Forks follow the workspace** — a forked session from a moved session is attached to the same workspace and receives its folder.

## Installation

Install the bundle with DSH's plugin command, or through **Plugins** in the DSH UI:

```sh
dsh plugin add dsh-ungrouped-sessions
```

From this GitHub repository, without npm:

```sh
dsh plugin add git+https://github.com/Miguel156/dsh-ungrouped-sessions.git
```

From a downloaded or local checkout:

```sh
dsh plugin add ./path/to/dsh-ungrouped-sessions
```

Use the `--profile <name>` option if your DSH installation manages multiple profiles. After installation, select and enable the **dsh-ungrouped-sessions** bundle in **Plugins** if it is not active automatically. The Host side is loaded when DSH starts or the bundle is enabled; the Web UI side is loaded in the browser.

Uninstall through **Plugins** → the bundle's removal action.

## Usage

### Start a new session

1. Click the global **New session** button or use its shortcut.
2. The draft opens under **Ungrouped** with the **Ungrouped** chip and an enabled composer.
3. Type and send a message. The session stays under **Ungrouped** until you link it to a workspace.

A fresh ungrouped session without a selected draft uses DSH's default Host working directory. It has no workspace folder to inherit until you link it.

### Link, move, or unlink a session

Right-click an existing/nonblank, non-archived session, or use its `...` menu:

| Session is currently in | Context-menu actions |
|---|---|
| **Ungrouped** | **Move to workspace** → choose a workspace |
| A workspace | **Move to another workspace** → choose another workspace |
| A workspace | **Remove from workspace** |

The blank **New session** row has no context menu (native DSH behavior). Archived sessions do not show the move action until they are unarchived. Explicit workspace pulls such as **New session in X** keep their destination.

### Working-directory behavior

- Linking or moving into workspace **W** applies `W.path` as the session's effective working directory through DSH's working-directory service. DSH records a `workspace-root/change` event in the session and updates its model context.
- Moving from **W1** to **W2** updates the effective directory to **W2**'s folder while the current directory is still inherited from the plugin's last workspace assignment.
- Removing from a workspace returns the session to **Ungrouped** and keeps the last working folder. The next workspace link updates it to the new folder, unless an explicit override exists.
- The session's original header `cwd` stays immutable; DSH's projected `workingDirectory` is the effective folder shown and used by tools.
- Existing processes, shells, or sandbox grants that were already started keep their own working directories. New tool calls and filesystem discovery use the new effective directory.
- Existing files in an old folder are **not** moved by this plugin.
- Overrides are detected through the Host's working-directory service. A session with an explicit override keeps its chosen directory on later moves. If the session already points at the destination workspace's folder, the plugin treats it as inherited again.

## State, privacy, and security

The plugin stores only per-profile assignment data in:

```text
<active DSH profile>/plugin-data/dsh-ungrouped-sessions/assignments.json
```

The version 2 file records each managed session's `workspaceId` (or `null` for Ungrouped), the last `managedCwd` applied by the plugin, and `explicitCwd: true` when an explicit override was detected. It does not copy message content or credentials.

The plugin itself makes no network requests, collects no telemetry, has no runtime dependencies, and does not run shell commands. It reads workspace records and session headers, may resume a cold session Agent to update its working directory, and runs with the permissions of the active DSH Host profile. See [SECURITY.md](SECURITY.md) for reporting a vulnerability.

## Compatibility and known limitations

- **Compatible with DSH `0.3.0-rc.3` and later `0.3.x` releases.** `engines.dsh` is `^0.3.0-rc.3` because the plugin depends on DSH's workspace registry/controller and working-directory internals. A `0.4.0` upgrade may require adjustments and is not claimed compatible until declared and tested.
- **Ungrouped sessions without a workspace** use DSH's default Host directory (or the last working directory after unlinking) until linked; the plugin does not invent a workspace folder.
- **Unlinking does not reset the directory.** It intentionally keeps the last folder and updates on the next link.
- **Fewer native workspace checks for moved sessions.** Membership is maintained by this plugin as an overlay over DSH's workspace registry so sessions can move even when their immutable header `cwd` does not match the target workspace. If the plugin is disabled or removed, custom memberships are no longer applied and affected sessions may reappear as ungrouped; `workspace-root/change` events already written to a session remain in its history.
- **No file migration.** Files created before a move remain in their original directory.
- **Context menu on the blank row.** DSH's blank **New session** row has no native context menu; use a session with content.

## Development

Requirements for the test suite: Node.js 22 or newer. The plugin itself has no dependencies.

```sh
npm run check
npm test
```

The repository contains two dependency-free Node test suites:

- `test/host.test.mjs` — workspace membership, working-directory inheritance, override preservation, rollback, fork attachment, restart restoration, and state migration using fake DSH services.
- `test/client.test.mjs` — bundle metadata, locale resources, synthetic ungrouped draft presentation, draft reuse policy, navigation, and context-menu behavior.

The GitHub Actions workflow in `.github/workflows/test.yml` runs the same checks on pushes and pull requests.

## Links

- [Português (Brasil)](README.pt-BR.md)
- [Changelog](CHANGELOG.md)
- [Security policy](SECURITY.md)
- [License (MIT)](LICENSE)
- [Repository](https://github.com/Miguel156/dsh-ungrouped-sessions)
- [Issues](https://github.com/Miguel156/dsh-ungrouped-sessions/issues)

## License

MIT © 2026 Miguel. See [LICENSE](LICENSE).
