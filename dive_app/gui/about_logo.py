"""「DIVE について」のロゴから、起動画面と同じアイコンを一つずつ飛ばす。"""

from functools import lru_cache
from random import choice, shuffle

from PySide6.QtCore import QRectF, Qt, QTimer, QVariantAnimation
from PySide6.QtGui import QColor, QPainter, QPen
from PySide6.QtSvg import QSvgRenderer
from PySide6.QtWidgets import QAbstractButton, QWidget

from .motion import 動きを開始, 画面の動き

# OpeningAnimation.Motion と同じ24単位の座標系。ヘビは片方を半回転して組み合わせる。
ヘビ = ("M6.5 6V4.7C6.5 2.4 8 1.4 12 1.4S17.5 2.4 17.5 4.7V8"
      "Q17.5 11.2 14.3 11.2H10Q5 11.2 5 16.2V17.5"
      "C2.4 17.5 1.4 15.4 1.4 12S2.4 7.6 5 7.6H12V6Z "
      "M10.5 4.2A1.1 1.1 0 1 0 8.3 4.2A1.1 1.1 0 1 0 10.5 4.2Z")


def Office記号(文字, 太さ=1.85):
    # 奥の書類に手前の角丸枠を重ねる。書類内の罫線は描かない。
    return ('<g stroke-width="1.85"><path d="M8 6V4Q8 2 10 2H20Q22 2 22 4V20Q22 22 20 22H10Q8 22 8 20V18"/>'
            '<rect x="2" y="6" width="12" height="12" rx="2"/>'
            f'<path stroke-width="{太さ}" d="{文字}"/></g>')


記号 = {
    "file": ('<path d="M6 2H14L20 8V20Q20 22 18 22H6Q4 22 4 20V4Q4 2 6 2Z M14 2V8H20"/>'
             '<path stroke-width="1.85" d="M8 13H16 M8 17H11.5"/>'),
    "git": ('<path d="M6 7.75V16.25 M6 16C6 10 18 15 18 7.75"/>'
            '<circle cx="6" cy="5" r="2.8"/><circle cx="18" cy="5" r="2.8"/><circle cx="6" cy="19" r="2.8"/>'),
    "sql": ('<ellipse cx="12" cy="5.5" rx="8.5" ry="3"/>'
            '<path d="M3.5 5.5V18.5A8.5 3 0 0 0 20.5 18.5V5.5 M3.5 12A8.5 3 0 0 0 20.5 12"/>'),
    "excel": Office記号("M5.65 9L10.35 15M5.65 15L10.35 9"),
    "word": Office記号("M4.8 9L6.35 15L8 10.8L9.65 15L11.2 9", 1.4),
    "access": Office記号("M5.2 15L8 9L10.8 15M6.1 13.25H9.9", 1.65),
    "code": '<path stroke-width="2.25" d="M6 6.8L.8 12L6 17.2 M14.6 3.5L9.4 20.5 M18 6.8L23.2 12L18 17.2"/>',
    "search": ('<circle stroke-width="2.5" cx="9.85" cy="9.85" r="7.05"/>'
               '<path stroke-width="3.25" d="M15.2 15.2L21 21"/>'),
    "exe": ('<rect x="2" y="3" width="20" height="18" rx="2.5"/><path d="M2 7.8H22"/>'
            '<path stroke-width="1.35" d="M8 11.4H5V17.5H8 M5 14.45H7.5 M10.45 11.4L13.55 17.5 '
            'M10.45 17.5L13.55 11.4 M19 11.4H16V17.5H19 M16 14.45H18.5"/>'),
    "compare": '<path d="M2.5 8H21.5 M17 3.5L21.5 8L17 12.5 M21.5 16H2.5 M7 11.5L2.5 16L7 20.5"/>',
    "python": (f'<g fill="currentColor" stroke="none" fill-rule="evenodd"><path d="{ヘビ}"/>'
               f'<path transform="rotate(180 12 12)" d="{ヘビ}"/></g>'),
}


@lru_cache(maxsize=40)
def 原図(種類, 色):
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{色}" '
           f'stroke-width="2.15" stroke-linecap="round" stroke-linejoin="round">'
           f'{記号[種類].replace("currentColor", 色)}</svg>')
    return QSvgRenderer(svg.encode())


class 飛び出すファイル(QWidget):
    def __init__(self, ボタン, 方向, 種類):
        super().__init__(ボタン.parentWidget())
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setFixedSize(48, 48)
        self.種類 = 種類
        self.絵 = 原図(種類, ボタン.palette().accent().color().name())
        self.起点 = ボタン.geometry().center()
        self.横 = 方向
        self.高さ = min(self.起点.y() - 24, 154 - abs(方向) * .39)
        self.進度 = 0.0
        if 画面の動き().有効:
            self.動き = QVariantAnimation(self, duration=680)
            self.動き.setStartValue(0.0)
            self.動き.setEndValue(1.0)
            self.動き.valueChanged.connect(self.移動)
            self.動き.finished.connect(self.deleteLater)
            self.移動(0.0)
            動きを開始(self.動き)
        else:
            self.移動(.55)
            QTimer.singleShot(380, self.deleteLater)
        self.show()

    def 移動(self, t):
        self.進度 = t
        x = self.起点.x() + self.横 * (1 - (1 - t) ** 2)
        y = self.起点.y() - self.高さ * (1 - (1 - 1.55 * t) ** 2)
        self.move(round(x - 24), round(y - 24))
        self.update()

    def paintEvent(self, event):
        t = self.進度
        with QPainter(self) as 筆:
            筆.translate(24, 24)
            筆.rotate(self.横 * .2 * t)
            筆.setOpacity(min(1, t / .16, (1 - t) / .32))
            半径 = 16 * (1 - (1 - min(t / .32, 1)) ** 3)
            self.絵.render(筆, QRectF(-半径, -半径, 2 * 半径, 2 * 半径))


class ロゴボタン(QAbstractButton):
    def __init__(self, ロゴ):
        super().__init__()
        self.setFixedSize(68, 68)
        self.setAccessibleName("DIVE ロゴ")
        self.setCursor(Qt.CursorShape.PointingHandCursor)
        self.ロゴ = ロゴ
        ロゴ.setParent(self)
        ロゴ.setGeometry(self.rect())
        ロゴ.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.向き = choice((-1, 1))
        self.距離 = 0
        self.残り = []
        self.前回 = None
        self.clicked.connect(self.飛ばす)

    def 飛ばす(self):
        if not self.残り:
            self.残り = list(記号)
            shuffle(self.残り)
            # 一巡した直後も同じアイコンを連続させない。
            if self.残り[-1] == self.前回:
                self.残り.reverse()
        self.前回 = self.残り.pop()
        # 連打でも直前のアイコンと重ならないように、左右へ扇状に出す。
        距離 = (64, 142, 26, 102, 178)
        飛び出すファイル(self, self.向き * 距離[self.距離], self.前回)
        self.向き *= -1
        if self.向き > 0:
            self.距離 = (self.距離 + 1) % len(距離)

    def paintEvent(self, event):
        if self.hasFocus() and self.window().testAttribute(Qt.WidgetAttribute.WA_KeyboardFocusChange):
            with QPainter(self) as 筆:
                筆.setPen(QPen(self.palette().accent().color(), 1, Qt.PenStyle.DotLine))
                筆.drawRoundedRect(self.rect().adjusted(1, 1, -1, -1), 8, 8)


class グリッチ演出(QWidget):
    """切り替え直前の画面を横帯に分け、色ずれと位置ずれを順に収める。"""

    def __init__(self, 画面, ロゴ):
        super().__init__(画面)
        self.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        self.setGeometry(画面.rect())
        中心 = ロゴ.mapTo(画面, ロゴ.rect().center()).y()
        高さ = self.height()
        self.帯 = ((高さ * .12, 7, -.7), (高さ * .25, 18, .6), (高さ * .36, 3, -1.4),
                  (高さ * .54, 12, -.8), (高さ * .65, 26, .5), (高さ * .8, 5, 1.1),
                  (高さ * .9, 10, -.6), (中心 - 21, 21, 1.25), (中心 + 4, 8, -.65))
        self.赤 = 画面.grab()
        self.青緑 = self.赤.copy()
        for 画像, 色 in ((self.赤, Qt.GlobalColor.red), (self.青緑, Qt.GlobalColor.cyan)):
            with QPainter(画像) as 筆:
                筆.setCompositionMode(QPainter.CompositionMode.CompositionMode_Multiply)
                筆.fillRect(self.rect(), 色)
        self.動き = QVariantAnimation(self, duration=420)
        self.動き.setStartValue(0)
        self.動き.setEndValue(10)
        self.動き.valueChanged.connect(self.update)
        self.動き.finished.connect(self.deleteLater)
        self.show()
        動きを開始(self.動き)

    def paintEvent(self, event):
        コマ = self.動き.currentValue()
        # ロゴ付近に太いずれ、上下に細い走査線。最後は1pxずつ元の位置に戻す。
        振幅 = (8, 18, -11, -7, 12, -6, -3, 4, 2, 1, 0)[コマ]
        if not 振幅:
            return
        分離 = max(1, round(abs(振幅) / 3))
        with QPainter(self) as 筆:
            for y, 幅, 倍率 in self.帯:
                上 = round(y + 倍率 * 振幅 * .6)
                高さ = max(1, round(幅 * (1 - コマ / 10)))
                横 = round(倍率 * 振幅)
                余白 = abs(横) + 分離
                筆.setClipRect(余白, 上, self.width() - 2 * 余白, 高さ)
                筆.setCompositionMode(QPainter.CompositionMode.CompositionMode_SourceOver)
                筆.drawPixmap(横 - 分離, 0, self.赤)
                筆.setCompositionMode(QPainter.CompositionMode.CompositionMode_Plus)
                筆.drawPixmap(横 + 分離, 0, self.青緑)
                筆.fillRect(0, 上, self.width(), 1, QColor(0, 128, 255, 100 - 10 * コマ))
