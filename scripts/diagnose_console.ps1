# Windows PowerShell 5.1 compatible. Read-only, no administrator rights needed.
[CmdletBinding()]
param([string]$LauncherPath = '')

Write-Output '=== VBA2SRC startup diagnostics ==='
Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue |
    Select-Object Caption, Version, BuildNumber, OSArchitecture | Format-List
$frameworkKey = 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full'
$release = Get-ItemPropertyValue -LiteralPath $frameworkKey -Name Release -ErrorAction SilentlyContinue
if ($release) {
    Write-Output ('.NET Framework Release: {0} (4.8 or later: {1})' -f $release, ($release -ge 528040))
} else {
    Write-Output '.NET Framework Release: unavailable'
}

Write-Output '=== Launcher version information ==='
$launcherCandidates = @()
if ($LauncherPath) {
    $launcherCandidates += [PSCustomObject]@{Source='explicit file'; Path=$LauncherPath}
} else {
    $launcherRoots = @([PSCustomObject]@{Source='current directory'; Path=(Get-Location).Path})
    if ($PSScriptRoot) {
        $launcherRoots += [PSCustomObject]@{Source='script directory'; Path=$PSScriptRoot}
        $launcherRoots += [PSCustomObject]@{Source='script parent'; Path=(Split-Path -Parent $PSScriptRoot)}
    }
    foreach ($launcherRoot in $launcherRoots) {
        foreach ($relativeLauncher in @('VBA2SRC_START.exe', 'dist\VBA2SRC_START.exe')) {
            $launcherCandidates += [PSCustomObject]@{
                Source=($launcherRoot.Source + ' / ' + $relativeLauncher)
                Path=(Join-Path $launcherRoot.Path $relativeLauncher)
            }
        }
    }
}
$seenLaunchers = @{}
foreach ($launcherCandidate in $launcherCandidates) {
    try {
        $item = Get-Item -LiteralPath $launcherCandidate.Path -ErrorAction Stop
        if ($item.PSIsContainer -or $seenLaunchers.ContainsKey($item.FullName)) { continue }
        $seenLaunchers[$item.FullName] = $true
        Write-Output ('Launcher source: {0}' -f $launcherCandidate.Source)
        # Inspect only the Windows version resource. Never run or load the selected EXE.
        $info = [System.Diagnostics.FileVersionInfo]::GetVersionInfo($item.FullName)
        if ($info.FileDescription -eq 'VBA2SRC Launcher' -and
            $info.ProductVersion -match '\A[0-9]+\.[0-9]+\.[0-9]+\z') {
            Write-Output ('Launcher build: {0}' -f $info.ProductVersion)
            Write-Output 'Renderer: double-buffered Windows Forms window.'
        } else {
            Write-Output 'Launcher build: unknown (missing or unexpected version information).'
        }
        Write-Output ('Launcher modified: {0:yyyy-MM-dd HH:mm:ss}, bytes: {1}' -f $item.LastWriteTime, $item.Length)
    } catch [System.Management.Automation.ItemNotFoundException] {
        continue
    } catch {
        Write-Output ('Launcher inspection failed: {0}' -f $launcherCandidate.Source)
    }
}
if (-not $seenLaunchers.Count) {
    Write-Output 'Launcher not found. No launcher version was checked.'
    Write-Output 'Run again with -LauncherPath followed by the full path of VBA2SRC_START.exe.'
}
Write-Output '=== End (no settings changed) ==='
