#!/usr/bin/env node
// Install the session-caffeinate OpenCode plugin from an npm-style package
// without cloning the repository:
//
//   npx --yes github:henrygraesberg/opencode-caffeinate
//   npx --yes github:henrygraesberg/opencode-caffeinate --uninstall
//
// Environment:
//   OPENCODE_CONFIG_DIR  Override the OpenCode config directory
//                        (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)

import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const PLUGIN_ID = "session-caffeinate"
const PLUGIN_FILES = [
  "index.ts",
  "inhibitor.ts",
  "manager.ts",
  "rpc.ts",
  "service.ts",
  "tracker.ts",
  "tui.ts",
  "tui-update.ts",
  "update.ts",
  "updater.ts",
  "version.ts",
]
const SOURCE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "src")
const CONFIG_DIR =
  process.env.OPENCODE_CONFIG_DIR ||
  path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode")
const PLUGINS_DIR = path.join(CONFIG_DIR, "plugins")
const TARGET = path.join(PLUGINS_DIR, PLUGIN_ID)

function usage() {
  console.log(`Install or remove the session-caffeinate OpenCode plugin.

Usage:
  opencode-caffeinate              copy the plugin into the OpenCode config directory
  opencode-caffeinate --uninstall  remove the installed plugin
  opencode-caffeinate --help       show this help

Environment:
  OPENCODE_CONFIG_DIR  Override the OpenCode config directory
                       (default: \${XDG_CONFIG_HOME:-$HOME/.config}/opencode)`)
}

let uninstall = false
for (const arg of process.argv.slice(2)) {
  if (arg === "--uninstall") {
    uninstall = true
  } else if (arg === "-h" || arg === "--help") {
    usage()
    process.exit(0)
  } else {
    console.error(`opencode-caffeinate: unknown argument: ${arg}`)
    usage()
    process.exit(1)
  }
}

if (uninstall) {
  if (existsSync(TARGET)) {
    rmSync(TARGET, { recursive: true, force: true })
    console.log(`Removed ${TARGET}`)
  } else {
    console.log(`Nothing to remove at ${TARGET}`)
  }
  process.exit(0)
}

for (const file of PLUGIN_FILES) {
  if (!existsSync(path.join(SOURCE_DIR, file))) {
    console.error(`opencode-caffeinate: missing ${file} in ${SOURCE_DIR}`)
    process.exit(1)
  }
}

mkdirSync(PLUGINS_DIR, { recursive: true })
rmSync(TARGET, { recursive: true, force: true })
mkdirSync(TARGET, { recursive: true })
for (const file of PLUGIN_FILES) {
  copyFileSync(path.join(SOURCE_DIR, file), path.join(TARGET, file))
}

console.log(`Installed ${TARGET}`)
console.log(`OpenCode discovers plugins in ${PLUGINS_DIR} automatically. Check with: opencode plugin list`)
