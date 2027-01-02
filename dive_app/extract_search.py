"""抽出ファイルの行と、Excel のセル表示値を検索する。"""
import json
import re
import unicodedata

from .worksheet import セル順


def width_fold(text):
    # 互換文字全般は変換せず、全角・半角だけを揃える。濁点は前の仮名とまとめる。
    chars, offsets = [], []
    for m in re.finditer(r"[ｦ-ﾝ][ﾞﾟ]|.", text, re.S):
        char = m[0]
        if unicodedata.east_asian_width(char[0]) in ("F", "H"):
            char = unicodedata.normalize("NFKC", char)
        chars.append(char)
        offsets.extend([m.start()] * len(char))
    offsets.append(len(text))
    return "".join(chars), offsets


def matcher(options):
    fold = options.get("ignoreWidth")
    term = options["query"]
    if fold:
        term = width_fold(term)[0]
    pattern = re.escape(term)
    if options.get("wildcard"):
        pattern = "".join({"*": ".*?", "?": "."}.get(c, re.escape(c)) for c in re.sub(r"\*+", "*", term))
        if pattern == ".*?":
            pattern = ".+"
    if options.get("word"):
        pattern = rf"(?<!\w)(?:{pattern})(?!\w)"
    rx = re.compile(pattern, re.S | (0 if options.get("caseSensitive") else re.I))

    def matches(text):
        value, offsets = width_fold(text) if fold and re.search("[　！-￮]", text) else (text, None)
        found = (rx.fullmatch(value),) if options.get("whole") else rx.finditer(value)
        for match in found:
            if match and match.end() > match.start():
                a, b = match.span()
                yield (offsets[a], offsets[b]) if offsets else (a, b)
                if not options.get("positions"):
                    break
    return matches


def cell_values(text, target, by_column):
    cells = []
    for line in text.split("\n"):
        if not line.strip():
            continue
        cell = json.loads(line)
        if not isinstance(cell, dict) or not isinstance(cell.get("番地"), str):
            continue
        for kind in ("値", "数式"):
            if target not in (kind, "セル") or kind not in cell:
                continue
            value = cell[kind]
            if isinstance(value, dict):
                if value.get("型") == "真偽値":
                    value = "TRUE" if value.get("値") == "1" else "FALSE"
                else:
                    value = value.get("式" if kind == "数式" else "値")
            if value is not None:
                cells.append((cell["番地"], kind, str(value)))

    def order(cell):
        row, length, column = セル順(cell[0])
        return (length, column, row) if by_column else (row, length, column)
    return sorted(cells, key=order)


def search(session, options):
    matches = matcher(options)
    target = options.get("target", "すべて")
    cells = target in ("セル", "数式", "値")
    hits = []
    for i, item in enumerate(session.items):
        if options.get("item", i) != i:
            continue
        for j, path in enumerate(item.view.保存ファイル):
            if options.get("index", j) != j:
                continue
            if session.cancel.is_set():
                raise InterruptedError("検索を中止しました。")
            if cells and path.name != "セル.jsonl":
                continue
            if target == "VBAソース" and "VBAソース" not in path.parts and path.suffix.lower() not in {".bas", ".cls", ".vba", ".frm"}:
                continue
            key = (i, j, path.as_posix())
            try:
                text = session.extract_text(item, path)
                if cells:
                    for address, kind, value in cell_values(text, target, options.get("byColumn")):
                        match = next(matches(value), None)
                        if match:
                            hits.append((key, address, value, *match, kind))
                    continue
            except (OSError, ValueError, KeyError):
                continue
            lines = re.split(r"\r\n?|\n|\u2028|\u2029", text)
            for n, line in enumerate(lines, 1):
                for a, b in matches(line):
                    hits.append((key, n, line, a, b) if options.get("positions") else (key, n, line))
    return hits
