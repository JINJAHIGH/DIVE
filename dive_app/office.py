"""Office・テキスト比較画面の表示用データ。Qt に依存しない。"""
import re
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from . import batch, comparison_export, comparison_sources, diff_rows
from .paths import HTML出力名, 出力ファイル名, 日本時間, 結果フォルダを作成, 結果フォルダ名


def location(text, position=None):
    for match in re.finditer(r'(?:[A-Za-z]:[\\/]|\\\\)[^"<>|?*\r\n]*', text):
        raw = match.group()
        for end in [len(raw)] + [m.start() for m in reversed(list(re.finditer(r"[\s（）、。，）]", raw)))]:
            if position is not None and not match.start() <= position <= match.start() + end:
                continue
            path = Path(raw[:end].rstrip())
            if path.is_absolute():
                if path.is_file():
                    return path.parent
                if path.is_dir():
                    return path
    return None


def search(d, settings, folder, notify, lines):
    from .commands import 項目情報
    if not d["keyword"].strip():
        raise ValueError("検索キーワードを入力してください。")
    files = {}
    for value in lines(d["paths"]):
        path = Path(value)
        if d.get("folder") and not path.is_dir():
            raise ValueError("検索フォルダを指定してください。")
        paths = batch.フォルダを検索(path, d["recursive"], lines(d["dirs"]), lines(d["exclude"])) if path.is_dir() else [path]
        files.update(dict.fromkeys(paths))
    if not files:
        raise ValueError("検索対象のファイルがありません。")
    root = 結果フォルダを作成(folder.resolve(), next(iter(files)).name, 書式=d.get("name") or settings.検索フォルダ名)
    results = batch.一括抽出(files, root, notify, まとめ=d["split"], 詳細ログ=d["log"])
    matches = [dict(zip(("path", "kind", "location", "value"), row, strict=True))
               for row in batch.一致箇所を検索(results, d["keyword"], d["kind"], notify)]
    return dict(output=str(root), count=len(matches), matches=matches, files=[項目情報(r) for r in results])


def compare_pair(record, requested=None, chronological=False):
    pair = (0, 1)
    if requested is not None:
        pair = tuple(requested)
    elif chronological and record.旧版差分 is None and record.フォルダ is None:
        times = [(datetime.fromisoformat(r.更新日時).timestamp(), i)
                 for i, r in enumerate(record.結果) if r.更新日時]
        if times and min(times)[0] != max(times)[0]:
            pair = min(times)[1], max(times)[1]
    if len(pair) != 2 or pair[0] == pair[1] or not all(type(i) is int and 0 <= i < len(record.結果) for i in pair):
        raise ValueError("異なる2件を指定してください。")
    if record.旧版差分 is not None and pair not in record.旧版差分:
        raise ValueError("保存されていない組み合わせです。")
    return pair


def summary(record, pair, diffs, settings):
    from .file_compare import ファイル内容

    left, right = (record.結果[i] for i in pair)
    sources = comparison_sources.元ファイルの一覧(diffs, left, right, record.モード, record.ファイル対応.get(pair))
    files = []
    for path, item in diffs.items():
        original = right if item.右 is not None else left
        name = original.パス if path == ファイル内容 else path
        sheet = item.種類 == diff_rows.シート差分の種類 and (
            item.既存行 is None or item.左 is not None or item.右 is not None
        )
        table = sheet or isinstance(item.左, dict) or isinstance(item.右, dict) or name.suffix.lower() in {".json", ".csv", ".tsv"}
        files.append(dict(title=comparison_sources.一覧の表示名(item), name=str(name), table=table, sheet=sheet,
                          label=comparison_sources.ファイル種別(name), notice=item.注記))
    statuses = [(str(p), s, detail) for r in record.結果 for p, s, detail in r.処理明細 or [(r.パス, r.状態, r.診断)]]
    legacy = record.旧版差分 is not None
    return dict(files=[str(i.パス) for i in record.結果], pair=pair, legacy=legacy,
                targets=[b for a, b in record.旧版差分 if a == 0] if legacy else [],
                timestamps=[datetime.fromisoformat(r.更新日時).astimezone(日本時間).strftime("%Y/%m/%d %H:%M")
                            if r.更新日時 else "" for r in record.結果],
                folder=record.フォルダ, fallback=record.フォルダ or left.パス.parent,
                htmlName=HTML出力名(left.パス.name, settings.テキストHTML名 if record.モード == "テキスト比較" else settings.比較HTML名),
                outputName=結果フォルダ名(record.結果[0].パス.name, settings.比較フォルダ名),
                statuses=statuses, office=any(i.保存用抽出 for i in record.結果),
                failed=left.状態 == "失敗" or right.状態 == "失敗",
                notices=[i.診断 for i in record.結果 if i.診断], details=files,
                sources=[[str(p), date.isoformat() if date else None, size, kind] for (kind, p), date, size in sources.values()],
                diffs=[[str(k), v.状態] for k, v in diffs.items()])


def save_html(session, d, folder):
    record, diffs = session.record, session.diffs
    names = list(diffs)
    visible = None
    if "visible" in d:
        visible = {names[i]: diffs[names[i]] for i in d["visible"]}
    selected = names[d["selected"]] if d.get("selected") is not None else None
    languages = {Path(k): v for k, v in d.get("languages", {}).items() if v}
    def save(root):
        return comparison_export.export_html(root, session.settings, record, session.pair,
                                             d.get("showAll", True), selected, visible, languages=languages)
    if not d.get("destination"):
        return save(folder)
    path = Path(d["destination"])
    if path.parent.resolve() != folder.resolve() or path.suffix.lower() != ".html":
        raise ValueError("HTML の保存先を選び直してください。")
    with TemporaryDirectory(dir=folder) as temp:
        return save(Path(temp)).replace(path)


def layout(rows, item=None):
    aligned = diff_rows.差分を整列(rows, item)
    return dict(highlights=aligned.文字差分, blocks=diff_rows.変更ブロック(rows),
                changes=list(diff_rows.差分のみの行番号(rows)),
                pairs=list(zip(aligned.元の行(0), aligned.元の行(1))))


def text_files(settings, folder, d):
    from .gui.syntax import 言語の拡張子
    from .output import テキストを保存
    ext = 言語の拡張子(d["language"])
    paths = [folder / 出力ファイル名(key, getattr(settings, "テキスト"+key+"名"), ext) for key in ("変更前", "変更後")]
    if paths[0] == paths[1]:
        raise ValueError("変更前と変更後の出力名を分けてください。")
    if any(p.is_dir() for p in paths):
        raise ValueError("同じ名前のフォルダがあるため出力できません。")
    existing = {str(p): p.stat().st_mtime_ns for p in paths if p.exists()}
    if d.get("preview"):
        return {k: str(v) for k, v in existing.items()}
    if any(d.get("replace", {}).get(k) != str(v) for k, v in existing.items()):
        raise ValueError("同名のファイルがあります。保存先を確認してください。")
    with TemporaryDirectory(dir=folder) as temp:
        for p, text in zip(paths, (d["before"], d["after"]), strict=True):
            テキストを保存(Path(temp)/p.name, text)
        for p in paths:
            source = Path(temp)/p.name
            if str(p) in existing:
                if existing[str(p)] != p.stat().st_mtime_ns:
                    raise ValueError("確認後にファイルが更新されました。")
                source.replace(p)
            else:
                source.rename(p)
    return folder
