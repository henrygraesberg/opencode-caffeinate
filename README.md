# opencode-caffeinate

OpenCode plugin that keeps your computer awake while OpenCode sessions are working and stops once all work is finished. Works on macOS, Linux, and Windows. When installed, the plugin is called `session-caffeinate`.

## Install

### npx (recommended)

Requires Node.js; no git needed. Copies the plugin files into the global OpenCode plugins directory:

```sh
npx --yes github:henrygraesberg/opencode-caffeinate
```

### PowerShell (Windows)

Windows PowerShell and `tar` (included with Windows 10 version 1803 and later). Downloads the PowerShell installer with `Invoke-WebRequest` and runs it; it installs the plugin files from the latest GitHub release:

```powershell
Invoke-WebRequest -Uri https://raw.githubusercontent.com/henrygraesberg/opencode-caffeinate/main/install.ps1 -OutFile install.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

`Invoke-WebRequest` can be shortened to `iwr`. If you prefer a one-liner, `Invoke-RestMethod` (alias `irm`) can pipe the script to `Invoke-Expression` (alias `iex`):

```powershell
Invoke-RestMethod https://raw.githubusercontent.com/henrygraesberg/opencode-caffeinate/main/install.ps1 | Invoke-Expression
```

### curl

macOS, Linux, and Windows through Git Bash, MSYS, Cygwin, or WSL. Downloads the plugin files from the latest GitHub release into the global OpenCode plugins directory (requires a POSIX shell, `curl` or `wget`, and `tar`):

```sh
curl -fsSL https://raw.githubusercontent.com/henrygraesberg/opencode-caffeinate/main/install.sh | sh
```

Windows also ships `curl.exe`, but `install.sh` needs a POSIX `sh` as well. On native Windows PowerShell, use the PowerShell installer above.

### Uninstall

```sh
npx --yes github:henrygraesberg/opencode-caffeinate --uninstall
curl -fsSL https://raw.githubusercontent.com/henrygraesberg/opencode-caffeinate/main/install.sh | sh -s -- --uninstall
```

With the PowerShell installer downloaded in the current directory:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Uninstall
```

### From a checkout

```sh
./install.sh              # copy the plugin into the OpenCode config directory
./install.sh --link       # symlink this checkout's src directory (for development)
./install.sh --uninstall  # remove the plugin
```

On Windows PowerShell:

```powershell
.\install.ps1              # copy the plugin into the OpenCode config directory
.\install.ps1 -Uninstall   # remove the plugin
```

If script execution is blocked by your execution policy, run the script with `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1` (and add `-Uninstall` to remove the plugin).

### With OpenCode's plugin CLI

You can also install the repository as a package plugin:

```sh
opencode plugin add github:<user>/opencode-caffeinate
```

All installers put the plugin in `~/.config/opencode/plugins/session-caffeinate/` (override the config directory with `OPENCODE_CONFIG_DIR`). OpenCode discovers plugins in that directory automatically and applies changes live. The plugin exposes no tools or commands; it only manages the sleep inhibitor.

`install.sh` copies the `src/` files from a checkout when run there. When run on its own (piped from curl), it downloads `session-caffeinate.tar.gz` from the latest GitHub release and extracts the plugin files into the plugins directory; use `--release-url <url>` or `OPENCODE_CAFFEINATE_RELEASE_URL` to use a different release asset URL. `install.ps1` is the PowerShell equivalent: it copies `src/` from a checkout when run there, otherwise downloads the same release asset; use `-ReleaseUrl <url>` or `OPENCODE_CAFFEINATE_RELEASE_URL` to override the asset URL. `install.sh`, `install.ps1`, and the in-plugin auto-updater verify the release archive's SHA-256 hash from the GitHub release notes before unpacking it; for custom release URLs pass `--sha256 <hash>` / `-Sha256 <hash>` (or `OPENCODE_CAFFEINATE_SHA256`) or point `--release-api-url` / `-ReleaseApiUrl` (or `OPENCODE_CAFFEINATE_RELEASE_API_URL`) at matching release metadata. `install.mjs` backs the npx command and only needs Node.js.

## Behavior

- Starts a platform sleep inhibitor when a session starts executing a task (`session.execution.started`), including subagent sessions.
- Keeps running while background jobs are still running (`experimental.job.updated` with status `running`), such as background shells, subagents, and image or video jobs.
- Stops about 1.5 seconds after the last session execution and background job finish.
- Runs one inhibitor per OpenCode server process, shared by all locations.
- Reconciles against OpenCode's active session list when loaded and every 15 seconds, so a plugin reload or an install during an already-running task starts protection immediately.
- Once per OpenCode server process, checks GitHub for a newer release. If one exists, the TUI shows an update dialog when it starts; choosing **Update now** downloads the latest `session-caffeinate.tar.gz` release asset, verifies its SHA-256 hash from the release notes, and replaces the installed plugin files in place. No update requests are made on a schedule or per task; to check again, restart the OpenCode server (for example after updating OpenCode).
- Does not block display sleep on any platform.
- Ties the inhibitor to the OpenCode server process, so the request is released if OpenCode exits without running cleanup.
- Plugin reloads keep the running inhibitor, tracked state, and the old event stream alive briefly (1.5 second grace period) so no events are lost while the replacement instance connects.

### Platforms

| Platform | Helper | Effect |
| --- | --- | --- |
| macOS | `/usr/bin/caffeinate -i -m -s -w <server pid>` | Prevents idle system sleep, disk idle sleep, and system sleep on AC power |
| Linux | `systemd-inhibit --what=idle:sleep --who=opencode --why="OpenCode session is running" --mode=block sh -c 'while kill -0 <server pid> 2>/dev/null; do sleep 5; done'` | Blocks logind idle and sleep while the loop runs |
| Windows | Hidden `powershell.exe` helper calling `SetThreadExecutionState(0x80000001)` (`ES_CONTINUOUS` + `ES_SYSTEM_REQUIRED`) and waiting on the server pid | Keeps the system awake while the PowerShell thread lives |

## Requirements

- macOS: `/usr/bin/caffeinate` (built in)
- Linux: `systemd-inhibit` (systemd/logind)
- Windows: Windows PowerShell (`powershell.exe`, built in)
- OpenCode V2
- Installers: POSIX shell, `curl` or `wget`, and `tar` for `install.sh`; Windows PowerShell and `tar` for `install.ps1`; Node.js for npx

## Notes

- On macOS, `-s` only applies on AC power. Closing the lid or sleeping manually still sleeps the machine.
- On Linux, systems without systemd/logind are not inhibited; the spawn error is logged.
- On unsupported platforms, the spawn error is logged and the plugin does nothing.
- If the helper cannot start for any reason, the error is logged and the plugin continues without sleep inhibition.

## Development

```sh
bun install
bun run format
bun run format:check
bun run lint
bun run typecheck
bun test
```

See [AGENTS.md](AGENTS.md) for commit attribution and release steps.

## License

MIT. See [LICENSE](LICENSE).
