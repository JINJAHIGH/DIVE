"""既定の保存先、外観、書体と既存の利用者設定を編集する。"""

import os
from dataclasses import replace
from subprocess import SubprocessError

from PySide6.QtCore import QSignalBlocker, Qt
from PySide6.QtGui import QColor, QFont, QFontInfo
from PySide6.QtWidgets import (
    QColorDialog,
    QComboBox,
    QFileDialog,
    QFontComboBox,
    QFormLayout,
    QFrame,
    QHBoxLayout,
    QLineEdit,
    QSizePolicy,
    QSpinBox,
)

from .. import APP_FULL_NAME, __version__
from ..paths import 結果フォルダ名
from ..preferences import (
    GUI設定,
    テーマ一覧,
    個人設定を書き出す,
    個人設定を読み込む,
    個人設定名,
    季節テーマ一覧,
    既定名,
    設定を保存,
)
from .about_logo import グリッチ演出, ロゴボタン
from .animated_widgets import チェックボックス, トグル
from .color_picker import 色を表示, 色候補
from .icon_button import アイコンラベル
from .launcher import 起動アニメーションを再生
from .log_view import ログ画面
from .motion import 画面の動き
from .password_settings import 候補設定
from .settings_panel import 設定パネル
from .startup import 自動起動の登録を書き込む, 自動起動の登録を読む
from .style import コード書体, 標準画面書体
from .toast import 画面通知
from .widgets import (
    ツールロゴ,
    パス入力値,
    パス欄,
    パネル,
    ヘルプボタン,
    ボタン,
    ラベル,
    実行キー,
    横並び,
)


def 設定グループ(配置, 見出し):
    配置.addWidget(ラベル(見出し, "section"))
    枠, 内容 = パネル(余白=16, 種類="card")
    内容.setSpacing(12)
    配置.addWidget(枠)
    return 内容


def 起動スイッチ(見出し, 説明, 印, 色):
    部品 = トグル("", 右寄せ=True)
    部品.setAccessibleName(見出し)
    部品.setAccessibleDescription(説明)
    部品.setSizePolicy(QSizePolicy.Policy.Expanding, QSizePolicy.Policy.Preferred)
    行 = QHBoxLayout(部品)
    行.setContentsMargins(0, 0, 54, 0)
    行.setSpacing(12)
    台, 中 = パネル(余白=7, 種類="settingsIcon")
    台.setFixedSize(32, 32)
    台.setStyleSheet(f"QFrame#settingsIcon {{ background: {色}; border-radius: 9px; }} QLabel {{ color: white; }}")
    中.addWidget(アイコンラベル(印))
    文, 欄 = パネル(余白=0)
    欄.setSpacing(5)
    欄.addWidget(ラベル(見出し, "section"))
    補足 = ラベル(説明, "hint")
    補足.setWordWrap(True)
    欄.addWidget(補足)
    for 子 in (台, 文):
        子.setAttribute(Qt.WidgetAttribute.WA_TransparentForMouseEvents)
        行.addWidget(子)
    return 部品


class 設定画面(設定パネル):
    def __init__(self, 親, 設定, 確定):
        super().__init__(親)
        self.確定 = 確定
        self.保存済み = 設定
        配置 = self.操作
        タブ = self.タブ

        def ページ(名前, 印):
            部品, 欄 = パネル()
            欄.setContentsMargins(30, 16, 30, 20)
            self.ページを追加(名前, 印, 部品)
            return 欄

        def 区切り(layout, title):
            label = ラベル(title, "section")
            label.setStyleSheet("border-bottom:1px solid palette(mid); padding:6px 0 4px;")
            layout.addWidget(label)

        from .sql_settings import SQL設定欄

        内容 = ページ("基本", "gear")
        外観配置 = ページ("外観", "window-split")
        self.SQL = SQL設定欄()
        self.SQL.layout().setContentsMargins(30, 16, 30, 20)
        self.SQLページ = self.ページを追加("SQL", "database", self.SQL, 区切り=True)
        解析内容 = ページ("出力", "folder")
        履歴欄 = ページ("履歴", "clock")
        panel = 設定グループ(履歴欄, "履歴の保存")
        self.履歴を保存 = トグル("履歴機能を有効にする")
        panel.addWidget(self.履歴を保存)
        self.履歴日数 = QSpinBox()
        self.履歴件数 = QSpinBox()
        for field, maximum, unit, title in (
            (self.履歴日数, 365, " 日", "保存期間"),
            (self.履歴件数, 200, " 件", "ページごとの上限"),
        ):
            field.setRange(1, maximum)
            field.setSuffix(unit)
            field.setMinimumWidth(110)
            field.setAccessibleName(title)
            横並び(panel, ラベル(title), field, None)
        履歴欄.addSpacing(10)
        panel = 設定グループ(履歴欄, "履歴の管理")
        info = ラベル("履歴には入力パス・検索語・SQLの接続名やオブジェクト名が含まれます。保存をオフにしても既存の履歴は残ります。"
                   "保存期間や件数を減らすと、保存時に上限を超えた履歴が削除されます。", "muted")
        info.setWordWrap(True)
        panel.addWidget(info)
        横並び(panel, ボタン("すべての履歴を消去", self.clear_history), None)
        履歴欄.addStretch()
        self.保護設定 = 候補設定(設定.VBA候補)
        self.保護設定.layout().setContentsMargins(30, 16, 30, 20)
        self.ページを追加("定型パスワード", "lock", self.保護設定)
        self.ログ = None
        ログ枠, self.log_layout = パネル()
        self.log_layout.setContentsMargins(16, 16, 16, 20)
        self.log_page = self.ページを追加("ログ", "file-lines", ログ枠, 区切り=True)
        タブ.currentChanged.connect(self.load_log)

        def help_row(widget, description):
            横並び(解析内容, widget, ヘルプボタン(widget.text(), description), None)

        title = "既定の出力先フォルダ"
        help_row(ラベル(title, "section"), "出力画面を開いたときに入力されるフォルダです。出力時にも変更できます。")
        self.保存先 = パス欄(解析内容, title, 出力先=True, 見出し=False)
        help_row(ラベル("既定の出力フォルダ・ファイル名", "section"),
                 "機能ごとに、固定の文字と日時などのタグを組み合わせて指定します。\n\n同じ名前がある場合は連番を付けます。")
        self.names = {}
        form = QFormLayout()
        解析内容.addLayout(form)
        for key, label in (("出力フォルダ名", "抽出・フォルダ"), ("抽出HTML名", "抽出・HTML"),
                           ("比較フォルダ名", "比較・フォルダ"), ("比較HTML名", "比較・HTML"),
                           ("検索フォルダ名", "検索・フォルダ"), ("GitHTML名", "Git・HTML"),
                           ("テキスト変更前名", "テキスト比較・変更前"),
                           ("テキスト変更後名", "テキスト比較・変更後"),
                           ("テキストHTML名", "テキスト比較・HTML"),
                           ("SQL定義フォルダ名", "SQL定義・フォルダ"),
                           ("SQL定義HTML名", "SQL定義・HTML"),
                           ("SQL比較フォルダ名", "SQL比較・フォルダ"),
                           ("SQL比較HTML名", "SQL比較・HTML"),
                           ("権限ログ名", "SQL権限・Markdown"),
                           ("移行フォルダ名", "SQL移行・フォルダ"),
                           ("移行Excel名", "SQL移行・Excel"),
                           ("移行ひな形名", "SQL移行・ひな形"),
                           ("実行ログ名", "実行ログ"),
                           ("設定ファイル名", "個人設定・JSON"),
                           ):
            field = QLineEdit()
            field.setPlaceholderText(既定名[key])
            field.setAccessibleName(label)
            if key == "権限ログ名":
                field.setToolTip("権限設定の証跡をMarkdown形式（.md）で保存します。")
            form.addRow(label, field)
            self.names[key] = field
        hint = ラベル("任意の文字に {filename} ファイル名、{stem} 拡張子なし、{ext} 拡張子、{user} ユーザー名、"
                  "{YYYYMMDD} 日付、{HHmmss} 時刻を組み合わせます。空欄は既定名を使用します。", "hint")
        hint.setWordWrap(True)
        解析内容.addWidget(hint)
        区切り(解析内容, "出力後の動作")
        self.open_html = チェックボックス("HTML出力完了後にファイルを開く")
        self.open_folder = チェックボックス("全ファイル出力完了後にフォルダを開く")
        help_row(self.open_html, "出力したHTMLを既定のブラウザーで開きます。")
        help_row(self.open_folder, "全ファイル出力の完了時に保存先を開きます。")
        区切り(解析内容, "Officeファイルの解析")
        self.シートを含む = チェックボックス("Excelシートの内容を取得する")
        help_row(self.シートを含む, "対応するExcelファイルからセルの値、数式、保護設定などを取得します。")
        self.VBA保存差分を無視 = チェックボックス("ビルド毎に変わるVBA項目を無視する")
        help_row(self.VBA保存差分を無視, "VBAの保存やビルドで変化する項目を比較対象から除きます。")
        解析内容.addStretch()
        外観欄 = 設定グループ(外観配置, "画面と配色")
        self.pin = トグル("サイドバーの展開を固定する")
        外観欄.addWidget(self.pin)
        配色欄 = QFormLayout()
        配色欄.setRowWrapPolicy(QFormLayout.RowWrapPolicy.WrapLongRows)
        配色欄.setVerticalSpacing(12)
        外観欄.addLayout(配色欄)
        self.外観 = QComboBox()
        self.外観.setAccessibleName("テーマ")
        self.外観.setMinimumWidth(190)
        for key, name in テーマ一覧.items():
            self.外観.addItem(name, key)
        配色欄.addRow("テーマ", self.外観)
        self.季節テーマ = QComboBox()
        self.季節テーマ.setAccessibleName("季節テーマ")
        self.季節テーマ.setMinimumWidth(190)
        for key, name in 季節テーマ一覧.items():
            self.季節テーマ.addItem(name, key)
        配色欄.addRow("季節テーマ", self.季節テーマ)
        self.色ボタン = 色候補((("ブルー", "#0065ce"), ("バイオレット", "#7952dc"), ("ピンク", "#d33d91"),
                            ("レッド", "#ce3747"), ("オレンジ", "#e07819"), ("グリーン", "#16824d"),
                            ("ティール", "#00858c")), self.色を選ぶ)
        self.カスタム = ボタン("カスタム…", self.色を指定)
        self.色コード = ラベル("")
        選択, 色欄 = パネル(余白=0)
        横並び(色欄, *self.色ボタン.values(), self.カスタム, self.色コード, None).setSpacing(6)
        配色欄.addRow("アクセントカラー", 選択)
        self.アニメーション = トグル("アニメーションを有効にする")
        外観欄.addWidget(self.アニメーション)
        外観配置.addSpacing(10)
        外観欄 = 設定グループ(外観配置, "フォントとサイズ")
        self.書体欄 = []
        for 名前, 最小, 最大 in (("画面", 9, 14), ("コード", 8, 24)):
            書体 = QFontComboBox()
            書体.setMinimumWidth(215)
            サイズ = QSpinBox()
            サイズ.setRange(最小, 最大)
            サイズ.setSuffix(" pt")
            横並び(外観欄, ラベル(名前), 書体, サイズ, None)
            self.書体欄.append((書体, サイズ))
        外観配置.addSpacing(10)
        外観欄 = 設定グループ(外観配置, "比較時に「差分のみ表示」をオンにする対象")
        self.表のみ = チェックボックス("表データ（シート・JSON・CSV など）")
        self.コードのみ = チェックボックス("コード（VBA・SQL など）")
        横並び(外観欄, self.表のみ, self.コードのみ, None)
        外観配置.addStretch()
        起動欄 = 設定グループ(内容, "起動とアップデート")
        self.自動更新確認 = 起動スイッチ("アップデートの自動確認", "バックグラウンドで定期的にアップデートを確認します。",
                                        "arrows-rotate", "#237bef")
        起動欄.addWidget(self.自動更新確認)
        self.自動起動 = None
        if os.name == "nt":
            線 = QFrame()
            線.setObjectName("settingsRule")
            線.setFixedHeight(1)
            起動欄.addWidget(線)
            self.自動起動 = 起動スイッチ("PC立ち上げ時に起動", "Windowsへのサインイン時にDIVEを起動します。",
                                     "power", "#159769")
            起動欄.addWidget(self.自動起動)
            try:
                self.自動起動.setChecked(自動起動の登録を読む())
            except OSError:
                self.自動起動.setEnabled(False)
                self.自動起動.setToolTip("Windowsの自動起動設定を読み込めません。")
            self.original_startup = self.自動起動.isChecked()
        内容.addSpacing(12)
        引継欄 = 設定グループ(内容, "個人設定の引き継ぎ")
        横並び(引継欄, ボタン("インポート", self.import_settings), ボタン("エクスポート", self.export_settings), None)
        引継欄.addWidget(ラベル("インポートした内容は「保存」で反映されます。", "hint"))
        内容.addSpacing(12)
        出力欄 = 設定グループ(内容, "エクスポートに含める項目")
        self.include_passwords = チェックボックス("定型パスワード（平文）")
        self.include_passwords.setChecked(True)
        self.include_passwords.setToolTip("含める場合、パスワードは平文で保存されます。")
        出力欄.addWidget(self.include_passwords)
        self.pending_history = None
        self.include_history = チェックボックス("実行履歴（パス・検索語・SQLの実行条件）")
        出力欄.addWidget(self.include_history)
        内容.addStretch()

        self.案内 = ラベル("", "muted")
        self.案内.setWordWrap(True)
        self.案内.setMaximumHeight(64)
        初期化ボタン = ボタン("既定値", self.初期化)
        初期化ボタン.setObjectName("resetDefaults")
        for 欄 in (self.保存先, *self.names.values(), self.履歴日数, self.履歴件数,
                  self.SQL.名前, self.SQL.住所, self.SQL.利用者, self.SQL.秘密, self.SQL.候補, self.SQL.ロール候補):
            実行キー(欄, self.保存)
        保存 = ボタン("保存", self.保存, 強調=True)
        保存.setMinimumWidth(90)
        行 = 横並び(配置, 初期化ボタン, self.案内, ボタン("キャンセル", self.reject), 保存)
        行.setStretch(1, 1)
        行.setSpacing(12)
        タブ.currentChanged.connect(lambda i: 初期化ボタン.setVisible(0 <= i < 6))
        self.設定を表示(設定)
        self.外観.currentIndexChanged.connect(lambda: self.即時反映(外観=self.外観.currentData()))
        self.季節テーマ.currentIndexChanged.connect(lambda: self.即時反映(季節テーマ=self.季節テーマ.currentData()))
        self.pin.toggled.connect(lambda 固定: self.即時反映(サイドバー固定=固定))
        self.通知 = 画面通知(self.カード, self.ログを選ぶ, ステータスバー=配置.parentWidget(),
                         履歴=親.画面通知.履歴, 分類="設定")
        self.情報通知 = self.通知
        情報, 情報欄 = パネル(余白=26)
        情報欄.setAlignment(Qt.AlignmentFlag.AlignVCenter)
        self.情報ロゴ = ロゴボタン(ツールロゴ())
        self.ロゴクリック数 = 0
        self.情報ロゴ.clicked.connect(self.ロゴを押した)
        中央 = Qt.AlignmentFlag.AlignHCenter
        情報欄.addWidget(self.情報ロゴ, alignment=中央)
        情報欄.addWidget(ラベル("DIVE", "aboutBrand"), alignment=中央)
        正式名称 = ラベル(APP_FULL_NAME)
        正式名称.setAlignment(Qt.AlignmentFlag.AlignCenter)
        正式名称.setWordWrap(True)
        情報欄.addWidget(正式名称)
        情報欄.addSpacing(12)
        情報欄.addWidget(ラベル(f"バージョン {__version__}", "muted"), alignment=中央)
        self.リリース日時 = ラベル(親.更新.日時表示)
        情報欄.addWidget(self.リリース日時, alignment=中央)
        親.更新.日時変更.connect(self.リリース日時.setText)
        確認 = ボタン("アップデートを確認", lambda: 親.更新.確認する(手動=True))
        確認.setObjectName("checkForUpdates")
        情報欄.addWidget(確認, alignment=中央)
        self.更新欄, 枠 = パネル(余白=2)
        self.更新印 = アイコンラベル("circle-check")
        self.更新印.setFixedSize(18, 18)
        self.更新結果 = ラベル("")
        self.更新結果.setWordWrap(True)
        self.再起動 = ボタン("再起動", self.新版を起動, 強調=True)
        横並び(枠, None, self.更新印, self.更新結果, self.再起動, None)
        情報欄.addWidget(self.更新欄)
        self.更新欄.hide()
        親.更新.手動結果.connect(self.確認結果を表示)
        self.ページを追加("DIVE について", "dive", 情報)
        self.開発ページ = None
        self.開発モードを反映()

    def ロゴを押した(self):
        self.ロゴクリック数 += 1
        有効 = self.保存済み.開発モード
        if self.ロゴクリック数 < (5 if 有効 else 10):
            return
        self.ロゴクリック数 = 0
        self.即時反映(開発モード=not 有効)
        if self.保存済み.開発モード != 有効:
            if not 有効 and 画面の動き().有効:
                グリッチ演出(self, self.情報ロゴ)
            self.開発モードを反映()
            self.案内.setText("開発モード OFF" if 有効 else "開発モード ON")

    def 開発モードを反映(self):
        有効 = self.保存済み.開発モード
        for ロゴ in (self.情報ロゴ.ロゴ, self.サイドロゴ):
            ロゴ.反転 = 有効
            ロゴ.update()
        if 有効 and self.開発ページ is None:
            部品, 欄 = パネル(余白=0)
            欄.setContentsMargins(30, 16, 30, 20)
            再生 = ボタン("起動アニメーションを再生", self.アニメーションを再生, 強調=True,
                        説明="設定を保存せずに閉じて、起動アニメーションを1回再生します。クリックかEscで終了できます。")
            欄.addWidget(再生, alignment=Qt.AlignmentFlag.AlignLeft)
            欄.addStretch()
            self.開発ページ = self.ページを追加("開発", "code", 部品)
        elif not 有効 and self.開発ページ is not None:
            for 演出 in self.findChildren(グリッチ演出):
                演出.hide()
                演出.deleteLater()
            self.末尾ページを削除()
            self.開発ページ = None

    def アニメーションを再生(self):
        親 = self.parentWidget()
        self.reject()
        try:
            起動アニメーションを再生(親)
        except (OSError, ValueError) as 例外:
            親.状態を表示(f"起動アニメーションを再生できませんでした。{例外}", 分類="設定", 水準="ERROR")

    def 確認結果を表示(self, 印, 文, 版):
        self.新版 = 版
        self.更新印.setText(印)
        self.更新結果.setMinimumWidth(min(340, self.更新結果.fontMetrics().horizontalAdvance(文) + 4))
        self.更新結果.setText(文)
        self.再起動.setVisible(版 is not None)
        self.更新欄.show()

    def 新版を起動(self):
        self.accept()
        self.parent().更新.再起動する(self.新版)

    def load_log(self, index):
        if self.タブ.widget(index) is self.log_page and self.ログ is None:
            parent = self.parent()
            self.ログ = ログ画面(parent.実行ログ, 別窓を開く=parent.ログを開く)
            self.ログ.layout().setContentsMargins(0, 0, 0, 0)
            self.log_layout.addWidget(self.ログ)

    def ログを選ぶ(self):
        self.タブ.setCurrentWidget(self.log_page)

    def エラーを表示(self, 本文):
        self.案内.setText(本文)
        self.parent().状態を表示(本文, 分類="設定", 水準="ERROR", 通知=False)
        self.通知.表示(本文, "ERROR")

    def clear_history(self):
        if self.確認("履歴を消去", "抽出・比較・検索・SQL定義取得の履歴を今すぐすべて消去しますか？"):
            try:
                self.parent().clear_history()
            except OSError as error:
                self.エラーを表示(f"一部の履歴を消去できませんでした。{error}")
            else:
                self.案内.setText("すべての実行履歴を消去しました。")

    def show_history(self, settings):
        self.履歴を保存.setChecked(settings.履歴を保存)
        self.履歴日数.setValue(settings.履歴日数)
        self.履歴件数.setValue(settings.履歴件数)

    def 更新設定を表示(self, 設定):
        self.自動更新確認.setChecked(設定.自動更新確認)

    def 設定を表示(self, 設定):
        self.SQL.表示(設定.SQL接続, 設定.SQLスキーマ候補, 設定.SQL権限ロール候補)
        self.更新設定を表示(設定)
        with QSignalBlocker(self.pin):
            self.pin.setChecked(設定.サイドバー固定)
        self.show_history(設定)
        self.シートを含む.setChecked(設定.シートを含む)
        self.VBA保存差分を無視.setChecked(設定.VBA保存差分を無視)
        self.アニメーション.setChecked(設定.アニメーション)
        self.表のみ.setChecked(設定.表の差分のみ)
        self.コードのみ.setChecked(設定.コードの差分のみ)
        self.保存先.setText(設定.保存先)
        self.show_output(設定)
        self.テーマ表示(設定.外観)
        self.季節テーマ表示(設定.季節テーマ)
        self.フォントを表示(設定)
        self.色を表示(設定.アクセントカラー)

    def 色を選ぶ(self, value):
        self.色を表示(value)
        self.即時反映(アクセントカラー=self.アクセントカラー)

    def 色を表示(self, value):
        self.アクセントカラー = value.lower()
        色を表示(self.色ボタン, self.カスタム, self.色コード, self.アクセントカラー)

    def 色を指定(self):
        color = QColorDialog.getColor(QColor(self.アクセントカラー), self, "アクセントカラーを選択")
        if color.isValid():
            self.色を選ぶ(color.name())

    def テーマ表示(self, theme):
        with QSignalBlocker(self.外観):
            self.外観.setCurrentIndex(self.外観.findData(theme))

    def 季節テーマ表示(self, theme):
        with QSignalBlocker(self.季節テーマ):
            self.季節テーマ.setCurrentIndex(self.季節テーマ.findData(theme))

    def 即時反映(self, **変更):
        設定 = replace(self.保存済み, **変更)
        if 設定 == self.保存済み:
            return
        try:
            設定を保存(設定)
        except OSError as 例外:
            if "アクセントカラー" in 変更:
                self.色を表示(self.保存済み.アクセントカラー)
            if "サイドバー固定" in 変更:
                with QSignalBlocker(self.pin):
                    self.pin.setChecked(self.保存済み.サイドバー固定)
            if "外観" in 変更:
                self.テーマ表示(self.保存済み.外観)
            if "季節テーマ" in 変更:
                self.季節テーマ表示(self.保存済み.季節テーマ)
            対象 = "開発モード" if "開発モード" in 変更 else "外観"
            self.エラーを表示(f"{対象}を保存できませんでした。{例外}")
            return
        self.保存済み = 設定
        self.案内.clear()
        self.確定(設定)

    def フォントを初期化(self):
        self.フォントを表示(GUI設定())

    def フォントを表示(self, 設定):
        初期画面 = 標準画面書体()
        初期コード = QFontInfo(コード書体(GUI設定())).family()
        for (書体, サイズ), (名前, 値) in zip(self.書体欄, (
            (設定.画面フォント or 初期画面, 設定.画面サイズ),
            (設定.コードフォント or 初期コード, 設定.コードサイズ),
        ), strict=True):
            書体.setCurrentFont(QFont(名前))
            サイズ.setValue(値)
        # 設定画面を開くだけで既定指定を保存済みの個別指定に置き換えない。
        self.既定書体 = tuple(
            QFontInfo(QFont(名前)).family() for 名前 in (初期画面, 初期コード)
        )

    def 初期化(self):
        tab = self.タブ.tabText(self.タブ.currentIndex())
        注意 = " 固定、テーマ、季節テーマ、アクセントカラーはすぐに反映されます。" if tab == "外観" else ""
        if not self.確認("既定値に戻す", f"「{tab}」の設定を既定値に戻しますか？{注意}"):
            return
        self.案内.clear()
        defaults = GUI設定()
        if tab == "基本":
            self.更新設定を表示(defaults)
            self.include_history.setChecked(False)
            self.include_passwords.setChecked(True)
            if self.自動起動 is not None and self.自動起動.isEnabled():
                self.自動起動.setChecked(False)
        elif tab == "外観":
            self.表のみ.setChecked(defaults.表の差分のみ)
            self.コードのみ.setChecked(defaults.コードの差分のみ)
            self.アニメーション.setChecked(defaults.アニメーション)
            self.pin.setChecked(defaults.サイドバー固定)
            self.フォントを初期化()
            self.色を選ぶ(defaults.アクセントカラー)
            self.外観.setCurrentIndex(self.外観.findData(defaults.外観))
            self.季節テーマ.setCurrentIndex(self.季節テーマ.findData(defaults.季節テーマ))
        elif tab == "履歴":
            self.show_history(defaults)
        elif tab == "SQL":
            self.SQL.表示(None)
        elif tab == "出力":
            self.show_output(defaults)
            self.保存先.setText(defaults.保存先)
            self.シートを含む.setChecked(defaults.シートを含む)
            self.VBA保存差分を無視.setChecked(defaults.VBA保存差分を無視)
        elif tab == "定型パスワード":
            self.保護設定.初期化()

    def 確認(self, 題名, 本文):
        from .confirmation import 実行確認

        return 実行確認(self, 題名, 本文)

    def 入力値(self):
        (画面書体, 画面サイズ), (コード書体, コードサイズ) = (
            (名前 if 名前 != 既定 else "", サイズ.value())
            for (書体, サイズ), 既定 in zip(self.書体欄, self.既定書体, strict=True)
            for 名前 in (書体.currentFont().family(),)
        )
        return GUI設定(
            開発モード=self.保存済み.開発モード,
            SQL接続=self.SQL.値(),
            SQLスキーマ候補=self.SQL.スキーマ一覧(),
            SQL権限ロール候補=self.SQL.ロール一覧(),
            自動更新確認=self.自動更新確認.isChecked(), 表の差分のみ=self.表のみ.isChecked(), コードの差分のみ=self.コードのみ.isChecked(),
            サイドバー固定=self.pin.isChecked(),
            履歴を保存=self.履歴を保存.isChecked(), 履歴日数=self.履歴日数.value(), 履歴件数=self.履歴件数.value(),
            保存先=パス入力値(self.保存先), 外観=self.外観.currentData(), 季節テーマ=self.季節テーマ.currentData(),
            画面フォント=画面書体, 画面サイズ=画面サイズ,
            コードフォント=コード書体, コードサイズ=コードサイズ,
            VBA候補=self.保護設定.設定値(),
            シートを含む=self.シートを含む.isChecked(),
            VBA保存差分を無視=self.VBA保存差分を無視.isChecked(),
            アクセントカラー=self.アクセントカラー,
            アニメーション=self.アニメーション.isChecked(),
            HTMLを開く=self.open_html.isChecked(), 比較フォルダを開く=self.open_folder.isChecked(),
            **{key: field.text().strip() or 既定名[key] for key, field in self.names.items()},
        )

    def show_output(self, settings):
        for key, field in self.names.items():
            field.setText(getattr(settings, key))
        self.open_folder.setChecked(settings.比較フォルダを開く)
        self.open_html.setChecked(settings.HTMLを開く)

    def validate_names(self):
        for key, field in self.names.items():
            try:
                結果フォルダ名("example.xlsm", field.text().strip() or 既定名[key])
            except ValueError:
                self.タブ.setCurrentIndex(3)
                field.setFocus()
                self.エラーを表示(f"{field.accessibleName()}のタグと波括弧を確認してください。")
                return False
        return True

    def export_settings(self):
        if not self.validate_names():
            return
        path, _ = QFileDialog.getSaveFileName(self, "個人設定をエクスポート", 個人設定名(self.names["設定ファイル名"].text().strip()), "JSON (*.json)")
        if path:
            try:
                startup = self.自動起動.isChecked() if self.自動起動 and self.自動起動.isEnabled() else None
                from .recent import history_data
                settings = self.入力値()
                history = history_data(settings) if self.include_history.isChecked() else None
                個人設定を書き出す(path, settings, startup, self.include_passwords.isChecked(), history=history)
                self.案内.setText("個人設定をエクスポートしました。")
            except (OSError, ValueError, RecursionError) as error:
                self.エラーを表示(str(error))

    def import_settings(self):
        path, _ = QFileDialog.getOpenFileName(self, "個人設定をインポート", "", "JSON (*.json)")
        if not path:
            return
        try:
            settings, startup, self.pending_history = 個人設定を読み込む(path, self.入力値(), with_history=True)
        except (ValueError, OSError, RecursionError) as error:
            self.エラーを表示(f"個人設定を読み込めません。{error}")
            return
        self.設定を表示(settings)
        self.保護設定.候補 = list(self.保護設定.既定 if settings.VBA候補 is None else settings.VBA候補)
        self.保護設定.一覧を更新()
        if self.自動起動 and isinstance(startup, bool):
            self.自動起動.setChecked(startup)
        self.案内.setText("「保存」で履歴を既存の履歴に統合します。" if self.pending_history
                      else "読み込みました。設定を確認して「保存」を押してください。")

    def 保存(self):
        if not self.validate_names():
            return
        try:
            設定 = self.入力値()
        except ValueError as 例外:
            self.タブ.setCurrentWidget(self.SQLページ)
            self.エラーを表示(str(例外))
            return
        try:
            設定を保存(設定)
        except OSError as 例外:
            self.エラーを表示(f"設定を保存できませんでした。{例外}")
            return
        try:
            if self.自動起動 is not None and self.自動起動.isEnabled():
                if self.自動起動.isChecked() != self.original_startup:
                    自動起動の登録を書き込む(self.自動起動.isChecked())
                elif self.original_startup:
                    自動起動の登録を書き込む(True, 更新のみ=True)
        except (OSError, SubprocessError, ValueError) as 例外:
            self.parent().実行ログ.例外("設定", 例外)
            注意 = ""
            try:
                設定を保存(self.保存済み)
            except OSError:
                注意 = " その他の設定は保存されています。"
            self.エラーを表示(f"Windowsの自動起動設定を保存できませんでした。{例外}{注意}")
            return
        self.確定(設定)
        if self.pending_history:
            from .recent import merge_history
            merge_history(self.parent(), self.pending_history)
        self.accept()
