# AGENTS.md

Guidance for AI agents maintaining this repository.

## Project layout

- `src/`: the minimum files required for the plugin at runtime:
  - `index.ts`: OpenCode plugin entry point (event subscription and manager wiring)
  - `manager.ts`: shared inhibitor process lifecycle, refcounting, and reload grace period
  - `tracker.ts`: pure active session and background job tracking
  - `inhibitor.ts`: platform-specific sleep-inhibition commands (macOS, Linux, Windows)
  - `service.ts`: active-session discovery through the local OpenCode service registration
  - `version.ts`: `PLUGIN_VERSION`, which must match `version` in `package.json`
  - `update.ts`: cached GitHub release check, version comparison, and update dialog text
  - `rpc.ts`: RPC definition used to expose the cached update status to the TUI part
  - `updater.ts`: downloads the latest release asset and replaces the installed plugin files
  - `tui.ts`: TUI part that offers the update dialog and shows updater toasts
  - `tui-update.ts`: testable confirmation/retry/update orchestration used by the TUI part
- `tests/`: Bun test files (`*.test.ts`).
- `install.sh`: curl installer. Copies from a checkout when run there; otherwise installs the plugin files from the latest GitHub release asset.
- `install.ps1`: PowerShell installer for Windows. Copies from a checkout when run there; otherwise installs the plugin files from the latest GitHub release asset.
- `install.mjs`: npx installer (`npx --yes github:henrygraesberg/opencode-caffeinate`). Copies the `src/` files.
- `docs/`: static homepage served by GitHub Pages from the `main` branch's `/docs` folder.
- Naming: the repository and npm package are `opencode-caffeinate`, but the installed plugin is named `session-caffeinate` (plugin ID in `src/index.ts` and directory under `~/.config/opencode/plugins/`).
- License: MIT (see `LICENSE`).

## Development

```sh
bun install
bun run format
bun run format:check
bun run lint
bun run typecheck
bun test
```

Run all of these before committing. GitHub Actions runs formatting, lint, typecheck, and tests on every push and pull request (`.github/workflows/ci.yml`); these checks do not create releases. Source imports use relative paths with `.ts` extensions (`./manager.ts`; from tests `../src/manager.ts`). Keep platform-specific logic in `src/inhibitor.ts` and keep the platform command builders pure so they can be unit tested.

## Commits and AI attribution

- Use small, focused commits with Conventional Commit subjects (`feat:`, `fix:`, `docs:`, `test:`, `refactor:`, `chore:`).
- Any commit authored or co-authored by an AI must label the AI in a trailer in addition to the human author:

  ```
  Co-authored-by: <Model Name and Version> <ai-attribution-email>
  ```

  Replace `<ai-attribution-email>` with the address the user or repository owner specifies for AI attribution. Use the actual model name and version that contributed. Never omit this trailer for AI-assisted commits.

  In the upstream repository maintained by `henrygraesberg`, the address is `no-reply-ai@graesberg.com`, for example:

  ```
  Co-authored-by: Deepseek v4.1 Flash 1214 <no-reply-ai@graesberg.com>
  ```

  If you are working in a fork or for another maintainer, do not use `no-reply-ai@graesberg.com`; use the address they specify instead, keeping the same trailer format.

## Forking and outside maintenance

The upstream repository is `henrygraesberg/opencode-caffeinate`. Fork maintainers should update the repository slug wherever it is hardcoded:

- `install.sh`: `DEFAULT_RELEASE_URL` and `DEFAULT_RELEASE_API_URL`.
- `install.ps1`: `$DefaultReleaseUrl` and `$DefaultReleaseApiUrl`.
- `install.mjs`: usage comments (the `npx` specifier comes from the user).
- `src/updater.ts`: `RELEASE_ASSET_URL`.
- `README.md`: install, uninstall, and raw script URLs.
- `docs/index.html`: raw script URLs and repository links.
- The release verification URL at the end of this file.

Fork maintainers should also use their own AI attribution email as described above.

## Releases

Every new release must increment the `version` field in `package.json` (semver) and keep `PLUGIN_VERSION` in `src/version.ts` in sync before the release is created. Do not reuse a released version. `tests/version.test.ts` verifies they match.

Release tags are `v<version>` from `package.json` (for example `v0.2.0`). Each GitHub release must include a `session-caffeinate.tar.gz` asset containing these files from `src/` at the archive root: `index.ts`, `inhibitor.ts`, `manager.ts`, `rpc.ts`, `service.ts`, `tracker.ts`, `tui.ts`, `tui-update.ts`, `update.ts`, `updater.ts`, and `version.ts`. `install.sh`, `install.ps1`, and the in-plugin auto-updater (`src/updater.ts`) download the asset from `/releases/latest/download/session-caffeinate.tar.gz`, so keep the asset name and file layout stable. They can be pointed at another URL with `--release-url` or `-ReleaseUrl`, or `OPENCODE_CAFFEINATE_RELEASE_URL`.

Each release description must contain both:

- A concise bullet-point changelog under `## Changes` describing the user-visible changes (not the raw commit history between releases).
- A `## SHA-256` section with the archive hash in a fenced block as `<64-hex>  session-caffeinate.tar.gz`.

`install.sh`, `install.ps1`, and `src/updater.ts` parse that hash from the release description/metadata and refuse to unpack an archive whose SHA-256 does not match. Do not use `--generate-notes` as the release body.

Release steps:

1. Bump `version` in `package.json` and `PLUGIN_VERSION` in `src/version.ts` and commit the change.
2. Run `bun run format:check`, `bun run lint`, `bun run typecheck`, and `bun test`.
3. Build the release asset:

   ```sh
   tar -czf session-caffeinate.tar.gz -C src index.ts inhibitor.ts manager.ts rpc.ts service.ts tracker.ts tui.ts tui-update.ts update.ts updater.ts version.ts
   ```

4. Compute the SHA-256 hash (`shasum -a 256 session-caffeinate.tar.gz` on macOS or `sha256sum session-caffeinate.tar.gz` on Linux).
5. Write `release-notes.md` with a `## Changes` bullet list and a `## SHA-256` fenced block, for example:

   ```markdown
   ## Changes

   - Short summary of a user-visible change.

   ## SHA-256

   ```
   <64-hex-hash>  session-caffeinate.tar.gz
   ```
   ```

6. Tag and push:

   ```sh
   git tag v<version>
   git push origin main --tags
   ```

7. Create the GitHub release with the asset and release notes file:

   ```sh
   gh release create v<version> session-caffeinate.tar.gz --title "v<version>" --notes-file release-notes.md
   ```

8. Verify the asset is reachable and its hash matches the release description:

   ```sh
   curl -fsSL https://github.com/henrygraesberg/opencode-caffeinate/releases/latest/download/session-caffeinate.tar.gz | shasum -a 256
   gh release view v<version> --json body
   ```
