"""旧ExcelのWorkbook / Bookストリームを、Officeを起動せず読み取る。"""

import io
import struct

import xlrd
from xlrd import biffh
from xlrd.formula import (
    FMLA_TYPE_ARRAY,
    FMLA_TYPE_CELL,
    FMLA_TYPE_NAME,
    FMLA_TYPE_SHARED,
    cellname,
    decompile_formula,
)

from .runtime import 例外を記録
from .worksheet import セル項目, 取得済み, 範囲項目

ブック保護項目 = {0x0012: "lockStructure", 0x0019: "lockWindows", 0x01AF: "lockRevision"}
シート保護項目 = {0x0012: "sheet", 0x0063: "objects", 0x00DD: "scenarios"}


class 保存用ブック(xlrd.Book):
    def names_epilogue(self):
        # xlrd 2.0.2 は通常ここで参照式を評価する。壊れた式が他シートの
        # 読み込みに影響しないように、適用範囲の解決と索引の作成だけを行う。
        for 定義 in self.name_obj_list:
            定義.evaluated = 1
        super().names_epilogue()


def BIFFを開く(データ):
    ブック = 保存用ブック()
    ブック.biff2_8_load(
        file_contents=データ, on_demand=True, ragged_rows=True, formatting_info=True, logfile=io.StringIO(),
    )
    ブック.biff_version = ブック.getbof(biffh.XL_WORKBOOK_GLOBALS)
    if ブック.biff_version not in (50, 70, 80):
        raise ValueError("BIFF_VERSION_UNSUPPORTED")
    ブック.parse_globals()
    ブック.nsheets = len(ブック.sheet_names())
    ブック._sheet_list = [None] * ブック.nsheets
    return ブック


def 保護設定を読む(種類, 本文, 項目, 設定):
    if 種類 in 項目:
        設定[項目[種類]] = "1" if struct.unpack_from("<H", 本文)[0] else "0"
    elif 種類 in (0x0013, 0x01BC):
        # 保存されているパスワード情報そのものは出力しない。
        名前 = "パスワード"
        if 項目 is ブック保護項目:
            名前 = "ブック保護パスワード" if 種類 == 0x0013 else "変更履歴保護パスワード"
        設定[名前] = "不明" if any(本文) else "なし"


def レコードを列挙(データ, 位置):
    """埋め込みグラフ等のサブストリームの内容とEOFを読み飛ばす。"""
    深さ = 0
    while 位置 + 4 <= len(データ):
        種類, 長さ = struct.unpack_from("<HH", データ, 位置)
        位置 += 4
        if 位置 + 長さ > len(データ):
            raise ValueError("BIFF_TRUNCATED")
        if 種類 in biffh.bofcodes:
            深さ += 1
        elif 種類 == biffh.XL_EOF:
            深さ -= 1
            if 深さ == 0:
                return
        elif 深さ == 1:
            yield 種類, データ[位置:位置 + 長さ]
        位置 += 長さ
    raise ValueError("BIFF_EOF_MISSING")


def シート目次(データ, ブック, 保護):
    for 種類, 本文 in レコードを列挙(データ, 0):
        if 種類 == biffh.XL_BOUNDSHEET:
            開始, 可視, 種別 = struct.unpack_from("<IBB", 本文)
            名前 = (
                biffh.unpack_unicode(本文, 6, lenlen=1) if ブック.biff_version >= 80
                else biffh.unpack_string(本文, 6, ブック.encoding)
            )
            yield 開始, 名前, ("visible", "hidden", "veryHidden")[可視 & 3], 種別
        else:
            保護設定を読む(種類, 本文, ブック保護項目, 保護)


def 保存値(種類, 値):
    if 種類 == xlrd.XL_CELL_TEXT:
        return {"型": "文字列", "値": 値}
    if 種類 == xlrd.XL_CELL_BOOLEAN:
        return {"型": "真偽値", "値": str(int(値))}
    if 種類 == xlrd.XL_CELL_ERROR:
        return {"型": "エラー", "値": xlrd.error_text_from_code.get(値, str(値))}
    # 日付セルもOOXMLと同じく、表示書式を適用する前のシリアル値で比較する。
    return {"型": "数値", "値": str(int(値)) if 値.is_integer() else str(値)}


def 式を文字列に変換(ブック, 式, 長さ, 種別, 行=None, 列=None):
    if len(式) != 長さ or not 式 or 式[0] == 2:
        raise ValueError("BIFF_FORMULA_UNSUPPORTED")
    if 長さ == 2 and 式[0] == 0x1C:  # エラー定数は引用符で囲まない。
        return xlrd.error_text_from_code[式[1]]
    文字列 = decompile_formula(ブック, 式, 長さ, 種別, browx=行, bcolx=列)
    if not 文字列 or 文字列 == "?" or any(印 in 文字列 for 印 in ("<<Name #", "<<external>>", "?error ")):
        raise ValueError("BIFF_FORMULA_UNSUPPORTED")
    return 文字列


def BIFF名前定義を取得(ブック, パーツ):
    一覧, 診断 = [], set()
    名前一覧 = ブック.sheet_names()
    for 順序, 定義 in enumerate(ブック.name_obj_list):
        不明 = []
        適用先 = "ブック"
        位置 = 名前 = 式 = None
        if 0 <= 定義.scope < len(名前一覧):
            適用先, 位置, 名前 = "シート", 定義.scope, 名前一覧[定義.scope]
        elif 定義.scope != -1:
            適用先 = "不明"
            不明.append("DEFINED_NAME_SCOPE_INVALID")
        長さ = 定義.basic_formula_len
        # マクロ名には参照式のないものがある。実行せず、名前と保存属性を残す。
        if 長さ or not 定義.macro:
            try:
                式 = 式を文字列に変換(ブック, 定義.raw_formula[:長さ], 長さ, FMLA_TYPE_NAME)
            except Exception:
                不明.append("DEFINED_NAME_FORMULA_READ_FAILED")
        一覧.append({
            "name": 定義.name, "refers_to": 式, "scope": 適用先, "scope_sheet": 名前, "scope_index": 位置,
            "hidden": bool(定義.hidden), "comment": None, "original_order": 順序,
            "stored_attributes": [
                {"attribute_name": 属性, "attribute_value": str(getattr(定義, 属性))}
                for 属性 in ("builtin", "func", "macro", "vbasic")
            ],
            "diagnostics": 不明, "status": "一部取得" if 不明 else 取得済み,
        })
        診断.update(不明)
    一覧.sort(key=lambda 行: (
        行["name"].casefold(), 行["name"], 行["scope_index"] if 行["scope_index"] is not None else -1,
    ))
    return {
        "status": "一部取得" if 診断 else "設定あり" if 一覧 else "設定なし",
        "items": 一覧, "diagnostics": sorted(診断), "part": パーツ,
    }


def 数式を復元(ブック, 行, 列, 本文, 共有式):
    # セルには計算結果と式のトークン列が別々に保存される。式は評価しない。
    長さ, = struct.unpack_from("<H", 本文, 20)
    式 = 本文[22:22 + 長さ]
    種別 = FMLA_TYPE_CELL
    元 = None
    if 式[:1] == b"\x01":  # PtgExp は共有数式または配列数式の先頭セルを指す。
        親 = struct.unpack_from("<HH", 式, 1)
        種別, 長さ, 式 = 共有式[親]
        元 = cellname(*親)
        行, 列 = 親
    文字列 = 式を文字列に変換(ブック, 式, 長さ, 種別, 行, 列)
    if 元:
        項目 = "共有元" if 種別 == FMLA_TYPE_SHARED else "配列元"
        return {項目: 元, "式": "=" + 文字列}
    return "=" + 文字列


def シートを読む(ブック, データ, 開始, 項目, 内容を含む):
    状態 = 項目["項目別取得状態"]
    セル, 範囲, 数式, 共有式, 保護 = {}, [], {}, {}, {}
    for 種類, 本文 in レコードを列挙(データ, 開始):
        if 種類 == 0x01BA and ブック.biff_version >= 80:  # CodeName
            項目["コードネーム"] = biffh.unpack_unicode(本文, 0) or None
        if not 内容を含む:
            continue
        if 種類 == biffh.XL_FORMULA:
            数式[struct.unpack_from("<HH", 本文)] = 本文
        elif 種類 in (biffh.XL_SHRFMLA, biffh.XL_ARRAY):
            親 = struct.unpack_from("<HxxB", 本文)
            共有 = 種類 == biffh.XL_SHRFMLA
            先頭 = 10 if 共有 else 14
            長さ, = struct.unpack_from("<H", 本文, 先頭 - 2)
            共有式[親] = (FMLA_TYPE_SHARED if 共有 else FMLA_TYPE_ARRAY, 長さ, 本文[先頭:先頭 + 長さ])
        else:
            保護設定を読む(種類, 本文, シート保護項目, 保護)
    if not 内容を含む:
        return セル, 範囲
    項目["保護"] = {"シート保護": 保護}

    シート = ブック.sheet_by_name(項目["シート名"])
    for 行 in range(シート.nrows):
        for 列, 値 in enumerate(シート.row(行)):
            if 値.ctype not in (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK):
                セル[cellname(行, 列)] = {"値": 保存値(値.ctype, 値.value)}
    for (行, 列), 式 in 数式.items():
        内容 = セル.setdefault(cellname(行, 列), {})
        if "値" in 内容:
            内容["計算結果"] = 内容.pop("値")
        try:
            内容["数式"] = 数式を復元(ブック, 行, 列, 式, 共有式)
        except Exception:
            状態["数式"] = "一部読取失敗"
            内容["数式"] = {"取得状態": "読取失敗"}
    for 番地, メモ in シート.cell_note_map.items():
        セル.setdefault(cellname(*番地), {})["メモ"] = {"作成者": メモ.author, "本文": メモ.text}
    for リンク in シート.hyperlink_list:
        始点, 終点 = cellname(リンク.frowx, リンク.fcolx), cellname(リンク.lrowx, リンク.lcolx)
        番地 = 始点 if 始点 == 終点 else f"{始点}:{終点}"
        if isinstance(リンク.url_or_path, bytes):
            状態["リンク"] = "一部読取失敗"
            continue
        セル.setdefault(番地, {})["リンク"] = {
            名: 値 for 名, 値 in (
                ("リンク先", リンク.url_or_path), ("location", リンク.textmark), ("display", リンク.desc),
                ("tooltip", リンク.quicktip),
            ) if 値 is not None
        }
    for 上, 下, 左, 右 in sorted(シート.merged_cells):
        範囲.append({"範囲": f"{cellname(上, 左)}:{cellname(下 - 1, 右 - 1)}", "項目": "結合"})
    ブック.unload_sheet(項目["シート名"])
    return セル, 範囲


def BIFFシートを取得(データ, ブック, 内容を含む=True):
    一覧, 保護 = [], {}
    for 順序, (開始, 名前, 可視, 種別) in enumerate(シート目次(データ, ブック, 保護), 1):
        状態 = dict.fromkeys((*セル項目, *範囲項目), 取得済み)
        状態.update(dict.fromkeys(("コメント", "条件付き書式", "入力規則"), "未対応（BIFF）"))
        項目 = {
            "シート名": 名前, "順序": 順序, "表示状態": 可視, "コードネーム": None,
            "取得状態": 取得済み, "項目別取得状態": 状態,
        }
        ワークシート = 種別 == biffh.XL_BOUNDSHEET_WORKSHEET
        if not ワークシート:
            項目["取得状態"] = "対象外（ワークシート以外）"
            状態.update(dict.fromkeys(状態, 項目["取得状態"]))
        try:
            セル, 範囲 = シートを読む(ブック, データ, 開始, 項目, ワークシート and 内容を含む)
        except Exception:
            項目["取得状態"] = "読取失敗"
            状態.update(dict.fromkeys(状態, "読取失敗"))
            例外を記録("BIFF_SHEET_READ_FAILED")
            セル, 範囲 = {}, []
        一覧.append((項目, セル, 範囲))
    return 一覧, {"ブック保護": 保護}
