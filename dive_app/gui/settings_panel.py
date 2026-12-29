"""メイン画面の中に設定を重ね、項目一覧と操作ボタンを固定する。"""

from PySide6.QtCore import QEvent, QPoint, QRectF, Qt, QTimer, QVariantAnimation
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
    QWidget,
)
from shiboken6 import isValid

from .confirmation import 暗幕
from .icon_button import draw_icon, 丸アイコンボタン
from .motion import 動きを開始, 画面の動き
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


def カードに影を付ける(部品):
    影 = QGraphicsDropShadowEffect(部品)
    影.setOffset(0, 10)
    影.setBlurRadius(44)
    影.setColor(QColor(8, 15, 32, 85))
    部品.setGraphicsEffect(影)


class 設定の開閉(QWidget):
    """見た目だけを重ねて、設定の確定・取消とフォーカスの復帰を遅らせない。"""

    def __init__(self, パネル, 開く):
        super().__init__(パネル.parentWidget())
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setAutoFillBackground(True)
        self.setGeometry(パネル.geometry())
        self.開く = 開く
        # 高解像度でもコマごとにぼかしや影を計算し直さない。
        self.背景 = パネル.背景.pixmap()
        self.ぼかし画像 = パネル.ぼかした背景()
        余白 = 56  # 影のぼかし44pxと下方向のずれ10pxを含める。
        self.枠 = QRectF(パネル.カード.geometry().adjusted(-余白, -余白, 余白, 余白))
        self.カード画像 = パネル.影.grab(パネル.影.rect().adjusted(-余白, -余白, 余白, 余白))
        パネル.カード.render(self.カード画像, QPoint(余白, 余白), renderFlags=QWidget.RenderFlag.DrawChildren)
        self.動き = QVariantAnimation(self, duration=240 if 開く else 220)
        self.動き.setStartValue(0.0)
        self.動き.setEndValue(1.0)
        self.動き.valueChanged.connect(self.進行)
        self.動き.finished.connect(self.終了)
        self.進行(0.0)
        self.show()
        self.raise_()
        QApplication.instance().installEventFilter(self)
        動きを開始(self.動き)

    def 進行(self, t):
        if self.開く:
            # 背景が先に落ち着き、カードはわずかに弾んで等倍になる。
            濃度 = 1 - (1 - t) ** 3
            残り = (1 - t) ** 2 * (1 - 2.4 * t)
        else:
            残り = t * t * (3 - 2 * t)
            濃度 = 1 - 残り
        self.不透明度 = 濃度
        枠 = QRectF(self.枠)
        枠.setSize(枠.size() * (1 - .054 * 残り))
        枠.moveCenter(self.枠.center())
        枠.translate(0, 残り * 15)
        self.表示枠 = 枠.toRect()
        self.update()

    def paintEvent(self, event):
        with QPainter(self) as 筆:
            筆.drawPixmap(self.rect(), self.背景)
            筆.setOpacity(1 - (1 - self.不透明度) ** 2)
            筆.drawPixmap(self.rect(), self.ぼかし画像)
            筆.setOpacity(self.不透明度)
            筆.setRenderHint(QPainter.RenderHint.SmoothPixmapTransform)
            筆.drawPixmap(self.表示枠, self.カード画像)

    def eventFilter(self, 部品, event):
        種類 = event.type()
        # 閉じた直後のEscの伝播・リピートで演出を中断しない。
        if not self.開く and 種類 == QEvent.Type.KeyPress and event.key() == Qt.Key.Key_Escape:
            return isinstance(部品, QWidget) and 部品.window() is self.window()
        if (種類 in (QEvent.Type.MouseButtonPress, QEvent.Type.KeyPress, QEvent.Type.Wheel)
                or (部品 is self.parentWidget() and 種類 in (QEvent.Type.Resize, QEvent.Type.Hide))):
            self.終了()
        return False

    def 終了(self):
        QApplication.instance().removeEventFilter(self)
        self.動き.stop()
        self.hide()
        self.deleteLater()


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
        self.背景.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.背景.setScaledContents(True)
        self.ぼかし = QGraphicsBlurEffect(self.背景)
        self.背景.setGraphicsEffect(self.ぼかし)
        self.暗幕 = 暗幕(self)
        self.再撮影 = QTimer(self, singleShot=True, interval=80)
        self.再撮影.timeout.connect(self.背景を更新)

        # ボタンの押下効果と重ならないよう、影は内容を持たない面に付ける。
        self.影 = QFrame(self)
        self.影.setObjectName("settingsCard")
        カードに影を付ける(self.影)
        self.カード = QFrame(self)
        self.カード.setObjectName("settingsCard")
        枠 = QHBoxLayout(self.カード)
        枠.setContentsMargins(0, 0, 0, 0)
        枠.setSpacing(0)
        self.サイド, self.一覧 = パネル(余白=12, 種類="settingsSide")
        枠.addWidget(self.サイド)
        self.一覧.setSpacing(4)
        self.一覧.setAlignment(Qt.AlignmentFlag.AlignTop)
        self.サイドロゴ = ツールロゴ()
        self.サイドロゴ.setFixedSize(24, 24)
        行 = 横並び(self.一覧, self.サイドロゴ, ラベル("DIVE", "settingsBrand"), None)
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
        self.開閉を表示(True)

    def 開閉を表示(self, 開く):
        親 = self.parentWidget()
        for 前回 in 親.findChildren(設定の開閉, options=Qt.FindChildOption.FindDirectChildrenOnly):
            if 前回.isVisible():
                前回.終了()
        if 画面の動き().有効 and 親.isVisible():
            設定の開閉(self, 開く)

    def mousePressEvent(self, event):
        if event.button() == Qt.MouseButton.LeftButton and not self.カード.geometry().contains(event.position().toPoint()):
            event.accept()
            self.reject()
            return
        super().mousePressEvent(event)

    def keyPressEvent(self, event):
        if event.key() == Qt.Key.Key_Escape and not event.modifiers():
            event.accept()
            self.reject()
            return
        super().keyPressEvent(event)

    def done(self, result):
        if self.isVisible():
            self.開閉を表示(False)
        super().done(result)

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
        self.ぼかし画像 = None
        self.ぼかし.setBlurRadius(9 * 倍率)
        self.暗幕.濃さ = 1 if self.palette().window().color().lightness() < 128 else .5
        self.暗幕.update()

    def ぼかした背景(self):
        # 背景が変わらなければ閉じる際にも使い、Escを押した直後から動かす。
        if self.ぼかし画像 is None:
            self.ぼかし画像 = self.背景.grab()
            self.暗幕.render(self.ぼかし画像, renderFlags=QWidget.RenderFlag.DrawChildren)
        return self.ぼかし画像
