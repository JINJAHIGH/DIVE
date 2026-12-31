# Windows PowerShell 5.1 / PowerShell 7 対応。UTF-8 BOMで保存する。
[CmdletBinding()]
param(
    [Alias('Python')][string]$Python指定 = 'python',
    [ValidateSet('Release', 'Development')][string]$Mode = '',
    [switch]$PauseOnExit,
    # 従来の呼び出しとの互換性のため、-Yes は引き続き受け付ける。
    [Parameter(DontShow)][switch]$Yes
)

$ErrorActionPreference = 'Stop'
try {
    $引数一覧 = @()
    if (Test-Path -LiteralPath $Python指定 -PathType Leaf) {
        $コマンド = (Resolve-Path -LiteralPath $Python指定).ProviderPath
    } elseif ($Python指定 -eq 'python') {
        $コマンド = (Get-Command python -CommandType Application | Select-Object -First 1).Source
    } else {
        $コマンド = (Get-Command py -CommandType Application | Select-Object -First 1).Source
        $引数一覧 += "-$Python指定"
    }
    $引数一覧 += @('-X', 'utf8', '-u', '-m', 'scripts.build')
    if ($Mode) { $引数一覧 += @('--mode', $Mode.ToLowerInvariant()) }
    if ($PauseOnExit) { $引数一覧 += '--pause' }
    Push-Location -LiteralPath (Join-Path $PSScriptRoot '..')
    try {
        & $コマンド @引数一覧
        $終了コード = $LASTEXITCODE
    } finally {
        Pop-Location
    }
} catch {
    Write-Host "ビルダーを起動できません。$($_.Exception.Message)" -ForegroundColor Red
    if ($PauseOnExit -and -not [Console]::IsInputRedirected) {
        [void](Read-Host 'Enter キーで閉じます')
    }
    exit 1
}
exit $終了コード
