"""起動元のランチャーを特定し、画面の表示を通知する。"""

import ctypes
import os
import re
import sys
from ctypes import wintypes
from pathlib import Path

from ..release import ランチャー名, 開発用ランチャー


def ランチャーを取得(配布先, 本体):
    # 手動で共有されたランチャーは設定上の配布先と異なる場所にも置ける。
    起動元 = Path(os.environ.get("VBA2SRC_LAUNCHER_PATH", ""))
    実行先 = Path(sys.executable).resolve()
    候補 = [起動元]
    if 配布先 is not None:
        候補.append(配布先 / ランチャー名)
    if 実行先.name.lower() == ランチャー名.lower():
        候補.append(実行先.parent / 開発用ランチャー)
    else:
        候補.append(本体.parent / ランチャー名)
    for パス in 候補:
        if (パス.is_absolute() and パス.name.lower() == ランチャー名.lower()
                and パス.is_file() and パス.resolve() != 実行先):
            return パス
    raise FileNotFoundError(f"起動用ランチャーが見つかりません。{ランチャー名} から起動してください。")


def 起動完了を通知():
    名前 = os.environ.pop("VBA2SRC_READY_EVENT", "")
    if os.name != "nt" or not re.fullmatch(r"Local\\VBA2SRC-Ready-[0-9a-f]{32}", 名前):
        return
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenEventW.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.OpenEventW.restype = wintypes.HANDLE
    kernel.SetEvent.argtypes = [wintypes.HANDLE]
    kernel.SetEvent.restype = wintypes.BOOL
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    # Escで演出が閉じられていればイベントは存在しないので、そのまま続ける。
    handle = kernel.OpenEventW(0x0002, False, 名前)  # EVENT_MODIFY_STATE
    if handle:
        try:
            kernel.SetEvent(handle)
        finally:
            kernel.CloseHandle(handle)
