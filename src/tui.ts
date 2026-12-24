import { Plugin } from "@opencode/plugin/tui"
import { UpdateRpc } from "./rpc.ts"
import { notifyUpdateIfAvailable } from "./tui-update.ts"

export default Plugin.define({
  id: "session-caffeinate.tui",
  async setup(context) {
    const rpc = context.client.rpc(UpdateRpc)
    const location = context.location ?? context.data.location.default()
    void notifyUpdateIfAvailable({
      rpc,
      location,
      alert: (title, message) => context.ui.dialog.alert({ title, message }),
    }).catch(() => {})
  },
})
