import path from "node:path"
import { fileURLToPath } from "node:url"
import { Plugin } from "@opencode/plugin/tui"
import { UpdateRpc } from "./rpc.ts"
import { offerUpdate } from "./tui-update.ts"
import { applyUpdate } from "./updater.ts"

const INSTALL_DIR = path.dirname(fileURLToPath(import.meta.url))

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default Plugin.define({
  id: "session-caffeinate.tui",
  async setup(context) {
    const rpc = context.client.rpc(UpdateRpc)
    const location = context.location ?? context.data.location.default()
    void offerUpdate({
      rpc,
      location,
      confirm: (title, message) =>
        context.ui.dialog.confirm({
          title,
          message,
          label: { confirm: "Update now", cancel: "Later" },
        }),
      update: async (update) => {
        context.ui.toast.show({
          title: "session-caffeinate",
          message: `Updating to v${update.latest}...`,
          variant: "info",
        })
        if (!update.sha256) throw new Error("release notes do not include a SHA-256 hash for session-caffeinate.tar.gz")
        const result = await applyUpdate({
          expectedVersion: update.latest,
          expectedSha256: update.sha256,
          installDir: INSTALL_DIR,
        })
        context.ui.toast.show({
          title: "session-caffeinate",
          message: `Updated to v${result.version}. Reloading plugin files.`,
          variant: "success",
        })
      },
      onUpdateError: (error) => {
        context.ui.toast.show({
          title: "session-caffeinate",
          message: `Update failed: ${errorMessage(error)}`,
          variant: "error",
          duration: 8000,
        })
      },
    }).catch(() => {})
  },
})
