// Platform-specific sleep inhibition. Each supported platform runs one
// long-lived helper process that holds the sleep-blocking request while the
// manager keeps the process alive.

import { spawn } from "node:child_process"

export interface InhibitorChild {
  kill(signal?: NodeJS.Signals | number): unknown
  unref?(): void
  once?(event: "exit" | "error", listener: (...args: unknown[]) => void): unknown
}

export interface InhibitorCommand {
  command: string
  args: string[]
  windowsHide?: boolean
}

// ES_CONTINUOUS (0x80000000) | ES_SYSTEM_REQUIRED (0x1): keep the system awake
// until the calling thread exits, without keeping the display on.
const ES_CONTINUOUS_AND_SYSTEM_REQUIRED = 2147483649

export function encodePowerShellCommand(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64")
}

export function inhibitorCommand(platform: NodeJS.Platform, serverPid: number): InhibitorCommand | undefined {
  switch (platform) {
    case "darwin":
      // -i: prevent idle system sleep, -m: prevent disk idle sleep, -s: prevent
      // system sleep while on AC power. Display sleep is left alone (-d not set).
      // -w ties the assertion to the OpenCode server process.
      return {
        command: "/usr/bin/caffeinate",
        args: ["-i", "-m", "-s", "-w", String(serverPid)],
      }
    case "linux":
      // systemd-inhibit holds the lock while its command runs, releases it when
      // the command exits, and signals the command when systemd-inhibit exits.
      // The shell loop ends shortly after the OpenCode server exits so a crashed
      // server does not leak the lock.
      return {
        command: "systemd-inhibit",
        args: [
          "--what=idle:sleep",
          "--who=opencode",
          "--why=OpenCode session is running",
          "--mode=block",
          "sh",
          "-c",
          `while kill -0 ${serverPid} 2>/dev/null; do sleep 5; done`,
        ],
      }
    case "win32": {
      // A hidden PowerShell helper holds a SetThreadExecutionState request for
      // as long as its thread lives and waits for the OpenCode server process.
      // Windows clears the request automatically when the helper exits.
      const script = [
        `Add-Type -Namespace OpenCode -Name Sleep -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'`,
        `[OpenCode.Sleep]::SetThreadExecutionState(${ES_CONTINUOUS_AND_SYSTEM_REQUIRED}) | Out-Null`,
        `Wait-Process -Id ${serverPid} -ErrorAction SilentlyContinue`,
      ].join("; ")
      return {
        command: "powershell.exe",
        args: [
          "-NoLogo",
          "-NoProfile",
          "-NonInteractive",
          "-WindowStyle",
          "Hidden",
          "-EncodedCommand",
          encodePowerShellCommand(script),
        ],
        windowsHide: true,
      }
    }
    default:
      return undefined
  }
}

export function spawnInhibitor(
  platform: NodeJS.Platform = process.platform,
  serverPid: number = process.pid,
): InhibitorChild {
  const spec = inhibitorCommand(platform, serverPid)
  if (!spec) throw new Error(`session-caffeinate: sleep inhibition is not supported on platform "${platform}"`)
  return spawn(spec.command, spec.args, {
    stdio: "ignore",
    windowsHide: spec.windowsHide ?? false,
  })
}
