import { describe, expect, test } from "bun:test"
import { encodePowerShellCommand, inhibitorCommand, spawnInhibitor } from "../src/inhibitor.ts"

describe("inhibitorCommand", () => {
  test("uses caffeinate on macOS, tied to the server pid", () => {
    expect(inhibitorCommand("darwin", 4242)).toEqual({
      command: "/usr/bin/caffeinate",
      args: ["-i", "-m", "-s", "-w", "4242"],
    })
  })

  test("uses systemd-inhibit on Linux, watching the server pid", () => {
    expect(inhibitorCommand("linux", 4242)).toEqual({
      command: "systemd-inhibit",
      args: [
        "--what=idle:sleep",
        "--who=opencode",
        "--why=OpenCode session is running",
        "--mode=block",
        "sh",
        "-c",
        "while kill -0 4242 2>/dev/null; do sleep 5; done",
      ],
    })
  })

  test("uses a hidden PowerShell helper with SetThreadExecutionState on Windows", () => {
    const command = inhibitorCommand("win32", 4242)
    expect(command?.command).toBe("powershell.exe")
    expect(command?.windowsHide).toBe(true)
    expect(command?.args.slice(0, 6)).toEqual([
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-EncodedCommand",
    ])
    expect(command?.args).toHaveLength(7)

    const script = Buffer.from(command?.args[6] ?? "", "base64").toString("utf16le")
    expect(script).toContain('DllImport("kernel32.dll")')
    expect(script).toContain("SetThreadExecutionState")
    expect(script).toContain("SetThreadExecutionState(2147483649)")
    expect(script).toContain("Wait-Process -Id 4242")
  })

  test("encodes PowerShell commands as UTF-16LE base64", () => {
    const script = "Write-Output 'ok'"
    expect(Buffer.from(encodePowerShellCommand(script), "base64").toString("utf16le")).toBe(script)
  })

  test("returns undefined for unsupported platforms", () => {
    expect(inhibitorCommand("freebsd", 4242)).toBeUndefined()
  })
})

describe("spawnInhibitor", () => {
  test("throws for unsupported platforms", () => {
    expect(() => spawnInhibitor("freebsd", 4242)).toThrow(/not supported/)
  })
})
