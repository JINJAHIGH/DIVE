"""Office入力の拡張子と、比較条件で使用する選択肢。"""

アプリ別拡張子 = {
    "Excel": (".xlsx", ".xlsm", ".xls", ".xlt", ".xla", ".xlsb", ".xltm", ".xlam", ".xltx"),
    "Word": (".docx", ".docm", ".dotx", ".dotm", ".doc", ".dot"),
    "Access": (".accdb", ".mdb"),
}
拡張子別アプリ = {拡張子: 名前 for 名前, 一覧 in アプリ別拡張子.items() for 拡張子 in 一覧}
対応拡張子 = frozenset(拡張子別アプリ)
比較モード一覧 = ("自動", "Officeファイル", "通常ファイル")
