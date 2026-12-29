"""タイトルバーを隠したメイン画面の形状、移動とサイズ変更。"""

import ctypes
from ctypes import wintypes

from PySide6.QtCore import QEvent, QObject, QRectF, Qt
from PySide6.QtGui import QPainterPath, QRegion
from PySide6.QtWidgets import QApplication, QWidget

from .widgets import ページ見出し


class ウィンドウ枠(QObject):
    def __init__(self, 画面):
        super().__init__(画面)
        self.画面 = 画面
        self.開始点 = None
        self.角丸マスク = False
        self.辺 = {}
        左, 右, 上, 下 = Qt.LeftEdge, Qt.RightEdge, Qt.TopEdge, Qt.BottomEdge
        # WM_NCLBUTTONDOWN に渡す HTLEFT ～ HTBOTTOMRIGHT と Qt の辺の対応。
        for 番号, 方向, カーソル in (
            (10, 左, Qt.SizeHorCursor), (11, 右, Qt.SizeHorCursor),
            (12, 上, Qt.SizeVerCursor), (13, 左 | 上, Qt.SizeFDiagCursor),
            (14, 右 | 上, Qt.SizeBDiagCursor), (15, 下, Qt.SizeVerCursor),
            (16, 左 | 下, Qt.SizeBDiagCursor), (17, 右 | 下, Qt.SizeFDiagCursor),
        ):
            部品 = QWidget(画面)
            部品.setCursor(カーソル)
            self.辺[部品] = 番号, 方向
        self.配置()
        QApplication.instance().installEventFilter(self)

    def 単独起動の外枠を設定(self):
        # ランチャー経由では外枠はFlatWindowが持つ。本体の直接起動時だけQtの窓に適用する。
        if self.画面.ホスト or QApplication.platformName() != "windows":
            return
        hwnd = int(self.画面.winId())
        設定 = ctypes.windll.dwmapi.DwmSetWindowAttribute
        設定.argtypes = [wintypes.HWND, wintypes.DWORD, ctypes.c_void_p, wintypes.DWORD]
        # DWMWA_WINDOW_CORNER_PREFERENCE = DWMWCP_ROUND / DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE
        for 属性, 値 in ((33, 2), (34, 0xFFFFFFFE)):
            if 設定(hwnd, 属性, ctypes.byref(wintypes.DWORD(値)), 4) < 0:
                self.角丸マスク = True
                self.形状を更新()
                break

    def 形状を更新(self):
        if self.画面.isMaximized():
            self.画面.clearMask()
        else:
            輪郭 = QPainterPath()
            輪郭.addRoundedRect(QRectF(self.画面.rect()), 8, 8)
            self.画面.setMask(QRegion(輪郭.toFillPolygon().toPolygon()))

    def 配置(self):
        幅, 高さ = self.画面.width(), self.画面.height()
        最大 = self.画面.最大化中()
        if self.角丸マスク:
            self.形状を更新()
        for 部品, (_, 方向) in self.辺.items():
            部品.setVisible(not 最大)
            if 最大:
                continue
            横 = bool(方向 & (Qt.LeftEdge | Qt.RightEdge))
            縦 = bool(方向 & (Qt.TopEdge | Qt.BottomEdge))
            厚み = 8 if 横 and 縦 else 5
            x = 幅 - 厚み if 方向 & Qt.RightEdge else 0
            y = 高さ - 厚み if 方向 & Qt.BottomEdge else 0
            部品.setGeometry(x if 横 else 8, y if 縦 else 8, 厚み if 横 else 幅 - 16, 厚み if 縦 else 高さ - 16)
            部品.raise_()

    def 見出し内(self, 部品, 位置):
        画面 = self.画面
        サイド = 画面.サイドバー
        if 部品 in (サイド.header, サイド.title, サイド.logo):
            return True
        if not (部品 is 画面.ページ or type(部品) is QWidget or isinstance(部品, ページ見出し)
                or 部品.objectName() == "beta"):
            return False
        点 = 画面.ページ.mapFromGlobal(位置)
        return 0 <= 点.y() < 56 and 画面.ページ.rect().contains(点)

    def eventFilter(self, 部品, イベント):
        種別 = イベント.type()
        画面 = self.画面
        if 種別 == QEvent.Type.Show and 部品 is 画面:
            self.単独起動の外枠を設定()
        elif (種別 == QEvent.Type.Show and 画面.ホスト and isinstance(部品, QWidget)
                and 部品.isWindow() and 部品.parentWidget() and 部品.parentWidget().window() is 画面
                and 部品.windowType() in (Qt.Window, Qt.Dialog, Qt.Tool) and 部品.windowHandle()):
            # 埋め込んだ子窓はダイアログの所有者になれないので、外枠を指定する。
            部品.windowHandle().setTransientParent(画面.ホスト.親)
        elif 種別 == QEvent.Type.MouseButtonRelease:
            self.開始点 = None
        elif 種別 == QEvent.Type.MouseMove and self.開始点 is not None:
            距離 = (イベント.globalPosition().toPoint() - self.開始点).manhattanLength()
            if not イベント.buttons() & Qt.LeftButton:
                self.開始点 = None
            elif 距離 >= QApplication.startDragDistance():
                self.開始点 = None
                if 画面.ホスト:
                    画面.ホスト.ドラッグ(2)  # HTCAPTION
                else:
                    画面.windowHandle().startSystemMove()
                return True
        elif (種別 in (QEvent.Type.MouseButtonPress, QEvent.Type.MouseButtonDblClick)
              and イベント.button() == Qt.LeftButton and isinstance(部品, QWidget) and 部品.window() is 画面):
            if 部品 in self.辺:
                番号, 方向 = self.辺[部品]
                if 画面.ホスト:
                    画面.ホスト.ドラッグ(番号)
                else:
                    画面.windowHandle().startSystemResize(方向)
                return True
            位置 = イベント.globalPosition().toPoint()
            if self.見出し内(部品, 位置):
                if 種別 == QEvent.Type.MouseButtonDblClick:
                    画面.ウィンドウ操作("maximize")
                else:
                    self.開始点 = 位置
                return True
        return False
