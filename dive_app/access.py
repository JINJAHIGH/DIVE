"""Jet 4/ACEの現行ストレージを読み、共通VBA解析器へ渡す。Officeは起動しない。"""

import io
from dataclasses import replace

from pyopenvba.access._rows import split_row
from pyopenvba.access.database import MSYS_OBJECTS_PAGE, OBJECT_MODULE, OBJECT_TABLE, AccessDatabase, Table

from .ovba import 解析エラー

Access署名一覧 = (b"Standard ACE DB\0", b"Standard Jet DB\0")


def 必要列を読む(テーブル, *列名):
    """現行行から指定列のみ復元し、長値を後で読み出すための生行も返す。"""
    列番号 = [テーブル.definition.column(名前).number for 名前 in 列名]
    for _, _, データ in テーブル.raw_rows():
        生行 = split_row(テーブル.definition, データ)
        値 = {番号: 生行.values.get(番号) for 番号 in 列番号}
        yield テーブル.decode(replace(生行, values=値)), 生行


def ストレージを探す(データベース):
    """catalog()の全列展開を避け、VBAと無関係なMSysObjects.Lvの読取エラーを切り離す。"""
    カタログ = Table(データベース, データベース.definition(MSYS_OBJECTS_PAGE), "MSysObjects")
    ストレージ = None
    モジュールあり = False
    for 行, _ in 必要列を読む(カタログ, "Id", "Type", "Name"):
        if 行["Type"] == OBJECT_MODULE:
            モジュールあり = True
        elif 行["Type"] == OBJECT_TABLE and 行["Name"] == "MSysAccessStorage":
            if ストレージ is not None:
                raise 解析エラー("ACCESS_STORAGE_DUPLICATE_TABLE")
            ストレージ = Table(データベース, データベース.definition(行["Id"]), 行["Name"])
    return ストレージ, モジュールあり


class Accessストレージ:
    """MSysAccessStorageをOLEと同じ読取インターフェイスで参照する。

    Lvは各ストリームの読取時に復元する。壊れた一つの長値があっても、
    dirや他のモジュールを回収できる。削除済み・scratchの行は使用しない。
    pyOpenVBAの内部RawRow APIは、このアダプター内だけで使用する。
    """

    def __init__(self, テーブル):
        self.テーブル = テーブル
        self.行一覧 = {}
        self.子一覧 = {}
        self.生行一覧 = {}
        for 行, 生行 in 必要列を読む(テーブル, "Id", "ParentId", "Type", "Name"):
            識別子 = 行["Id"]
            if 識別子 in self.行一覧:
                raise 解析エラー("ACCESS_STORAGE_DUPLICATE_ID")
            self.行一覧[識別子] = 行
            self.生行一覧[識別子] = 生行
            self.子一覧.setdefault(行["ParentId"], []).append(識別子)
        ルート一覧 = [
            行["Id"]
            for 行 in self.行一覧.values()
            if 行["Name"] == "MSysAccessStorage_ROOT" and 行["Type"] == 1
        ]
        if len(ルート一覧) != 1:
            raise 解析エラー("ACCESS_STORAGE_ROOT_INVALID")
        self.ルート = ルート一覧[0]
        self.プロジェクト = self.子を取得(self.子を取得(self.ルート, "VBA"), "VBAProject")

    def 子を取得(self, 親, 名前):
        if 親 is None:
            return None
        候補 = [
            i
            for i in self.子一覧.get(親, [])
            if i != 親 and self.行一覧[i]["Name"].casefold() == 名前.casefold()
        ]
        if len(候補) > 1:
            raise 解析エラー("ACCESS_STORAGE_DUPLICATE_NAME")
        return 候補[0] if 候補 else None

    def 項目を取得(self, パス):
        パーツ一覧 = パス.split("/") if isinstance(パス, str) else パス
        現在 = self.プロジェクト
        for パーツ in パーツ一覧:
            if 現在 is None or self.行一覧[現在]["Type"] != 1:
                return None
            現在 = self.子を取得(現在, パーツ)
        return 現在

    def exists(self, パス):
        return self.項目を取得(パス) is not None

    def openstream(self, パス):
        識別子 = self.項目を取得(パス)
        if 識別子 is None or self.行一覧[識別子]["Type"] != 2:
            raise 解析エラー("ACCESS_STREAM_MISSING")
        データ = self.テーブル.decode(self.生行一覧[識別子])["Lv"]
        if not isinstance(データ, bytes):
            raise 解析エラー("ACCESS_STREAM_VALUE_MISSING")
        return io.BytesIO(データ)


def Access入力を解析(データ, 候補一覧, 結果):
    """ページをメモリ上で読み、現在のVBAProjectだけを解析する。"""
    from .extract import プロジェクトを抽出

    結果.形式 = "Access ACE" if データ[4:20] == Access署名一覧[0] else "Access Jet 4"
    結果.名前定義情報["status"] = "対象外（Access）"
    if len(データ) < 24 or int.from_bytes(データ[20:24], "little") not in (1, 2, 3, 4, 5, 6):
        結果.致命的失敗 = True
        結果.失敗一覧.append("ACCESS_VERSION_UNSUPPORTED")
        return
    データベース = AccessDatabase(データ)  # bytesを渡し、保存先パスを与えない。
    if データベース.header.encoding_key or データベース.header.password:
        結果.致命的失敗 = True
        結果.失敗一覧.append("OFFICE_ENCRYPTED_DECRYPTION_REQUIRED")
        return
    テーブル, モジュールあり = ストレージを探す(データベース)
    if テーブル is None:
        # Access 2000の別ストレージをVBAなしと誤判定しない。
        結果.致命的失敗 = True
        結果.失敗一覧.append("ACCESS_STORAGE_LAYOUT_UNSUPPORTED")
        return
    ストレージ = Accessストレージ(テーブル)
    if ストレージ.プロジェクト is None:
        if モジュールあり:
            raise 解析エラー("ACCESS_VBA_STORAGE_MISSING")
        return
    対象プロジェクト = プロジェクトを抽出(
        ストレージ, "", "MSysAccessStorage!VBA/VBAProject", "project_001", 候補一覧
    )
    対象プロジェクト.シート取得状態 = "対象外（Access）"
    対象プロジェクト.診断一覧.append("ACCESS_FORM_REPORT_DESIGN_UNSUPPORTED")
    if not ストレージ.exists("VBA/_VBA_PROJECT"):
        対象プロジェクト.失敗一覧.append("VBA_PROJECT_STREAM_MISSING")
    結果.プロジェクト一覧.append(対象プロジェクト)
