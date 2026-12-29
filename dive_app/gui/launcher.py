"""起動元のランチャーを特定し、画面の表示を通知する。"""

import ctypes
import mmap
import os
import re
import struct
import subprocess
import sys
from ctypes import wintypes
from pathlib import Path

from ..release import ランチャー名, リリース設定を読む, 開発用ランチャー


def ランチャーを取得(配布先, 本体):
    # スタートアップや再起動では実際の起動元を優先する。
    起動元 = Path(os.environ.get("DIVE_LAUNCHER_PATH", ""))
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
    return os.name == "nt" and re.fullmatch(r"Local\\DIVE-Ready-[0-9a-f]{32}", 名前)


class 親ウィンドウ:
    """ランチャーの外枠だけを操作し、入力やダイアログはQtで管理する。"""

    def __init__(self, hwnd):
        from PySide6.QtGui import QWindow

        self.hwnd = hwnd
        user = self.user = ctypes.WinDLL("user32", use_last_error=True)
        user.GetParent.argtypes = [wintypes.HWND]
        user.GetParent.restype = wintypes.HWND
        user.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user.IsZoomed.argtypes = [wintypes.HWND]
        user.IsIconic.argtypes = [wintypes.HWND]
        user.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
        user.SetForegroundWindow.argtypes = [wintypes.HWND]
        user.SetFocus.argtypes = [wintypes.HWND]
        user.SetFocus.restype = wintypes.HWND
        user.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        self.領域 = wintypes.RECT()
        if not user.GetClientRect(hwnd, ctypes.byref(self.領域)):
            raise OSError("起動元のウィンドウが見つかりません。")
        # 外部ウィンドウのラッパーは子ウィンドウより長く保持する。
        self.親 = QWindow.fromWinId(hwnd)
        if self.親 is None:
            raise OSError("起動元のウィンドウに接続できません。")

    def 組み込む(self, 画面):
        from PySide6.QtWidgets import QApplication

        画面.setScreen(self.親.screen())
        画面.初期サイズを設定()
        画面.winId()
        窓 = 画面.windowHandle()
        窓.setParent(self.親)
        if self.user.GetParent(int(窓.winId())) != self.hwnd:
            窓.setParent(None)
            raise OSError("本体の画面を組み込めません。")
        # 設定画面を閉じた時にも、外枠から本体の入力欄へキーボードフォーカスを返せるようにする。
        user = self.user
        user.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
        user.GetWindowThreadProcessId.restype = wintypes.DWORD
        user.AttachThreadInput.argtypes = [wintypes.DWORD, wintypes.DWORD, wintypes.BOOL]
        子 = user.GetWindowThreadProcessId(int(窓.winId()), None)
        親 = user.GetWindowThreadProcessId(self.hwnd, None)
        if user.AttachThreadInput(子, 親, True):
            QApplication.instance().aboutToQuit.connect(lambda: user.AttachThreadInput(子, 親, False))
        倍率 = 窓.devicePixelRatio()
        画面.setGeometry(0, 0, round(self.領域.right / 倍率), round(self.領域.bottom / 倍率))
        画面.ホスト = self

    def 最大化中(self):
        return bool(self.user.IsZoomed(self.hwnd))

    def 最小化中(self):
        return bool(self.user.IsIconic(self.hwnd))

    @staticmethod
    def 表示状態の通知(メッセージ):
        return wintypes.MSG.from_address(int(メッセージ)).message == 0x8001  # WM_APP + 1

    def 操作(self, 操作):
        指示 = 0xF020 if 操作 == "minimize" else (0xF120 if self.最大化中() else 0xF030)
        # ダブルクリックはボタンを離す前に届くので、先に子窓のキャプチャを解く。
        self.user.ReleaseCapture()
        self.user.PostMessageW(self.hwnd, 0x0112, 指示, 0)  # WM_SYSCOMMAND

    def ドラッグ(self, 位置):
        self.user.ReleaseCapture()
        self.user.PostMessageW(self.hwnd, 0x00A1, 位置, self.user.GetMessagePos())  # WM_NCLBUTTONDOWN

    def 隠す(self):
        self.user.ShowWindow(self.hwnd, 0)

    def 表示(self, 本体, ダイアログ):
        self.user.ShowWindow(self.hwnd, 9 if self.最小化中() else 5)
        self.user.SetForegroundWindow(int(ダイアログ.winId()) if ダイアログ else self.hwnd)
        if ダイアログ is None:
            self.user.SetFocus(int(本体.winId()))


def メイン画面を表示(画面):
    """起動元が対応していればその中に表示。直接実行・旧ランチャーも利用できる。"""
    名前 = os.environ.get("DIVE_READY_EVENT", "")
    if 起動イベント名(名前):
        try:
            with mmap.mmap(-1, 32, tagname=名前 + "-Host") as 共有:
                hwnd = int.from_bytes(共有[:8], "little")
                if hwnd:
                    親ウィンドウ(hwnd).組み込む(画面)
        except OSError:
            pass
    画面.show()


def 着地点を書き込む(画面, 名前):
    ロゴ = 画面.サイドバー.logo
    左上 = ロゴ.mapTo(画面, ロゴ.rect().topLeft())
    倍率 = 画面.devicePixelRatioF()
    中心X = round((左上.x() + ロゴ.width() / 2) * 倍率)
    中心Y = round((左上.y() + ロゴ.height() / 2) * 倍率)
    with mmap.mmap(-1, 32, tagname=名前 + "-Host") as 共有:
        # 最後の4バイトで着地先の色を渡す。従来のランチャーは位置と幅だけを使う。
        struct.pack_into("<QiiiI", 共有, 8, int(画面.winId()), 中心X, 中心Y,
                         round(ロゴ.width() * 倍率), ロゴ.palette().accent().color().rgb())


def 起動アニメーションを再生(画面):
    ホスト = 画面.ホスト
    if ホスト is not None:
        # 初回起動後に変わったテーマ、倍率、サイドバーの配置も着地先に反映する。
        着地点を書き込む(画面, ホスト.共有名)
        if not ホスト.user.PostMessageW(ホスト.hwnd, 0x8002, int(画面.winId()), 0):  # WM_APP + 2
            raise ctypes.WinError(ctypes.get_last_error())
        return

    # 本体を直接起動した場合は、ランチャーの単独再生を使う。
    if getattr(sys, "frozen", False):
        _, 配布先 = リリース設定を読む()
        パス = ランチャーを取得(配布先, Path(sys.executable))
    else:
        パス = Path(__file__).resolve().parents[2] / "dist" / 開発用ランチャー
    subprocess.Popen([str(パス), "--preview", "--once"], close_fds=True)


def 起動完了を通知(画面=None):
    名前 = os.environ.pop("DIVE_READY_EVENT", "")
    if not 起動イベント名(名前):
        return
    if 画面 is not None:
        画面.repaint()
        if getattr(画面, "ホスト", None) is not None:
            画面.ホスト.共有名 = 名前
            着地点を書き込む(画面, 名前)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.OpenEventW.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR]
    kernel.OpenEventW.restype = wintypes.HANDLE
    kernel.SetEvent.argtypes = [wintypes.HANDLE]
    kernel.SetEvent.restype = wintypes.BOOL
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    handle = kernel.OpenEventW(0x0002, False, 名前)  # EVENT_MODIFY_STATE
    if handle:
        try:
            kernel.SetEvent(handle)
        finally:
            kernel.CloseHandle(handle)
