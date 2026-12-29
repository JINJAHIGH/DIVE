"""メイン画面の中に設定を重ね、項目一覧と操作ボタンを固定する。"""

from PySide6.QtCore import QEvent, QRectF, Qt, QTimer
from PySide6.QtGui import QColor, QPainter, QPalette, QPixmap
from PySide6.QtWidgets import (
    QApplication,
    QButtonGroup,
    QDialog,
    QFrame,
    QGraphicsBlurEffect,
    QGraphicsDropShadowEffect,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QSizePolicy,
    QTabWidget,
    QVBoxLayout,
)
from shiboken6 import isValid

from .confirmation import 暗幕
from .icon_button import draw_icon, 丸アイコンボタン
from .widgets import スクロール欄, ツールロゴ, パネル, ラベル, 横並び


class 設定項目(QPushButton):
    def __init__(self, 名前, 印):
        super().__init__(名前)
        self.印 = 印
        self.setObjectName("settingsItem")
        self.setCheckable(True)
        self.setAutoDefault(False)
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Fixed)

    def paintEvent(self, event):
        super().paintEvent(event)
        配色 = QApplication.palette()
        色 = 配色.color(QPalette.ColorGroup.Disabled, QPalette.ColorRole.Text)
        if self.isChecked():
            色 = QColor("#14171d" if 配色.window().color().lightness() < 128 else "white")
        with QPainter(self) as 筆:
            draw_icon(筆, self.印, 色, QRectF(12, (self.height() - 16) / 2, 16, 16))


class 設定パネル(QDialog):
    def __init__(self, 親):
        super().__init__(親)
        # 確定・取消のシグナルはそのまま使い、独立したウィンドウを作らない。
        self.setWindowFlags(Qt.WindowType.Widget)
        self.setObjectName("settingsOverlay")
        self.setAccessibleName("設定")
        self.setAutoFillBackground(True)
        self.setGeometry(親.rect())
        self.元のフォーカス = None
        self.背面 = []
        self.背景 = QLabel(self)
        self.背景.setScaledContents(True)
        self.ぼかし = QGraphicsBlurEffect(self.背景)
        self.背景.setGraphicsEffect(self.ぼかし)
        self.暗幕 = 暗幕(self)
        self.再撮影 = QTimer(self, singleShot=True, interval=80)
        self.再撮影.timeout.connect(self.背景を更新)

        # ボタンの押下効果と重ならないよう、影は内容を持たない面に付ける。
        self.影 = QFrame(self)
        self.影.setObjectName("settingsCard")
        影 = QGraphicsDropShadowEffect(self.影)
        影.setOffset(0, 10)
        影.setBlurRadius(44)
        影.setColor(QColor(8, 15, 32, 85))
        self.影.setGraphicsEffect(影)
        self.カード = QFrame(self)
        self.カード.setObjectName("settingsCard")
        枠 = QHBoxLayout(self.カード)
        枠.setContentsMargins(0, 0, 0, 0)
        枠.setSpacing(0)
        self.サイド, self.一覧 = パネル(余白=12, 種類="settingsSide")
        枠.addWidget(self.サイド)
        self.一覧.setSpacing(4)
        self.一覧.setAlignment(Qt.AlignmentFlag.AlignTop)
        ロゴ = ツールロゴ()
        ロゴ.setFixedSize(24, 24)
        行 = 横並び(self.一覧, ロゴ, ラベル("DIVE", "settingsBrand"), None)
        行.setContentsMargins(10, 9, 0, 18)
        行.setSpacing(10)
        self.項目 = QButtonGroup(self)
        本体 = QVBoxLayout()
        枠.addLayout(本体, 1)
        本体.setContentsMargins(0, 0, 0, 0)
        本体.setSpacing(0)
        self.題名 = ラベル("", "settingsTitle")
        self.閉じる = 丸アイコンボタン("xmark", "設定を閉じる", self.reject, アイコンサイズ=14, ボタンサイズ=30)
        self.閉じる.setAutoDefault(False)
        self.閉じる.setObjectName("settingsClose")
        見出し = 横並び(本体, self.題名, None, self.閉じる)
        見出し.setContentsMargins(30, 20, 24, 8)
        self.タブ = QTabWidget()
        self.タブ.tabBar().hide()
        self.タブ.setFocusPolicy(Qt.FocusPolicy.NoFocus)
        self.タブ.setSizePolicy(QSizePolicy.Policy.Ignored, QSizePolicy.Policy.Ignored)
        本体.addWidget(self.タブ, 1)
        操作欄, self.操作 = パネル(余白=0, 種類="settingsActions")
        self.操作.setContentsMargins(30, 14, 28, 16)
        本体.addWidget(操作欄)

        self.項目.idClicked.connect(self.タブ.setCurrentIndex)
        self.タブ.currentChanged.connect(self.選択を表示)

    def ページを追加(self, 名前, 印, 内容, *, 区切り=False):
        if 区切り:
            線 = QFrame()
            線.setObjectName("sidebarLine")
            線.setFixedHeight(1)
            self.一覧.addSpacing(7)
            self.一覧.addWidget(線)
            self.一覧.addSpacing(7)
        項目 = 設定項目(名前, 印)
        self.一覧.addWidget(項目)
        self.項目.addButton(項目, self.タブ.count())
        欄 = スクロール欄(内容)
        self.タブ.addTab(欄, 名前)
        return 欄

    def 末尾ページを削除(self):
        番号 = self.タブ.count() - 1
        項目 = self.項目.button(番号)
        欄 = self.タブ.widget(番号)
        self.タブ.removeTab(番号)
        self.項目.removeButton(項目)
        self.一覧.removeWidget(項目)
        項目.hide()
        項目.deleteLater()
        欄.deleteLater()

    def 選択を表示(self, 番号):
        self.項目.button(番号).setChecked(True)
        self.題名.setText(self.タブ.tabText(番号))

    def showEvent(self, event):
        super().showEvent(event)
        親 = self.parentWidget()
        self.元のフォーカス = 親.focusWidget()
        self.背景を更新()
        親.画面通知.覆いを設定(self)
        for 部品 in (親.centralWidget(), 親.statusBar()):
            self.背面.append((部品, 部品.isEnabled()))
            部品.setEnabled(False)
        self.項目.checkedButton().setFocus()

    def hideEvent(self, event):
        self.再撮影.stop()
        self.parentWidget().画面通知.覆いを設定(None)
        for 部品, 有効 in self.背面:
            部品.setEnabled(有効)
        self.背面.clear()
        if self.元のフォーカス and isValid(self.元のフォーカス):
            self.元のフォーカス.setFocus()
        super().hideEvent(event)

    def resizeEvent(self, event):
        super().resizeEvent(event)
        self.背景.setGeometry(self.rect())
        self.暗幕.setGeometry(self.rect())
        if self.背面:
            self.再撮影.start()
        幅 = min(960, self.width() - 40)
        高さ = min(672, self.height() - 48)
        必要幅 = max(項目.fontMetrics().horizontalAdvance(項目.text()) for 項目 in self.項目.buttons())
        self.サイド.setFixedWidth(max(必要幅 + 72, 178, min(220, round(幅 * .23))))
        self.カード.setGeometry((self.width() - 幅) // 2, (self.height() - 高さ) // 2, 幅, 高さ)
        self.影.setGeometry(self.カード.geometry())

    def changeEvent(self, event):
        super().changeEvent(event)
        if (event.type() in (QEvent.Type.PaletteChange, QEvent.Type.StyleChange, QEvent.Type.DevicePixelRatioChange)
                and self.isVisible()):
            self.再撮影.start()

    def 背景を更新(self):
        # 背面の部品に直接効果を付けると、スクロール欄の端やボタンの効果と干渉する。
        親 = self.parentWidget()
        倍率 = self.devicePixelRatioF()
        画像 = QPixmap(self.size() * 倍率)
        画像.setDevicePixelRatio(倍率)
        画像.fill(self.palette().window().color())
        with QPainter(画像) as 筆:
            for 部品 in (親.centralWidget(), 親.statusBar()):
                筆.drawPixmap(部品.pos(), 部品.grab())
        self.背景.setPixmap(画像)
        self.ぼかし.setBlurRadius(9 * 倍率)
        self.暗幕.濃さ = 1 if self.palette().window().color().lightness() < 128 else .5
        self.暗幕.update()
