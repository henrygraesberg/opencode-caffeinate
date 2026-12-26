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
# Release downloads are verified against the SHA-256 hash in the GitHub release
# notes before unpacking.
#
# Environment:
#   OPENCODE_CONFIG_DIR                  OpenCode config directory
#                                        (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)
#   OPENCODE_CAFFEINATE_RELEASE_URL      Release asset URL used when not run from a checkout
#   OPENCODE_CAFFEINATE_RELEASE_API_URL  Release metadata URL that contains the SHA-256 hash
#   OPENCODE_CAFFEINATE_SHA256           Explicit SHA-256 hash (overrides the metadata URL)

[CmdletBinding()]
param(
    [switch]$Uninstall,
    [Alias("h")]
    [switch]$Help,
    [string]$ReleaseUrl = $env:OPENCODE_CAFFEINATE_RELEASE_URL,
    [string]$ReleaseApiUrl = $env:OPENCODE_CAFFEINATE_RELEASE_API_URL,
    [string]$Sha256 = $env:OPENCODE_CAFFEINATE_SHA256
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
$DefaultReleaseApiUrl = "https://api.github.com/repos/henrygraesberg/opencode-caffeinate/releases/latest"
if ([string]::IsNullOrWhiteSpace($ReleaseUrl)) {
    $ReleaseUrl = $DefaultReleaseUrl
}
if ([string]::IsNullOrWhiteSpace($ReleaseApiUrl)) {
    $ReleaseApiUrl = $DefaultReleaseApiUrl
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
  -Uninstall                Remove the installed plugin
  -ReleaseUrl <url>         Release asset to download when not run from a checkout
                            (default: $DefaultReleaseUrl)
  -ReleaseApiUrl <url>      Release metadata URL containing the SHA-256 hash
                            (default: $DefaultReleaseApiUrl)
  -Sha256 <hash>            Explicit expected SHA-256 hash (skips release metadata lookup)
  -Help                     Show this help

Release downloads are verified against the SHA-256 hash in the release notes
before unpacking.

Environment:
  OPENCODE_CONFIG_DIR                  Override the OpenCode config directory
                                       (default: `$HOME/.config/opencode, or
                                       `$XDG_CONFIG_HOME/opencode when set)
  OPENCODE_CAFFEINATE_RELEASE_URL      Same as -ReleaseUrl
  OPENCODE_CAFFEINATE_RELEASE_API_URL  Same as -ReleaseApiUrl
  OPENCODE_CAFFEINATE_SHA256           Same as -Sha256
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

        if ($PSVersionTable.PSVersion.Major -lt 6) {
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        }

        Write-Output "Downloading $ReleaseUrl"
        if ($PSVersionTable.PSVersion.Major -lt 6) {
            Invoke-WebRequest -Uri $ReleaseUrl -OutFile $Archive -UseBasicParsing
        } else {
            Invoke-WebRequest -Uri $ReleaseUrl -OutFile $Archive
        }

        if ([string]::IsNullOrWhiteSpace($Sha256)) {
            Write-Output "Fetching release checksum"
            $ReleaseHeaders = @{
                Accept = "application/vnd.github+json"
                "User-Agent" = "opencode-caffeinate"
            }
            $Release = Invoke-RestMethod -Uri $ReleaseApiUrl -Headers $ReleaseHeaders
            $HashMatch = [regex]::Match([string]$Release.body, '([0-9a-fA-F]{64})\s+session-caffeinate\.tar\.gz')
            if (-not $HashMatch.Success) {
                throw "$ReleaseApiUrl does not include a SHA-256 hash for session-caffeinate.tar.gz"
            }
            $Sha256 = $HashMatch.Groups[1].Value
        }
        $Sha256 = $Sha256.Trim().ToLowerInvariant()
        if ($Sha256 -notmatch '^[0-9a-f]{64}$') {
            throw "invalid SHA-256 hash: $Sha256"
        }
        $ActualSha256 = (Get-FileHash -LiteralPath $Archive -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($ActualSha256 -ne $Sha256) {
            throw "SHA-256 mismatch for ${ReleaseUrl}: expected $Sha256, got $ActualSha256"
        }
        Write-Output "Verified SHA-256 $ActualSha256"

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
