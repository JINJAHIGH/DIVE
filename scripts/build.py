"""開発用・リリース用に共通の Windows EXE ビルド手順。"""

import argparse
import json
import os
import re
import subprocess
import sys
import time
import uuid
from datetime import datetime
from pathlib import Path

from dive_app.console import 表示値

from .build_console import エラー, ビルド画面, 日本時間, 水色, 灰, 警告

ルート = Path(__file__).resolve().parents[1]
本体 = ルート / "dist/DIVE.exe"
Python = Path(sys.executable)

# PyInstaller の出力に対応した概算。個々のフックやライブラリ名は詳細ログに残す。
作成段階 = [
    (53, r"Initializing module dependency graph|Analyzing modules for", "依存関係を解析中"),
    (58, r"Analyzing .*dive.py", "本体を解析中"),
    (62, r"Processing .*hook", "フックを処理中"),
    (72, r"Processing module hooks", "モジュールを確認中"),
    (76, r"Looking for dynamic libraries", "DLL を収集中"),
    (80, r"Building PYZ", "Python モジュールを圧縮中"),
    (83, r"Building PKG", "パッケージを作成中"),
    (86, r"Building EXE|Copying bootloader", "EXE を作成中"),
]


class 中止(Exception):
    pass


def 表示用パス(パス):
    return str(パス.relative_to(ルート) if パス.is_relative_to(ルート) else パス)


def 所要時間(秒):
    分, 秒 = divmod(round(秒, 1), 60)
    return (f"{int(分)}分 " if 分 else "") + f"{秒:.1f}秒"


class ビルダー:
    def __init__(self, 画面, ログ):
        self.画面 = 画面
        self.ログ = ログ
        self.率 = 0
        self.工程 = ""
        self.成果物 = {}

    def 記録(self, 内容):
        self.ログ.write(f"{datetime.now(日本時間):%Y-%m-%d %H:%M:%S} {内容}\n")

    def 進捗(self, 詳細="", 更新中=False):
        本文 = self.工程
        if 詳細:
            本文 += self.画面.色付き("  ·  ", 灰) + 詳細
        self.画面.行を表示(f"{self.率:3}%", 本文, 更新中=更新中)

    def 実行(self, 工程, 終了率, *引数, 段階=()):
        self.工程 = 工程
        self.進捗(更新中=True)
        self.記録(f"  > {工程}")
        self.記録("実行：" + subprocess.list2cmdline(引数))
        最終行 = ""
        # stdout と stderr を一緒に読み、どちらかのパイプが満杯になるのを防ぐ。
        with subprocess.Popen(
            引数, cwd=ルート, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            encoding="utf-8", errors="replace", creationflags=subprocess.CREATE_NO_WINDOW,
            env={**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"},
        ) as 子:
            try:
                for 出力 in 子.stdout:
                    行 = 表示値(出力.rstrip("\r\n"))
                    self.記録(行)
                    if not 行:
                        continue
                    最終行 = 行
                    if re.search(r"\bERROR\b|Traceback", 行):
                        self.画面.行を表示("失敗", 行, エラー)
                    elif re.search(r"\b(WARNING|WARN)\b", 行):
                        self.画面.行を表示("警告", 行, 警告)
                    for 率, パターン, 詳細 in reversed(段階):
                        if 率 > self.率 and re.search(パターン, 行):
                            self.率 = 率
                            self.進捗(詳細, 更新中=True)
                            break
                    if 行.startswith(("ランチャー：", "既存のランチャーを使用するため作成をスキップ：")):
                        名前 = "配布用ランチャー" if "publish" in 引数 else "開発用ランチャー"
                        self.成果物[名前] = Path(行.split("：", 1)[1])
                    elif 行.startswith("リリース："):
                        self.成果物["リリース先"] = Path(行.split("：", 1)[1])
                終了コード = 子.wait()
            finally:
                if 子.poll() is None:
                    子.kill()
        if 終了コード:
            raise RuntimeError(f"{工程}で停止（終了コード {終了コード}）\n{最終行}".rstrip())
        self.率 = 終了率
        詳細 = 最終行 if 最終行.startswith(("Python ", "DIVE ")) else ""
        if 最終行.startswith("配布済みの "):
            詳細 = self.画面.色付き("同じ版を上書き", 警告)
        elif 最終行.startswith("既存のランチャー"):
            詳細 = "既存のファイルを使用"
        self.進捗(詳細)

    def 依存を確認(self):
        pip = [Python, "-m", "pip", "--disable-pip-version-check", "--no-input", "install"]
        計画パス = Path(self.ログ.name).with_suffix(".pip.json")
        try:
            self.実行("依存ライブラリの確認", 7, *pip, "--dry-run", "--quiet", "--report", 計画パス,
                    "-r", "requirements-build.txt")
            計画 = json.loads(計画パス.read_text(encoding="utf-8"))
        finally:
            計画パス.unlink(missing_ok=True)
        導入対象 = []
        for 項目 in 計画["install"]:
            情報 = 項目["metadata"]
            名前 = f"{情報['name']}=={情報['version']}"
            if not self.画面.同意を読む(名前):
                raise 中止(f"{名前} の導入を見送りました。")
            導入対象.append(名前)
        if 導入対象:
            self.実行("承認済みライブラリの導入", 13, *pip, "--no-deps", *導入対象)
        self.実行("ライブラリの読み込み確認", 15, Python, "scripts/check_dependencies.py")
        self.実行("依存関係の整合性確認", 20, Python, "-m", "pip", "check")

    def ビルド(self, リリース):
        配布処理 = [Python, "-m", "dive_app.release"]
        self.実行("Python 環境の確認", 2, Python, "scripts/check_dependencies.py", "--environment-only")
        if リリース:
            self.実行("リリース先と配布先の確認", 2, *配布処理, "check")
        self.依存を確認()
        self.実行("PyInstaller で EXE 作成", 88, Python, "-m", "PyInstaller", "--clean", "--noconfirm",
                "--log-level", "INFO", "DIVE.spec", 段階=作成段階)
        self.実行("EXE の起動確認", 96, 本体, "--version")
        self.成果物["本体"] = 本体
        self.実行("開発用ランチャーの準備", 98 if リリース else 100, *配布処理, "launcher", 本体)
        if リリース:
            self.実行("配布用ランチャーと本体の配置", 100, *配布処理, "publish", 本体)

    def 実行結果(self, モード):
        開始 = time.monotonic()
        self.記録(f"DIVE Windows EXE Builder  {モード}")
        self.記録(f"ビルドログ：{self.ログ.name}")
        try:
            self.ビルド(モード == "release")
            コード, 状態, 色, 説明 = 0, "完了", 水色, ""
        except (中止, KeyboardInterrupt) as 例外:
            コード, 状態, 色, 説明 = 130, "中止", 警告, str(例外)
        except (OSError, RuntimeError, ValueError, KeyError) as 例外:
            コード, 状態, 色, 説明 = 1, "失敗", エラー, str(例外)
        時間 = 所要時間(time.monotonic() - 開始)
        self.画面.行を表示(f"ビルド{状態}", f"所要時間 {時間}", 色)
        self.記録(f"ビルド{状態}  所要時間 {時間}")
        if 説明:
            for 行 in 説明.splitlines():
                self.記録(行)
                print("  " + 行)
        print()
        一覧 = {} if コード else self.成果物
        for 名前, パス in {**一覧, "詳細ログ": Path(self.ログ.name)}.items():
            self.記録(f"{名前}：{パス}")
            print("  " + self.画面.色付き(名前.ljust(10, "　"), 灰) + 表示用パス(パス))
        return コード


def メイン():
    解析 = argparse.ArgumentParser(description=__doc__)
    解析.add_argument("--mode", choices=("release", "development"))
    解析.add_argument("--pause", action="store_true")
    引数 = 解析.parse_args()
    画面 = ビルド画面()
    try:
        画面.開始(引数.mode)
        モード = 引数.mode
        if not モード:
            選択 = input("  0 リリース用（Enter） / 1 開発用  ")
            if not sys.stdin.isatty():
                print(選択)
            if 選択 not in ("", "0", "1"):
                raise 中止("0 または 1 を指定してください。")
            モード = "development" if 選択 == "1" else "release"
        保存先 = ルート / "build/logs"
        保存先.mkdir(parents=True, exist_ok=True)
        ログ名 = f"build_{datetime.now(日本時間):%Y%m%d_%H%M%S}_{uuid.uuid4().hex[:8]}.log"
        with (保存先 / ログ名).open("x", encoding="utf-8", newline="\n", buffering=1) as ログ:
            コード = ビルダー(画面, ログ).実行結果(モード)
    except (中止, EOFError, KeyboardInterrupt) as 例外:
        画面.行を表示("中止", str(例外), 警告)
        コード = 130
    except (OSError, ValueError) as 例外:
        画面.行を表示("失敗", str(例外), エラー)
        コード = 1
    try:
        画面.閉じる(引数.pause)
    except (KeyboardInterrupt, OSError, ValueError):
        # 表示の中断や端末の切断でビルドの終了コードを変えない。
        pass
    return コード


if __name__ == "__main__":
    raise SystemExit(メイン())
