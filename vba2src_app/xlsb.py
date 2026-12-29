"""Excel バイナリブックの保存済みシート情報を読む（[MS-XLSB] 2.1.4、2.3.2、2.4）。"""

import struct

from openpyxl.utils.cell import get_column_letter

from .extract import 参照パーツを解決, 関連付けを取得
from .runtime import 例外を記録
from .worksheet import セル項目, セル順, 取得済み, 範囲項目

未対応 = "未対応（XLSB）"
エラー表示 = {
    0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?",
    36: "#NUM!", 42: "#N/A", 43: "#GETTING_DATA",
}


def レコードを読む(アーカイブ, パーツ, 開始, 終了):
    """種別とサイズはそれぞれ最大2バイトと4バイトで、各バイトの下位7ビットを使う。"""
    with アーカイブ.open(パーツ) as 入力:
        先頭 = True
        while 生値 := 入力.read(1):
            種別 = 生値[0]
            if 種別 & 0x80:
                種別 = (種別 & 0x7F) | ((入力.read(1)[0] & 0x7F) << 7)
            長さ = 0
            for 桁 in range(4):
                値 = 入力.read(1)[0]
                長さ |= (値 & 0x7F) << (桁 * 7)
                if not 値 & 0x80:
                    break
            本体 = 入力.read(長さ)
            if len(本体) != 長さ or (先頭 and 種別 != 開始):
                raise ValueError("XLSB_RECORD_INVALID")
            先頭 = False
            if 種別 == 終了:
                return
            yield 種別, 本体
    raise ValueError("XLSB_END_MISSING")


def 整数(本体, 位置=0):
    return struct.unpack_from("<I", 本体, 位置)[0]


def 文字列(本体, 位置):
    文字数 = 整数(本体, 位置)
    終端 = 位置 + 4 + 2 * 文字数
    if 終端 > len(本体):
        raise ValueError("XLSB_STRING_TRUNCATED")
    return 本体[位置 + 4:終端].decode("utf-16-le"), 終端


def シートを列挙(アーカイブ, メイン):
    関係表 = {関係["Id"]: 関係 for 関係 in 関連付けを取得(アーカイブ, メイン)}
    for 種別, 本体 in レコードを読む(アーカイブ, メイン, 131, 132):
        if 種別 != 156:  # BrtBundleSh
            continue
        表示状態 = ("visible", "hidden", "veryHidden")[整数(本体)]
        if 整数(本体, 8) == 0xFFFFFFFF and 表示状態 == "veryHidden":
            # 古いモジュールシートには対応するパーツが存在しない。
            yield 文字列(本体, 12)[0], 表示状態, None
            continue
        ID, 位置 = 文字列(本体, 8)
        yield 文字列(本体, 位置)[0], 表示状態, 関係表[ID]


def 内部パーツ(メイン, 関係):
    if 関係.get("TargetMode") == "External":
        raise ValueError("XLSB_EXTERNAL_PART")
    return 参照パーツを解決(メイン, 関係["Target"])


def シート先頭を読む(レコード):
    # BrtWsProp はフラグ3バイト、タブ色8バイト、同期位置8バイトの後にコードネームを持つ。
    コードネーム = None
    for 種別, 本体 in レコード:
        if 種別 == 147:
            コードネーム = 文字列(本体, 19)[0] or None
        elif 種別 == 145:  # BrtBeginSheetData
            return コードネーム
    raise ValueError("XLSB_SHEET_DATA_MISSING")


def XLSBシート対応を取得(アーカイブ, メイン):
    一覧 = []
    for 名前, _, 関係 in シートを列挙(アーカイブ, メイン):
        パーツ = 内部パーツ(メイン, 関係) if 関係 else None
        コードネーム = None
        if 関係 and 関係["Type"].endswith("/worksheet"):
            # VBAだけを取得するときはシートの先頭までを読み、セル本体を展開しない。
            コードネーム = シート先頭を読む(レコードを読む(アーカイブ, パーツ, 129, 130))
        一覧.append({"display_name": 名前, "codename": コードネーム, "part": パーツ})
    return 一覧, "取得済み（未保存コードネームは不明）"


def 番地(行, 列):
    if not 0 <= 行 < 1048576 or not 0 <= 列 < 16384:
        raise ValueError("XLSB_CELL_OUT_OF_RANGE")
    return get_column_letter(列 + 1) + str(行 + 1)


def RK数値(本体):
    # 上位30ビットは符号付き整数または倍精度浮動小数の上位ビット。
    RK = 整数(本体, 8)
    if RK & 2:
        数値 = struct.unpack_from("<i", 本体, 8)[0] >> 2
    else:
        数値 = struct.unpack("<d", struct.pack("<II", 0, RK & ~3))[0]
    return 数値 / 100 if RK & 1 else 数値


def セル値(種別, 本体, 共有文字列):
    if 種別 in (2, 5, 9):
        数値 = RK数値(本体) if 種別 == 2 else struct.unpack_from("<d", 本体, 8)[0]
        return {"型": "数値", "値": str(数値).removesuffix(".0")}
    if 種別 in (3, 11):
        return {"型": "エラー", "値": エラー表示.get(本体[8], hex(本体[8]))}
    if 種別 in (4, 10):
        return {"型": "真偽値", "値": str(本体[8])}
    文字 = 共有文字列[整数(本体, 8)] if 種別 == 7 else 文字列(本体, 9 if 種別 == 62 else 8)[0]
    return {"型": "文字列", "値": 文字}


def シート本体を読む(レコード, 共有文字列, 状態, セル, 範囲):
    行 = -1
    for 種別, 本体 in レコード:
        if 種別 == 146:  # BrtEndSheetData
            break
        if 種別 == 0:  # BrtRowHdr
            行 = 整数(本体)
        elif 2 <= 種別 <= 11 or 種別 == 62:
            位置 = 番地(行, 整数(本体))
            try:
                値 = セル値(種別, 本体, 共有文字列)
            except (IndexError, ValueError, struct.error):
                状態["値"] = "一部読取失敗"
                continue
            if 8 <= 種別 <= 11:
                # 計算済みの値は比較用の定数と区別し、保存式として扱わない。
                セル[位置] = {"数式": {"取得状態": 未対応}, "計算結果": 値}
            else:
                セル[位置] = {"値": 値}
    else:
        raise ValueError("XLSB_SHEET_DATA_TRUNCATED")
    for 種別, 本体 in レコード:
        if 種別 == 176:  # BrtMergeCell
            上, 下, 左, 右 = struct.unpack_from("<IIII", 本体)
            範囲.append({"項目": "結合", "範囲": f"{番地(上, 左)}:{番地(下, 右)}"})
    範囲.sort(key=lambda 項目: セル順(項目["範囲"].split(":")[0]))


def XLSBシート内容を取得(アーカイブ, メイン):
    共有文字列 = []
    for 関係 in 関連付けを取得(アーカイブ, メイン):
        if 関係["Type"].endswith("/sharedStrings"):
            try:
                パーツ = 内部パーツ(メイン, 関係)
                for 種別, 本体 in レコードを読む(アーカイブ, パーツ, 159, 160):
                    if 種別 == 19:  # BrtSSTItem / RichStr
                        共有文字列.append(文字列(本体, 1)[0])
            except Exception:
                # 欠損した番号のセルだけを失敗扱いにして、数値や他シートを残す。
                例外を記録("SHEET_SHARED_PART_READ_FAILED")
    一覧 = []
    for 順序, (名前, 表示状態, 関係) in enumerate(シートを列挙(アーカイブ, メイン), 1):
        状態 = dict.fromkeys((*セル項目, *範囲項目), 未対応)
        項目 = {
            "シート名": 名前, "順序": 順序, "表示状態": 表示状態,
            "コードネーム": None, "取得状態": 取得済み, "項目別取得状態": 状態,
        }
        セル, 範囲 = {}, []
        一覧.append((項目, セル, 範囲))
        if not 関係 or not 関係["Type"].endswith("/worksheet"):
            項目["取得状態"] = "対象外（ワークシート以外）"
            状態.update(dict.fromkeys(状態, 項目["取得状態"]))
            continue
        try:
            パーツ = 内部パーツ(メイン, 関係)
            レコード = レコードを読む(アーカイブ, パーツ, 129, 130)
            項目["コードネーム"] = シート先頭を読む(レコード)
            状態["値"] = 状態["結合"] = 取得済み
            シート本体を読む(レコード, 共有文字列, 状態, セル, 範囲)
        except Exception:
            項目["取得状態"] = "読取失敗"
            状態["値"] = 状態["結合"] = "読取失敗"
            例外を記録("SHEET_CONTENT_READ_FAILED")
    return 一覧, None
