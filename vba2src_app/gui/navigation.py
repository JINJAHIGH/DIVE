"""ページとタブの移動履歴をウィンドウ内で管理する。"""

from PySide6.QtCore import QEvent, QObject, QPoint, Qt
from PySide6.QtGui import QCursor
from PySide6.QtWidgets import (
    QAbstractButton,
    QApplication,
    QComboBox,
    QDialog,
    QFileDialog,
    QInputDialog,
    QLabel,
    QLineEdit,
    QPushButton,
    QTabWidget,
    QToolTip,
    QWidget,
)
from shiboken6 import isValid

from .icon_button import 丸アイコンボタン
from .toast import 通知一覧
from .widgets import ページ見出し


class 画面履歴(QObject):
    def __init__(self, window):
        super().__init__(window)
        self.window = window
        self.pages = window.ページ
        self.history = []
        self.index = -1
        self.restoring = False
        self.buttons = []
        self.watched = set()
        for step, icon, title in ((-1, "chevron-left", "戻る"), (1, "chevron-right", "進む")):
            button = 丸アイコンボタン(icon, title, lambda checked=False, n=step: self.移動(n))
            button.setParent(self.pages)
            self.buttons.append(button)
        self.ウィンドウボタン = {}
        for action, icon, title in (
            ("minimize", "minus", "最小化"),
            ("maximize", "window-maximize", "最大化"),
            ("close", "xmark", "閉じる"),
        ):
            button = 丸アイコンボタン(
                icon, title, lambda checked=False, a=action: window.ウィンドウ操作(a),
                ホバー背景=action == "maximize", ホバー色="#e33641" if action == "close" else None,
            )
            # 抽出処理中にページが無効になっても、ウィンドウ操作は残す。
            button.setParent(self.pages.parentWidget())
            self.ウィンドウボタン[action] = button
        self.ウィンドウ操作を更新()
        self.通知一覧 = 通知一覧(self.pages, window.画面通知.履歴)
        self.通知ボタン = 丸アイコンボタン("bell", "通知履歴", self.通知一覧.切替, アイコンサイズ=18, ホバー背景=False)
        self.通知ボタン.setParent(self.pages)
        self.記録()
        QApplication.instance().installEventFilter(self)

    def ウィンドウ操作を更新(self):
        button = self.ウィンドウボタン["maximize"]
        icon, title = ("window-restore", "元のサイズに戻す") if self.window.最大化中() else ("window-maximize", "最大化")
        if button.アイコン != icon:
            button.表示を設定(icon, title)

    def 記録(self, *_):
        if self.restoring:
            return
        page = self.pages.currentWidget()
        tabs = []
        for tab in page.findChildren(QTabWidget):
            if tab not in self.watched:
                self.watched.add(tab)
                tab.currentChanged.connect(self.記録)
            if tab.isVisibleTo(page) and tab.currentIndex() >= 0:
                tabs.append((tab, tab.currentIndex()))
        state = (self.pages.currentIndex(), tuple(tabs))
        if self.index < 0 or self.history[self.index] != state:
            self.index += 1
            self.history[self.index:] = [state]
        self.配置()

    def 配置(self):
        self.buttons[0].setEnabled(self.index > 0)
        self.buttons[1].setEnabled(self.index + 1 < len(self.history))
        compact = self.pages.width() < 620
        size, spacing = (26, 2) if compact else (32, 6)
        x = self.pages.width() - (16 if compact else 24)
        for group in (self.ウィンドウボタン.values(), (self.通知ボタン,), self.buttons):
            for button in reversed(group):
                button.setFixedSize(size, size)
                x -= size
                pos = QPoint(x, 32 - size // 2)
                button.move(pos if button.parentWidget() is self.pages else self.pages.mapToParent(pos))
                button.raise_()
                x -= spacing
            x -= spacing
        heading = self.pages.currentWidget().findChild(ページ見出し)
        if heading is not None:
            heading.操作欄に合わせる(x)
        if isValid(self.通知一覧) and not self.通知一覧.isHidden():
            self.通知一覧.配置()

    def 移動(self, step):
        if not self.pages.isEnabled() or self.restoring:
            return
        self.restoring = True
        try:
            i = self.index + step
            while 0 <= i < len(self.history):
                page, tabs = self.history[i]
                if all(idx < tab.count() and tab.isTabEnabled(idx) for tab, idx in tabs):
                    self.index = i
                    self.window.画面を切り替える(page)
                    for tab, idx in tabs:
                        tab.setCurrentIndex(idx)
                    break
                i += step
        finally:
            self.restoring = False
            self.配置()

    def eventFilter(self, obj, event):
        kind = event.type()
        if (kind in (QEvent.Type.KeyPress, QEvent.Type.MouseButtonPress) and isValid(self.通知一覧)
                and not self.通知一覧.isHidden() and isinstance(obj, QWidget) and obj.window() is self.window):
            if kind == QEvent.Type.KeyPress and event.key() == Qt.Key_Escape:
                self.通知一覧.hide()
                return True
            if (kind == QEvent.Type.MouseButtonPress and obj not in (self.通知一覧, self.通知ボタン)
                    and not self.通知一覧.isAncestorOf(obj)):
                self.通知一覧.hide()
        # 標準の入力・確認ダイアログも、Enterで既定ボタンを押さない。
        if (kind == QEvent.Type.KeyPress and isinstance(obj, (QDialog, QPushButton, QLineEdit, QComboBox))
                and event.key() in (Qt.Key.Key_Return, Qt.Key.Key_Enter)):
            dialog = obj.window()
            if isinstance(dialog, QDialog) and not isinstance(dialog, QFileDialog):
                owner = dialog.parentWidget()
                while owner and owner is not self.window:
                    owner = owner.parentWidget()
                if owner and isinstance(dialog, QInputDialog) and isinstance(obj, (QLineEdit, QComboBox)):
                    if (not event.isAutoRepeat() and event.modifiers() & ~Qt.KeypadModifier == Qt.ControlModifier):
                        dialog.accept()
                    event.accept()
                    return True
                if owner and isinstance(obj, (QDialog, QPushButton)):
                    event.accept()
                    return True
        if obj is self.pages and kind in (QEvent.Type.Resize, QEvent.Type.Move, QEvent.Type.Show):
            self.配置()
        elif kind == QEvent.Type.Enter and isinstance(obj, (QAbstractButton, QComboBox, QLabel)) and obj.toolTip():
            QToolTip.showText(QCursor.pos(), obj.toolTip(), obj)
        elif kind == QEvent.Type.MouseButtonPress and isinstance(obj, QWidget) and obj.window() is self.window:
            if event.button() in (Qt.MouseButton.BackButton, Qt.MouseButton.ForwardButton):
                self.移動(-1 if event.button() == Qt.MouseButton.BackButton else 1)
                return True
        return False
