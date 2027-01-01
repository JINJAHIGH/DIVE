"""CLI からも配布ランチャーの WebView2 画面を開く。"""

import json
import os
import subprocess
import sys
from pathlib import Path


def GUIを起動(ページ="extract", パス一覧=(), 比較フォルダ=None, モード="自動", 実行=False, *, 再起動=False):
    from ..release import リリース設定を読む
    from .launcher import ランチャーを取得

    if os.environ.get("DIVE_READY_EVENT"):
        from ..runtime import 通知
        通知("DIVE", "配布用ランチャーを 1.51.46 以降に更新してください。", True)
        return 1
    if getattr(sys, "frozen", False):
        _, folder = リリース設定を読む()
        path = ランチャーを取得(folder, Path(sys.executable))
    else:
        path = Path(__file__).resolve().parents[2] / "dist/launcher/DIVE.exe"
    args = dict(page=ページ, paths="\n".join(パス一覧), load=str(比較フォルダ or ""), mode=モード, run=実行)
    env = dict(os.environ, PYINSTALLER_RESET_ENVIRONMENT="1")
    if ページ == "extract" and not (パス一覧 or 比較フォルダ or 実行) and モード == "自動":
        env.pop("DIVE_OPEN", None)
    else:
        env["DIVE_OPEN"] = json.dumps(args, ensure_ascii=False)
    subprocess.Popen([path], cwd=path.parent, env=env)
    return 0
