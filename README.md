# opencode-caffeinate

OpenCode plugin that runs macOS `caffeinate` while OpenCode sessions are working and stops it when all work is finished.

## Behavior

- Starts `/usr/bin/caffeinate` when a session starts executing a task (`session.execution.started`), including subagent sessions.
- Keeps running while background jobs are still running (`experimental.job.updated` with status `running`), such as background shells, subagents, and image or video jobs.
- Stops about 1.5 seconds after the last session execution and background job finish.
- Runs one `caffeinate` per OpenCode server process, shared by all locations.
- Uses `caffeinate -i -m -s -w <server pid>`: prevents idle system sleep, disk idle sleep, and system sleep on AC power. Display sleep is not blocked (`-d` is not passed).
- `-w` ties the assertion to the server process, so the assertion is released automatically if OpenCode exits without running cleanup.
- Plugin reloads keep the running `caffeinate`, tracked state, and the old event stream alive briefly (1.5 second grace period) so no events are lost while the replacement instance connects.

## Install

Run the installer from a checkout:

```sh
./install.sh              # copy the plugin into the OpenCode config directory
./install.sh --link       # symlink this checkout instead (for development)
./install.sh --uninstall  # remove the plugin
```

The plugin is installed to `~/.config/opencode/plugins/opencode-caffeinate/` (override the config directory with `OPENCODE_CONFIG_DIR`). OpenCode discovers plugins in that directory automatically and applies the change live. The plugin exposes no tools or commands; it only manages `caffeinate`.

To install manually, copy or symlink `index.ts`, `manager.ts`, and `tracker.ts` into `~/.config/opencode/plugins/opencode-caffeinate/`.

## Share

This is a standard OpenCode plugin package, so once the repository is pushed you can install it with OpenCode's plugin CLI:

```sh
opencode plugin add github:<user>/opencode-caffeinate
```

Or share the repository and let others run `./install.sh` after cloning.

## Requirements

- macOS (`/usr/bin/caffeinate`)
- OpenCode V2
- POSIX shell for the installer

## Notes

- `-s` only applies on AC power. Closing the lid or sleeping manually still sleeps the machine.
- The plugin is a no-op on non-macOS systems because `/usr/bin/caffeinate` does not exist there; the spawn error is logged.

## Development

```sh
bun install
bun test
bun run typecheck
```
