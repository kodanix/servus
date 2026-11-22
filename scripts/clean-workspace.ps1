#requires -Version 5.1
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'Medium')]
param(
    [switch]$Apply,
    [switch]$IncludePersonalData
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Assert-WorkspacePath {
    param([string]$Root, [string]$Path)

    $rootPath = [IO.Path]::GetFullPath($Root).TrimEnd('\', '/')
    $candidate = [IO.Path]::GetFullPath($Path).TrimEnd('\', '/')
    if (-not $candidate.StartsWith($rootPath + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw "Target is outside the workspace: $candidate"
    }
    $ancestor = $candidate
    while ($true) {
        if (Test-Path -LiteralPath $ancestor) {
            $item = Get-Item -LiteralPath $ancestor -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
                throw "Linked path requires manual review: $ancestor"
            }
        }
        if ($ancestor -eq $rootPath) { break }
        $ancestor = Split-Path -Parent $ancestor
        if (-not $ancestor) { throw 'Could not verify the workspace boundary.' }
    }
    return $candidate
}

function Get-TreeSize {
    param([string]$Root, [string]$Path)

    $target = Assert-WorkspacePath -Root $Root -Path $Path
    $pending = New-Object 'System.Collections.Generic.Stack[string]'
    $pending.Push($target)
    [long]$bytes = 0
    [long]$files = 0
    while ($pending.Count -gt 0) {
        $item = Get-Item -LiteralPath $pending.Pop() -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Linked content requires manual review: $($item.FullName)"
        }
        if ($item.PSIsContainer) {
            foreach ($child in (Get-ChildItem -LiteralPath $item.FullName -Force)) {
                $pending.Push($child.FullName)
            }
        } else {
            $bytes += $item.Length
            $files++
        }
    }
    return [pscustomobject]@{ Bytes = $bytes; Files = $files }
}

function Get-CleanupTargets {
    param([string]$Root, [switch]$PersonalData)

    foreach ($marker in @('pyproject.toml', 'src/servus/__init__.py', 'frontend/package.json', 'desktop/package.json')) {
        $path = Assert-WorkspacePath -Root $Root -Path (Join-Path $Root $marker)
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw 'Run this script from an intact Servus source checkout.'
        }
    }
    $targets = New-Object 'System.Collections.Generic.List[object]'
    $generated = @(
        'CHANGELOG.md', 'CLEANUP-EXCEPTIONS.md', 'CLEANUP-REPORT.md', 'RELEASE-REVIEW.md',
        'plans', 'docs/plans', 'docs/LOCAL-STATUS.md',
        'artifacts', '.playwright-mcp', '.pytest_cache', '.ruff_cache', '.mypy_cache',
        'frontend/test-results', 'frontend/playwright-report', 'frontend/tsconfig.tsbuildinfo',
        'frontend/dist', 'dist/Servus-source.zip', 'desktop/runtime', 'desktop/resources',
        'desktop/out/.icon-ico', 'desktop/out/win-unpacked', 'desktop/out/linux-unpacked',
        'desktop/out/builder-debug.yml', 'desktop/out/builder-effective-config.yaml',
        'desktop/out/clean-release/.icon-ico', 'desktop/out/clean-release/win-unpacked',
        'desktop/out/clean-release/linux-unpacked', 'desktop/out/clean-release/builder-debug.yml',
        'desktop/out/clean-release/builder-effective-config.yaml'
    )
    foreach ($relative in $generated) {
        $targets.Add([pscustomobject]@{ Path = (Join-Path $Root $relative); Kind = 'Generated' })
    }

    $dist = Assert-WorkspacePath -Root $Root -Path (Join-Path $Root 'dist')
    if (Test-Path -LiteralPath $dist -PathType Container) {
        foreach ($archive in (Get-ChildItem -LiteralPath $dist -File -Filter 'Servus-*-source.zip' -Force)) {
            $targets.Add([pscustomobject]@{ Path = $archive.FullName; Kind = 'Source archive' })
        }
    }

    # Keep unique current installers; remove old packages or byte-identical copies.
    $out = Assert-WorkspacePath -Root $Root -Path (Join-Path $Root 'desktop/out')
    if (Test-Path -LiteralPath $out -PathType Container) {
        $release = Assert-WorkspacePath -Root $Root -Path (Join-Path $out 'clean-release')
        $version = (Get-Content -LiteralPath (Join-Path $Root 'desktop/package.json') -Raw | ConvertFrom-Json).version
        if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Review prerelease package cleanup manually.' }
        $currentVersion = [version]$version
        foreach ($item in (Get-ChildItem -LiteralPath $out -File -Force)) {
            $oldPackage = $item.Name -match '^Servus-(\d+\.\d+\.\d+)-(?:win|linux)-x64\.(?:exe|deb|AppImage)(?:\.blockmap)?$'
            if (-not $oldPackage) { continue }
            $packageVersion = [version]$Matches[1]
            $duplicate = Join-Path $release $item.Name
            if ($packageVersion -lt $currentVersion) {
                $targets.Add([pscustomobject]@{ Path = $item.FullName; Kind = 'Old installer' })
            } elseif (Test-Path -LiteralPath $duplicate -PathType Leaf) {
                $null = Assert-WorkspacePath -Root $Root -Path $duplicate
                if ((Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash -eq
                    (Get-FileHash -LiteralPath $duplicate -Algorithm SHA256).Hash) {
                    $targets.Add([pscustomobject]@{ Path = $item.FullName; Kind = 'Duplicate installer' })
                }
            }
        }
    }

    foreach ($source in @('src', 'scripts', 'tests', 'desktop/build', 'desktop/tests')) {
        $start = Assert-WorkspacePath -Root $Root -Path (Join-Path $Root $source)
        if (-not (Test-Path -LiteralPath $start -PathType Container)) { continue }
        $pending = New-Object 'System.Collections.Generic.Stack[string]'
        $pending.Push($start)
        while ($pending.Count -gt 0) {
            foreach ($directory in (Get-ChildItem -LiteralPath $pending.Pop() -Directory -Force)) {
                if ($directory.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
                if ($directory.Name -in @('__pycache__', '.pytest_cache', '.ruff_cache', '.mypy_cache')) {
                    $targets.Add([pscustomobject]@{ Path = $directory.FullName; Kind = 'Cache' })
                } elseif ($directory.Name -notin @('node_modules', '.venv', '.git', 'web')) {
                    $pending.Push($directory.FullName)
                }
            }
        }
    }

    if ($PersonalData) {
        $data = Assert-WorkspacePath -Root $Root -Path (Join-Path $Root 'data')
        if (Test-Path -LiteralPath $data -PathType Container) {
            foreach ($item in (Get-ChildItem -LiteralPath $data -Force)) {
                if ($item.Name -notin @('models', 'text-models', 'speech-models', 'runtimes')) {
                    $targets.Add([pscustomobject]@{ Path = $item.FullName; Kind = 'Personal data' })
                }
            }
        }
        foreach ($relative in @('Projects', 'backups', 'exports')) {
            $targets.Add([pscustomobject]@{ Path = (Join-Path $Root $relative); Kind = 'Personal data' })
        }
        foreach ($relative in @('.', 'frontend', 'desktop')) {
            $folder = Join-Path $Root $relative
            foreach ($item in (Get-ChildItem -LiteralPath $folder -File -Force)) {
                if (($item.Name -eq '.env' -or $item.Name.StartsWith('.env.')) -and $item.Name -ne '.env.example') {
                    $targets.Add([pscustomobject]@{ Path = $item.FullName; Kind = 'Local credentials' })
                }
            }
        }
    }

    $protected = @('.git', '.venv', 'node_modules', 'frontend/node_modules', 'desktop/node_modules',
        'data/models', 'data/text-models', 'data/speech-models', 'data/runtimes',
        'desktop/.release-keys', 'desktop/update-public-key.pem', 'src/servus/web')
    $seen = @{}
    foreach ($target in $targets) {
        $path = Assert-WorkspacePath -Root $Root -Path $target.Path
        if (-not (Test-Path -LiteralPath $path) -or $seen.ContainsKey($path)) { continue }
        foreach ($keep in $protected) {
            $keepPath = [IO.Path]::GetFullPath((Join-Path $Root $keep))
            if ($path -eq $keepPath -or $path.StartsWith($keepPath + '\', [StringComparison]::OrdinalIgnoreCase) -or
                $keepPath.StartsWith($path + '\', [StringComparison]::OrdinalIgnoreCase)) {
                throw "Cleanup target overlaps protected content: $path"
            }
        }
        $seen[$path] = $true
        [pscustomobject]@{ Path = $path; Kind = $target.Kind }
    }
}

function Assert-ServusStopped {
    param([string]$Root)

    $prefix = [IO.Path]::GetFullPath($Root).TrimEnd('\', '/') + '\'
    $running = @(Get-CimInstance Win32_Process -ErrorAction Stop | Where-Object {
        $_.Name -ieq 'Servus.exe' -or
        ($_.Name -match '^(pythonw?|llama-server|electron|node)\.exe$' -and (
            ($_.ExecutablePath -and $_.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) -or
            ($_.CommandLine -and $_.CommandLine.IndexOf($prefix, [StringComparison]::OrdinalIgnoreCase) -ge 0)
        ))
    })
    if ($running.Count) {
        $names = ($running | ForEach-Object { "$($_.Name) (PID $($_.ProcessId))" }) -join ', '
        throw "Close Servus and workspace development processes, then retry: $names"
    }
}

# Dot-sourcing exposes the read-only planner for checks without entering deletion mode.
if ($MyInvocation.InvocationName -eq '.') { return }

$workspaceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot)).TrimEnd('\', '/')
$targets = @(Get-CleanupTargets -Root $workspaceRoot -PersonalData:$IncludePersonalData)
if (-not $targets.Count) {
    Write-Host 'No matching cleanup files remain.'
    return
}

Write-Host "Workspace: $workspaceRoot"
Write-Host 'Checking exact cleanup targets. Linked or unreadable content stops cleanup.'
$plan = @(foreach ($target in $targets) {
    $size = Get-TreeSize -Root $workspaceRoot -Path $target.Path
    [pscustomobject]@{
        Kind = $target.Kind
        Path = $target.Path.Substring($workspaceRoot.Length + 1)
        Files = $size.Files
        Bytes = $size.Bytes
        MiB = [math]::Round($size.Bytes / 1MB, 1)
    }
})
$plan | Format-Table Kind, Path, Files, MiB -AutoSize | Out-Host
$total = ($plan | Measure-Object -Property Bytes -Sum).Sum
Write-Host ("Selected: {0} targets, {1:N2} GiB of file content." -f $targets.Count, ($total / 1GB))
Write-Host 'Kept: source, useful docs, tests, dependencies, shared model folders, signing keys and current installers.'
Write-Host 'Generated build resources can be recreated; the current browser interface is kept.'
if ($IncludePersonalData) {
    Write-Warning 'Personal reset removes saved chats, projects, settings, model registrations, local credentials and backups. Shared model files remain, but need re-importing into the reset catalogue. Installed-app data outside this checkout is not touched.'
} else {
    Write-Host 'Personal app data is kept. Add -IncludePersonalData only if you want a local reset.'
}
if (-not $Apply -or $WhatIfPreference) {
    Write-Host 'PREVIEW ONLY: nothing was deleted. Use -Apply with the same options to request deletion.'
    return
}

Assert-ServusStopped -Root $workspaceRoot
if (-not $PSCmdlet.ShouldProcess($workspaceRoot, 'Permanently delete the displayed cleanup targets')) { return }
$required = if ($IncludePersonalData) { 'DELETE MY SERVUS DATA' } else { 'DELETE GENERATED FILES' }
Write-Warning 'Deletion is permanent and does not use the Recycle Bin.'
$answer = Read-Host "Type exactly $required to continue"
if ($answer -cne $required) {
    Write-Host 'Cancelled. Nothing was deleted.'
    return
}

Assert-ServusStopped -Root $workspaceRoot
# Check every tree again after confirmation, before removing the first target.
foreach ($target in $targets) {
    $null = Get-TreeSize -Root $workspaceRoot -Path $target.Path
}
foreach ($target in $targets) {
    $path = Assert-WorkspacePath -Root $workspaceRoot -Path $target.Path
    $null = Get-TreeSize -Root $workspaceRoot -Path $path
    Remove-Item -LiteralPath $path -Recurse -Force -Confirm:$false -ErrorAction Stop
    if (Test-Path -LiteralPath $path) { throw "Deletion did not complete: $path" }
    Write-Host ('Deleted ' + $path.Substring($workspaceRoot.Length + 1))
}
Write-Host 'Cleanup complete. No report or backup files were created.'
