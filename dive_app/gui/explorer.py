"""既存のエクスプローラーを優先して出力先を表示する。"""

import logging
import os
import subprocess
from threading import Thread

from .taskbar import PowerShellを実行

既存窓を探す = r"""
$ErrorActionPreference = 'Stop'
$dir = $env:DIVE_FOLDER.TrimEnd('\')
$shell = New-Object -ComObject Shell.Application
foreach ($w in $shell.Windows()) {
    try { $path = $w.Document.Folder.Self.Path } catch { continue }
    if (!$path -or $path.TrimEnd('\') -ne $dir) { continue }
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
    Add-Type 'using System; using System.Runtime.InteropServices;
    public class FolderWindow {
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    }'
    $hwnd = [IntPtr]$w.HWND
    if ([FolderWindow]::IsIconic($hwnd)) { [void][FolderWindow]::ShowWindow($hwnd,9) }
    $root = [Windows.Automation.AutomationElement]::FromHandle($hwnd)
    $condition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::ControlTypeProperty,
        [Windows.Automation.ControlType]::TabItem)
    $tabs = $root.FindAll([Windows.Automation.TreeScope]::Descendants,$condition)
    if ($tabs.Count -gt 1) {
        # 同名の別フォルダを選択しないよう、判別できない場合はシェルに任せる。
        $matching = @($tabs | Where-Object { $_.Current.Name -in @($path,$w.LocationName) })
        if ($matching.Count -ne 1) { continue }
        $matching[0].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
    }
    if ([FolderWindow]::SetForegroundWindow($hwnd)) {
        'found'
        break
    }
}
"""


def フォルダを表示(folder, log=None):
    def report(error):
        if log is not None:
            log.例外("比較", error)
        else:
            logging.getLogger("dive").warning("フォルダを開く処理に失敗しました。%s", error)

    def open_folder():
        try:
            result = PowerShellを実行(既存窓を探す, {"DIVE_FOLDER": str(folder)})
            if b"found" in result.stdout:
                return
        except (OSError, subprocess.SubprocessError) as error:
            report(error)
        try:
            os.startfile(folder)
        except OSError as error:
            report(error)

    Thread(target=open_folder, daemon=True).start()
