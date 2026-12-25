# Install the session-caffeinate OpenCode plugin for the current user.
#
# From a repository checkout this copies the src files into the OpenCode
# plugins directory. Run on its own, for example after downloading it with
# Invoke-WebRequest, to install the plugin files from the latest GitHub
# release.
#
# Usage:
#   .\install.ps1              install the plugin into the OpenCode config directory
#   .\install.ps1 -Uninstall   remove the installed plugin
#   .\install.ps1 -Help        show this help
#
# Environment:
#   OPENCODE_CONFIG_DIR              OpenCode config directory
#                                    (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)
#   OPENCODE_CAFFEINATE_RELEASE_URL  Release asset URL used when not run from a checkout

[CmdletBinding()]
param(
    [switch]$Uninstall,
    [Alias("h")]
    [switch]$Help,
    [string]$ReleaseUrl = $env:OPENCODE_CAFFEINATE_RELEASE_URL
)

$ErrorActionPreference = "Stop"

$PluginId = "session-caffeinate"
$PluginFiles = @(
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
    "version.ts"
)
$DefaultReleaseUrl = "https://github.com/henrygraesberg/opencode-caffeinate/releases/latest/download/session-caffeinate.tar.gz"
if ([string]::IsNullOrWhiteSpace($ReleaseUrl)) {
    $ReleaseUrl = $DefaultReleaseUrl
}

$HomeDir = if ($env:USERPROFILE) { $env:USERPROFILE } elseif ($env:HOME) { $env:HOME } else { [Environment]::GetFolderPath("UserProfile") }
$ConfigBase = if ($env:XDG_CONFIG_HOME) { $env:XDG_CONFIG_HOME } else { Join-Path $HomeDir ".config" }
$ConfigDir = if ($env:OPENCODE_CONFIG_DIR) { $env:OPENCODE_CONFIG_DIR } else { Join-Path $ConfigBase "opencode" }
$PluginsDir = Join-Path $ConfigDir "plugins"
$Target = Join-Path $PluginsDir $PluginId

function Show-Usage {
    Write-Output @"
Install, update, or remove the session-caffeinate OpenCode plugin.

Usage:
  .\install.ps1              install the plugin into the OpenCode config directory
  .\install.ps1 -Uninstall   remove the installed plugin
  .\install.ps1 -Help        show this help

Run from a checkout to copy its src files. Run on its own, for example
after downloading it with Invoke-WebRequest, to install the plugin files
from the latest GitHub release.

Options:
  -Uninstall           Remove the installed plugin
  -ReleaseUrl <url>    Release asset to download when not run from a checkout
                       (default: $DefaultReleaseUrl)
  -Help                Show this help

Environment:
  OPENCODE_CONFIG_DIR              Override the OpenCode config directory
                                   (default: `$HOME/.config/opencode, or
                                   `$XDG_CONFIG_HOME/opencode when set)
  OPENCODE_CAFFEINATE_RELEASE_URL  Same as -ReleaseUrl
"@
}

function Get-MissingPluginFiles {
    param([string]$Directory)

    $Missing = @()
    foreach ($File in $PluginFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $Directory $File) -PathType Leaf)) {
            $Missing += $File
        }
    }
    return $Missing
}

if ($Help) {
    Show-Usage
    return
}

if ($Uninstall) {
    if (Test-Path -LiteralPath $Target) {
        Remove-Item -LiteralPath $Target -Recurse -Force
        Write-Output "Removed $Target"
    } else {
        Write-Output "Nothing to remove at $Target"
    }
    return
}

$SourceDir = $null
if ($PSScriptRoot) {
    $CheckoutSrc = Join-Path $PSScriptRoot "src"
    $MissingCheckoutFiles = @(Get-MissingPluginFiles -Directory $CheckoutSrc)
    if ($MissingCheckoutFiles.Count -eq 0) {
        $SourceDir = $CheckoutSrc
    }
}

$TempDir = $null
try {
    if (-not $SourceDir) {
        $TarCommand = Get-Command tar -CommandType Application -ErrorAction SilentlyContinue
        if (-not $TarCommand) {
            throw "tar is required to unpack the release archive"
        }

        $TempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("opencode-caffeinate-" + [Guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Path $TempDir -Force | Out-Null
        $Archive = Join-Path $TempDir "session-caffeinate.tar.gz"
        $ExtractDir = Join-Path $TempDir "extracted"
        New-Item -ItemType Directory -Path $ExtractDir -Force | Out-Null

        Write-Output "Downloading $ReleaseUrl"
        if ($PSVersionTable.PSVersion.Major -lt 6) {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            Invoke-WebRequest -Uri $ReleaseUrl -OutFile $Archive -UseBasicParsing
        } else {
            Invoke-WebRequest -Uri $ReleaseUrl -OutFile $Archive
        }

        & $TarCommand.Source -xzf $Archive -C $ExtractDir
        if ($LASTEXITCODE -ne 0) {
            throw "failed to extract the release archive from $ReleaseUrl"
        }

        $MissingReleaseFiles = @(Get-MissingPluginFiles -Directory $ExtractDir)
        if ($MissingReleaseFiles.Count -gt 0) {
            throw "$ReleaseUrl does not contain $($MissingReleaseFiles -join ', ')"
        }
        $SourceDir = $ExtractDir
    }

    New-Item -ItemType Directory -Path $PluginsDir -Force | Out-Null
    if (Test-Path -LiteralPath $Target) {
        Remove-Item -LiteralPath $Target -Recurse -Force
    }
    New-Item -ItemType Directory -Path $Target -Force | Out-Null

    foreach ($File in $PluginFiles) {
        Copy-Item -LiteralPath (Join-Path $SourceDir $File) -Destination (Join-Path $Target $File) -Force
    }

    Write-Output "Installed $Target"
    Write-Output "OpenCode discovers plugins in $PluginsDir automatically. Check with: opencode plugin list"
} finally {
    if ($TempDir -and (Test-Path -LiteralPath $TempDir)) {
        Remove-Item -LiteralPath $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
