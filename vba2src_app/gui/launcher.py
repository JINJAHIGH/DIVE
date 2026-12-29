"""起動元のランチャーを特定し、画面の表示を通知する。"""

import ctypes
import mmap
import os
import re
import sys
from ctypes import wintypes
from pathlib import Path

from ..release import ランチャー名, 開発用ランチャー


def ランチャーを取得(配布先, 本体):
    # スタートアップや再起動では実際の起動元を優先する。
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


def 起動イベント名(名前):
    return os.name == "nt" and re.fullmatch(r"Local\\VBA2SRC-Ready-[0-9a-f]{32}", 名前)


def メイン画面を表示(画面):
    """初回描画だけをランチャーの背後で行う。演出終了を待ってGUIを止めない。"""
    from PySide6.QtCore import QPoint, Qt
    from PySide6.QtWidgets import QApplication

    名前 = os.environ.get("VBA2SRC_READY_EVENT", "")
    if not 起動イベント名(名前):
        画面.show()
        return

    user = ctypes.WinDLL("user32", use_last_error=True)
    user.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                 ctypes.c_int, ctypes.c_int, wintypes.UINT]
    演出枠, 本体枠 = wintypes.RECT(), wintypes.RECT()
    try:
        # 先頭8バイトは演出、次の8バイトは本体のHWND。旧版やスキップ後は0になる。
        with mmap.mmap(-1, 16, tagname=名前 + "-Window") as 共有:
            演出 = int.from_bytes(共有[:8], "little")
            if not 演出 or not user.GetWindowRect(演出, ctypes.byref(演出枠)):
                画面.show()
                return
            モニター = QApplication.screenAt(QPoint(演出枠.left, 演出枠.top))
            if モニター and モニター != 画面.screen():
                画面.setScreen(モニター)
                画面.初期サイズを設定()
            属性 = Qt.WidgetAttribute.WA_ShowWithoutActivating
            画面.setAttribute(属性)
            画面.setWindowOpacity(0)
            try:
                画面.show()
                本体 = int(画面.winId())
                if user.GetWindowRect(本体, ctypes.byref(本体枠)):
                    x = (演出枠.left + 演出枠.right - (本体枠.right - 本体枠.left)) // 2
                    # Windowsのリサイズ用の透明枠は左右と下にあり、上辺はタイトルバーと一致する。
                    y = 演出枠.top
                    # SWP_NOSIZE | SWP_NOACTIVATE。演出の直下に配置する。
                    if user.SetWindowPos(本体, 演出, x, y, 0, 0, 0x0011):
                        共有[8:] = 本体.to_bytes(8, "little")
            finally:
                画面.setWindowOpacity(1)
                画面.setAttribute(属性, False)
    except OSError:
        画面.show()


def 起動完了を通知(画面=None):
    名前 = os.environ.pop("VBA2SRC_READY_EVENT", "")
    if not 起動イベント名(名前):
        return
    if 画面 is not None:
        画面.repaint()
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
