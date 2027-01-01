"""配布ランチャーのパス解決。"""

import os
import sys
from pathlib import Path

from ..release import ランチャー名, 開発用ランチャー


def ランチャーを取得(配布先, 本体):
    # スタートアップや再起動では実際の起動元を優先する。
    起動元 = Path(os.environ.get("DIVE_LAUNCHER_PATH", ""))
    実行先 = Path(sys.executable).resolve()
    候補 = [起動元]
    if 配布先 is not None:
        候補.append(配布先 / ランチャー名)
    if 実行先.name.lower() == ランチャー名.lower():
        候補.append(実行先.parent / 開発用ランチャー)
    else:
        候補.append(本体.parent / ランチャー名)
    for パス in 候補:
        if (パス.is_absolute() and パス.name.lower() == ランチャー名.lower()
                and パス.is_file() and パス.resolve() != 実行先):
            return パス
    raise FileNotFoundError(f"起動用ランチャーが見つかりません。{ランチャー名} から起動してください。")


def 起動アニメーションを再生(画面):
    """開発時の単独プレビュー。"""
    import subprocess
    path = Path(__file__).resolve().parents[2] / "dist" / 開発用ランチャー
    subprocess.Popen([path, "--preview", "--once"])
