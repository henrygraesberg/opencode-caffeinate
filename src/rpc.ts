import { Rpc } from "@opencode/plugin/rpc"

export const UpdateRpc = Rpc.define({
  id: "session-caffeinate",
  methods: {
    status: {
      input: { type: "object", additionalProperties: false },
      output: {
        type: "object",
        properties: {
          available: { type: "boolean" },
          current: { type: "string" },
          latest: { type: "string" },
          releaseUrl: { type: "string" },
          sha256: { type: "string" },
        },
        required: ["available", "current"],
        additionalProperties: false,
      },
    },
  },
  events: {},
})
