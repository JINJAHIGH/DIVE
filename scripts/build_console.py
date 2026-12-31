"""ビルダー専用の端末表示。色やカーソル移動は端末だけで使う。"""

import math
import shutil
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

from dive_app import __version__
from dive_app.console import 端末色を使える

日本時間 = timezone(timedelta(hours=9))
青 = (9, 105, 218)  # app.ico / DIVE.svg の #0969DA
水色 = (102, 182, 255)
光 = (212, 239, 255)
紺 = (22, 56, 99)
白 = (255, 255, 255)
灰 = (139, 147, 158)
警告 = (246, 187, 87)
エラー = (255, 119, 119)
リセット = "\033[0m"


def 混色(始, 終, 率):
    return tuple(round(a + (b - a) * 率) for a, b in zip(始, 終))


def 前景色(色):
    return "\033[38;2;%d;%d;%dm" % 色


def ロゴを読む(幅, 高さ):
    if 高さ >= 22:
        本文 = (Path(__file__).resolve().parents[1] / "dive_app/title.txt").read_text(encoding="utf-8")
        通常版, 短縮版 = 本文.strip("\n").split("\n\n")
        # 標準的な24行の端末でも、結果とキー待ちまで画面内に収める。
        ロゴ = (通常版 if 高さ >= 28 else 短縮版).splitlines()
        if max(map(len, ロゴ)) <= 幅:
            return ロゴ
    return ["DIVE"[:幅]]


def ロゴを彩色(行, 幅, 発光=0):
    # 左上から右下へ青を深くする。連続する同色の文字はまとめて描画。
    出力 = []
    for y, 文字列 in enumerate(行):
        前の色 = None
        部分 = []
        for x, 字 in enumerate(文字列):
            if 字 != " ":
                段階 = min(1, round(20 * x / 幅 + 4 * y / len(行)) / 19)
                色 = 混色(水色, 青, 段階)
                if 字 == "▒":
                    色 = 混色(色, 紺, 0.35)
                if 色 != 前の色:
                    部分.append(前景色(混色(色, 白, 発光)))
                    前の色 = 色
            部分.append(字)
        出力.append("".join(部分) + リセット)
    return 出力


def キーを読む():
    import msvcrt

    キー = msvcrt.getwch()
    if キー in ("\x00", "\xe0"):
        msvcrt.getwch()
        return ""
    return キー.lower()


class ビルド画面:
    def __init__(self):
        self.装飾 = 端末色を使える(sys.stdout)

    def 色付き(self, 文字列, 色):
        return 前景色(色) + 文字列 + リセット if self.装飾 else 文字列

    def 開始(self, モード):
        幅, 高さ = shutil.get_terminal_size()
        端末 = sys.stdout.isatty()
        if 端末:
            行 = ロゴを読む(max(1, 幅 - 1), 高さ)
            if self.装飾:
                行 = ロゴを彩色(行, max(map(len, 行)))
            print("\n".join(行))
        見出し = self.色付き("Windows EXE Builder" if 端末 else "DIVE Windows EXE Builder", 水色)
        項目 = []
        if 端末 and 幅 < 50:
            print("  " + 見出し)
        else:
            項目.append(見出し)
        if モード:
            項目.append("リリース用" if モード == "release" else "開発用")
        項目.append(self.色付き(f"v{__version__}", 水色))
        print("  " + self.色付き("  ·  ", 灰).join(項目))
        if 高さ >= 28:
            print()

    def 行を表示(self, 印, 本文, 色=水色, 更新中=False):
        # 折り返すと前の行を消せないので、狭い端末では確定した行だけを出す。
        if 更新中 and (not self.装飾 or shutil.get_terminal_size().columns < 76):
            return
        時刻 = datetime.now(日本時間).strftime("%H:%M:%S")
        先頭 = "\r\033[2K" if self.装飾 else ""
        行 = self.色付き(f"  {時刻}  ·  ", 灰) + self.色付き(印, 色) + "  " + 本文
        print(先頭 + 行, end="" if 更新中 else "\n", flush=True)

    def 同意を読む(self, 名前):
        print(f"  {名前} を導入しますか？ " + self.色付き("[y/n] ", 水色), end="", flush=True)
        if sys.stdin.isatty():
            回答 = キーを読む()
            while 回答 not in ("y", "n"):
                回答 = キーを読む()
        else:
            回答 = sys.stdin.readline().strip().lower()
        print(回答)
        return 回答 == "y"

    def 閉じる(self, キー待ち):
        if not (sys.stdin.isatty() and sys.stdout.isatty()):
            return
        if キー待ち:
            print(self.色付き("\n  キーを押すと閉じます", 灰), end="", flush=True)
            キーを読む()
            print()
        幅, 高さ = shutil.get_terminal_size()
        if self.装飾 and 幅 >= 22 and 高さ >= 8:
            try:
                # 別画面で再生し、呼び出し元の端末には結果と履歴を残す。
                print("\033[?1049h\033[?25l\033[2J", end="")
                終了演出(幅 - 1, 高さ)
            finally:
                print(リセット + "\033[?25h\033[?1049l", end="", flush=True)


def 配置(列, 行, 内容):
    return f"\033[{行 + 1};{列 + 1}H{内容}"


def 波紋(幅, 高さ, 進度):
    # 点字の1文字を横2×縦4のドットとして、円周に沿って点灯する。
    半径 = min(幅 - 2, 高さ * 2 - 2) * (1 - (1 - 進度) ** 2)
    点 = {}
    for i in range(math.ceil(半径 * 10)):
        角度 = i / 半径 * math.pi / 5
        x = 幅 + round(半径 * math.cos(角度))
        y = 高さ // 2 * 4 + 2 + round(半径 * math.sin(角度))
        座標 = x // 2, y // 4
        if 0 <= y < 高さ * 4:
            ビット = ((1, 2, 4, 64), (8, 16, 32, 128))[x % 2][y % 4]
            点[座標] = 点.get(座標, 0) | ビット
    色 = 前景色(混色(青, (0, 0, 0), 進度))
    円 = "".join(配置(x, y, chr(0x2800 + 値)) for (x, y), 値 in 点.items())
    中心 = 配置(幅 // 2, 高さ // 2, "●" if 進度 < 0.5 else "·")
    return 色 + 円 + 前景色(混色(白, 紺, 進度)) + 中心


def 終了演出(幅, 高さ):
    ロゴ = ロゴを読む(幅, 高さ)
    横幅 = max(map(len, ロゴ))
    左 = (幅 - 横幅) // 2
    上 = (高さ - len(ロゴ) - 4) // 2
    中央 = 高さ // 2
    長さ = min(80, 幅 - 4)
    棒の行 = 上 + len(ロゴ) + 2

    def 描画(内容, 秒):
        print("\033[?2026h\033[2J" + 内容 + リセット + "\033[?2026l", end="", flush=True)
        time.sleep(秒)

    def 進捗バー(率, 発光=0):
        見出し = "CLOSING PROCESSES"
        目盛 = []
        for i in range(長さ):
            量 = min(8, max(0, int(率 * 長さ * 8) - i * 8))
            色 = 混色(青, 光, i / 長さ) if 量 else 紺
            目盛.append(前景色(混色(色, 白, 発光)) + "░▏▎▍▌▋▊▉█"[量])
        文字色 = 前景色(混色(水色, 白, 発光))
        return [
            (棒の行 - 1, (幅 - len(見出し)) // 2, 文字色 + 見出し),
            (棒の行, (幅 - 長さ) // 2, "".join(目盛)),
            (棒の行 + 1, (幅 - 5) // 2, 文字色 + f"{int(率 * 100):3} %"),
        ]

    def ロゴ行(発光=0):
        return [(上 + i, 左, 行) for i, 行 in enumerate(ロゴを彩色(ロゴ, 横幅, 発光))]

    def まとめる(行一覧):
        return "".join(配置(x, y, 行) for y, x, 行 in 行一覧)

    # 走査線でロゴを描き、約1秒でバーを満たして発光。
    背景 = ""
    for y, x, 行 in ロゴ行():
        背景 += 配置(x, y, 行)
        描画(背景 + 配置(x, y + 1, 前景色(光) + "▔" * 横幅), 0.025)
    開始 = time.monotonic()
    while True:
        率 = min(1.0, time.monotonic() - 開始)
        描画(背景 + まとめる(進捗バー(率)), 0.02)
        if 率 == 1:
            break
    time.sleep(0.2)
    for 発光 in (0.8, 0.4, 0.0):
        描画(まとめる(ロゴ行(発光) + 進捗バー(1, 発光)), 0.05)

    # ブラウン管の消灯。上下から圧縮し、光の線を中心に絞って波紋を残す。
    for i in range(1, 17):
        t = i / 16
        倍率 = 1 - t ** 2.2
        半幅 = round(中央 * 倍率)
        内容 = ""
        for y, x, 行 in ロゴ行(t * t) + 進捗バー(1, t * t):
            内容 += 配置(x, 中央 + round((y - 中央) * 倍率), 行)
        境界 = 前景色(混色(紺, 白, t))
        内容 += 配置(0, 中央 - 半幅, 境界 + "▀" * 幅)
        if 中央 + 半幅 < 高さ:
            内容 += 配置(0, 中央 + 半幅, 境界 + "▄" * 幅)
        描画(内容, 0.025)
    for i in range(19):
        線幅 = max(2, round(幅 * (1 - i / 18) ** 2.2))
        線 = "".join(前景色(混色(白, 青, (2 * x / (線幅 - 1) - 1) ** 2)) + "━" for x in range(線幅))
        余光 = int(線幅 * 0.8)
        内容 = 配置((幅 - 線幅) // 2, 中央, 線) + 前景色(紺)
        内容 += 配置((幅 - 余光) // 2, 中央 - 1, "▁" * 余光)
        内容 += 配置((幅 - 余光) // 2, 中央 + 1, "▔" * 余光)
        描画(内容, 0.018)
    for i in range(1, 17):
        描画(波紋(幅, 高さ, i / 16), 0.035)
