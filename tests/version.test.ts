import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { PLUGIN_VERSION } from "../src/version.ts"

test("PLUGIN_VERSION matches package.json version", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    version: string
  }
  expect(PLUGIN_VERSION).toBe(pkg.version)
})
