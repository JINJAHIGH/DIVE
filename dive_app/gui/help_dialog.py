"""画面操作とコピーできるCLI例を表示する。"""

from pathlib import Path

from PySide6.QtGui import QPalette
from PySide6.QtWidgets import QDialog, QLineEdit, QTextBrowser, QVBoxLayout

from ..help_content import ガイド
from .animated_widgets import タブウィジェット
from .icon_button import コピーボタン
from .widgets import パネル, ボタン, ラベル, 横並び


class 使い方画面(QDialog):
    def __init__(self, 親):
        super().__init__(親)
        self.setWindowTitle("DIVE | 使い方・CLI")
        self.resize(820, 650)
        配置 = QVBoxLayout(self)
        タブ = タブウィジェット()
        配置.addWidget(タブ, 1)
        本文欄 = QTextBrowser()
        本文欄.setSearchPaths([str(Path(__file__).absolute().parents[1] / "assets/help")])
        配色 = 本文欄.palette()
        見出し背景 = 配色.color(QPalette.ColorRole.Highlight).name()
        枠 = 配色.color(QPalette.ColorRole.Mid).name()
        本文欄.document().setDefaultStyleSheet(
            f"th {{ background-color: {見出し背景}; }} td, th {{ border: 1px solid {枠}; }}"
        )
        本文欄.document().setDocumentMargin(22)
        本文欄.setHtml('<a name="top"></a>' + ガイド)
        タブ.addTab(本文欄, "使い方")
        CLI, 例欄 = パネル(余白=18)
        タブ.addTab(CLI, "コマンドライン")
        for 説明, 例 in (
            ("抽出", r'.\DIVE.exe extract "C:\Work\売上.xlsm" -o "C:\Work\結果"'),
            ("抽出情報を取得", r'.\DIVE.exe inspect "C:\Work\売上.xlsm" --tsv "C:\Work\情報.tsv"'),
            ("比較してHTMLに保存", r'.\DIVE.exe compare "旧.xlsm" "新.xlsm" --html "比較.html"'),
            ("比較ページを起動", r'.\DIVE.exe gui --page compare "旧.xlsm" "新.xlsm"'),
        ):
            例欄.addWidget(ラベル(説明, "section"))
            欄 = QLineEdit(例)
            欄.setReadOnly(True)
            横並び(例欄, 欄, コピーボタン("コマンドをコピー", 欄.text))
        本文 = ラベル("引数の一覧は DIVE.exe --help、各コマンドの引数は DIVE.exe compare --help のように確認できます。")
        本文.setWordWrap(True)
        例欄.addWidget(本文)
        例欄.addStretch()
        横並び(配置, None, ボタン("閉じる", self.accept, 強調=True))
