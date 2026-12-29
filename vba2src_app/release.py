"""リリースの構成、配布バージョンの検出、成果物の配置。"""

import os
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

from . import __version__
from .candidate_config import リテラル定義, 設定を読む

ランチャー名 = "VBA2SRC_START.exe"
旧ランチャー名 = "VBA2SRC_START.cmd"
ランチャー表記名 = "VBA2SRC_START.NOTICE.txt"
版の書式 = r"\d+\.\d+\.\d+"


def リリース設定を読む():
    設定 = 設定を読む()
    結果 = []
    for 名前 in ("リリース先フォルダ", "配布用フォルダ"):
        定義 = リテラル定義(設定, 名前) if 設定 else []
        if not 定義 or (len(定義) == 1 and getattr(定義[0], "value", None) == ""):
            結果.append(None)
            continue
        値 = getattr(定義[0], "value", None)
        if (len(定義) != 1 or not isinstance(値, str) or not Path(値).is_absolute()
                or any(ord(字) < 32 or 字 == '"' for 字 in 値)):
            raise ValueError(f"{名前}には絶対パスを指定してください。")
        結果.append(Path(値))
    return tuple(結果)


@dataclass(frozen=True)
class リリース版:
    パス: Path
    バージョン: str


名前を列挙 = """
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
try {
    foreach ($file in [IO.Directory]::EnumerateFiles($env:VBA2SRC_RELEASE, 'VBA2SRC_v*.exe')) {
        [Console]::WriteLine([IO.Path]::GetFileName($file))
    }
} catch {
    [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
    exit 1
}
"""


def 更新用PowerShell(命令, 環境, 中断=None):
    # パスはコマンドに埋め込まず、子プロセス専用の環境変数で渡す。
    本体 = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
    if 中断 and 中断.is_set():
        return ""
    with subprocess.Popen(
        [str(本体), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", 命令],
        env={**os.environ, **環境}, creationflags=subprocess.CREATE_NO_WINDOW,
        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    ) as 実行:
        失敗 = None
        期限 = time.monotonic() + 10
        while True:
            try:
                出力, エラー = 実行.communicate(timeout=0.2 if 中断 else 10)
                break
            except subprocess.TimeoutExpired:
                if 中断 and not 中断.is_set() and time.monotonic() < 期限:
                    continue
                実行.kill()
                出力, エラー = 実行.communicate()
                if 中断 and 中断.is_set():
                    return ""
                失敗 = OSError("PowerShellの処理がタイムアウトしました。")
                break
        if 実行.returncode or 失敗:
            例外 = 失敗 or OSError(エラー.decode("utf-8", errors="replace").strip() or "PowerShellの処理に失敗しました。")
            例外.add_note(f"PowerShell exit={実行.returncode}\nstdout:\n{出力.decode('utf-8', 'replace')}\nstderr:\n{エラー.decode('utf-8', 'replace')}")
            raise 例外
        return 出力.decode("utf-8-sig")


def 現在版の日時(フォルダ, 中断):
    if フォルダ is None:
        return ""
    # 定期確認とは分け、起動時に実行中の版だけを対象にする。
    命令 = """
$ErrorActionPreference = 'Stop'
$item = Get-Item -LiteralPath $env:VBA2SRC_CURRENT
[Console]::WriteLine(([DateTimeOffset]$item.CreationTimeUtc).ToUnixTimeSeconds())
"""
    パス = フォルダ / f"VBA2SRC_v{__version__}.exe"
    return 更新用PowerShell(命令, {"VBA2SRC_CURRENT": str(パス)}, 中断).strip()


def 配布状況(フォルダ, 中断=None):
    if フォルダ is None:
        return None, None
    現在 = tuple(map(int, __version__.split(".")))
    現在版, 最新版 = None, None
    最新番号 = 現在
    # 旧版の属性取得権限がなくても確認できるように、共有先では名前だけを列挙する。
    一覧 = 更新用PowerShell(名前を列挙, {"VBA2SRC_RELEASE": str(フォルダ)}, 中断)
    for 名前 in 一覧.splitlines():
        一致 = re.fullmatch(rf"VBA2SRC_v({版の書式})\.exe", 名前, re.IGNORECASE)
        if not 一致:
            continue
        バージョン = 一致[1]
        番号 = tuple(map(int, バージョン.split(".")))
        if 番号 == 現在 or 番号 > 最新番号:
            版 = リリース版(フォルダ / 名前, バージョン)
            if 番号 == 現在:
                現在版 = 版
            else:
                最新版, 最新番号 = 版, 番号
    return 現在版, 最新版


def ランチャーをビルド(リリース先=None):
    """開発用は隣の本体、配布用は埋め込んだ共有先の最新版を起動する。"""
    コンパイラ = Path(os.environ["SystemRoot"]) / "Microsoft.NET/Framework64/v4.0.30319/csc.exe"
    if not コンパイラ.is_file():
        raise OSError("ランチャーのビルドには.NET Framework 4.x の64ビット版csc.exeが必要です。")
    ルート = Path(__file__).resolve().parent
    with TemporaryDirectory(prefix="VBA2SRC-launcher-") as 作業先:
        作業 = Path(作業先)
        shutil.copyfile(ルート / "assets/fontawesome/app.ico", 作業 / "app.ico")
        # 共有パスはソースやコマンドに展開せず、UTF-8リソースとしてそのまま収録する。
        (作業 / "release.txt").write_text(str(リリース先 or ""), encoding="utf-8")
        (作業 / "Version.cs").write_text(
            'using System.Reflection;\n'
            f'[assembly: AssemblyVersion("{__version__}.0")]\n'
            f'[assembly: AssemblyInformationalVersion("{__version__}")]\n',
            encoding="utf-8",
        )
        結果 = subprocess.run([
            コンパイラ, "/nologo", "/target:winexe", "/platform:x64", "/optimize+",
            "/codepage:65001", "/utf8output", f"/out:{ランチャー名}",
            "/win32icon:app.ico", "/resource:app.ico", "/resource:release.txt",
            "/reference:System.Windows.Forms.dll,System.Drawing.dll",
            ルート / "launcher/Program.cs", ルート / "launcher/OpeningAnimation.cs", "Version.cs",
        ], cwd=作業, capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
        if 結果.returncode:
            詳細 = (結果.stdout + 結果.stderr).decode("utf-8", errors="replace")
            raise OSError(f"ランチャーをビルドできませんでした。\n{詳細}")
        return (作業 / ランチャー名).read_bytes()


def ランチャー表記を読む():
    return (Path(__file__).parent / "assets/launcher-notices.txt").read_bytes()


def ファイルを置換(保存先, 内容):
    # 配布先と同じフォルダに一時保存し、書込み途中の内容を公開しない。
    with NamedTemporaryFile(dir=保存先.parent, suffix=".tmp", delete_on_close=False) as 一時:
        一時.write(内容)
        一時.close()
        for 試行 in range(5):
            try:
                Path(一時.name).replace(保存先)
                return
            except OSError:
                if 試行 == 4:
                    raise
                time.sleep(1)


def ランチャーを配置(配布先, 内容):
    表記 = 配布先 / ランチャー表記名
    元の表記 = 表記.read_bytes() if 表記.exists() else None
    新しい表記 = ランチャー表記を読む()
    if 元の表記 != 新しい表記:
        ファイルを置換(表記, 新しい表記)
    try:
        ファイルを置換(配布先 / ランチャー名, 内容)
    except OSError:
        if 元の表記 is None:
            表記.unlink(missing_ok=True)
        elif 元の表記 != 新しい表記:
            ファイルを置換(表記, 元の表記)
        raise


def 配布する(元, リリース先, 配布先):
    版 = リリース先 / f"VBA2SRC_v{__version__}.exe"
    内容 = ランチャーをビルド(リリース先)
    リリース先.mkdir(parents=True, exist_ok=True)
    配布先.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=リリース先, suffix=".tmp", delete_on_close=False) as 一時:
        with 元.open("rb") as 入力:
            shutil.copyfileobj(入力, 一時)
        一時.close()
        # Windowsのrenameは既存の同名EXEを上書きしない。
        Path(一時.name).rename(版)
    try:
        ランチャーを配置(配布先, 内容)
    except OSError:
        版.unlink(missing_ok=True)
        raise
    (配布先 / 旧ランチャー名).unlink(missing_ok=True)
    return 版, 配布先 / ランチャー名


def メイン(処理, *引数):
    if 処理 == "launcher":
        実行先 = Path(引数[0]).absolute()
        if 実行先.name.lower() != "vba2src.exe" or not 実行先.is_file():
            raise FileNotFoundError(f"開発用ランチャーには同じフォルダのVBA2SRC.exeが必要です。{実行先}")
        ランチャー = 実行先.parent / ランチャー名
        ランチャーを配置(実行先.parent, ランチャーをビルド())
        (実行先.parent / 旧ランチャー名).unlink(missing_ok=True)
        print(f"ランチャー：{ランチャー}")
        print(f"同梱文書：{実行先.parent / ランチャー表記名}")
        return
    リリース先, 配布先 = リリース設定を読む()
    if リリース先 is None or 配布先 is None:
        raise ValueError("リリースモードでは、リリース先フォルダと配布用フォルダを設定してください。")
    版 = リリース先 / f"VBA2SRC_v{__version__}.exe"
    if 版.exists():
        raise FileExistsError(f"{版.name} は配布済みです。新しいバージョンでビルドしてください。")
    if 処理 == "publish":
        版, ランチャー = 配布する(Path(引数[0]), リリース先, 配布先)
        print(f"リリース：{版}\nランチャー：{ランチャー}")
        from .gui.startup import 自動起動の登録を書き込む, 自動起動の登録を読む

        if 自動起動の登録を読む():
            自動起動の登録を書き込む(True)


if __name__ == "__main__":
    try:
        メイン(*sys.argv[1:])
    except (OSError, ValueError) as 例外:
        print(例外, file=sys.stderr)
        raise SystemExit(1) from None
