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

The plugin is discovered automatically from `~/.config/opencode/plugins/`. Copy `index.ts`, `manager.ts`, and `tracker.ts` into `~/.config/opencode/plugins/opencode-caffeinate/`, or symlink this checkout:

```sh
ln -s ~/Documents/code/vibecoding/opencode-caffeinate ~/.config/opencode/plugins/opencode-caffeinate
```

Config changes apply live. The plugin exposes no tools or commands; it only manages `caffeinate`.

## Requirements

- macOS (`/usr/bin/caffeinate`)
- OpenCode V2

## Notes

- `-s` only applies on AC power. Closing the lid or sleeping manually still sleeps the machine.
- The plugin is a no-op on non-macOS systems because `/usr/bin/caffeinate` does not exist there; the spawn error is logged.

## Development

```sh
bun install
bun test
bun run typecheck
```
