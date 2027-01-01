"""DIVE の WebView2 ホスト専用の処理窓口。画面操作・描画はホストで行う。"""
import io
import json
import os
import re
import threading
from dataclasses import asdict, is_dataclass
from datetime import datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from . import __version__, history, preferences


def encode(value):
    return json.dumps(value, ensure_ascii=False, default=lambda v: asdict(v) if is_dataclass(v) else str(v))


def document():
    root = Path(__file__).parent / "web"
    page = (root / "index.html").read_text("utf8")
    logo = (root.parent / "assets/DIVE.svg").read_text("utf8").strip()
    page = page.replace("<!--logo-->", logo.replace('color="#0969DA"', 'id="logo"'))
    for name in ("theme.css", "app.js", "sidebar.js", "settings.js", "tools.js"):
        page = page.replace("/*" + name + "*/", (root / name).read_text("utf8"))
    from .report_assets import asset
    for name in ("grid.css", "grid.js", "preview.js", "extract.js", "sql.js"):
        page = page.replace("/*" + name + "*/", asset(name))
    return page


def lines(text):
    return [x.strip().strip('"') for x in text.splitlines() if x.strip().strip('"')]


def output(data):
    if not data.get("output", "").strip():
        raise ValueError("保存先フォルダを指定してください。")
    return Path(data["output"])


class Session:
    def __init__(self, notify):
        self.report = notify
        self.settings, self.warning = preferences.設定を診断()
        self.cancel = threading.Event()
        self.objects = {}
        self.saved = set()
        self.preview = None
        self.running_connections = self.settings.SQL接続

    def notify(self, message):
        if self.cancel.is_set():
            raise InterruptedError("処理を中止しました。")
        self.report(message)

    def public(self, settings=None):
        return {k: v for k, v in asdict(settings or self.settings).items() if type(v) in (bool, str, int)}

    @staticmethod
    def write_history(page, records):
        path = preferences.設定パス.with_name("recent-" + page + ".json")
        path.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile("w", encoding="utf8", dir=path.parent, delete=False) as f:
            f.write(encode(records))
        Path(f.name).replace(path)

    def recent(self, page, row=None):
        if page not in history.PAGES:
            raise ValueError("履歴の種類が不正です。")
        if not self.settings.履歴を保存 and row != []:
            return []
        if row is not None:
            entries = []
            if row:
                old = self.recent(page)
                entries = [row] + [x for x in old if x["options"] != row["options"]]
            self.write_history(page, entries[:self.settings.履歴件数])
        return history.history_data(self.settings).get(page, [])

    def handle(self, d):
        op = d["op"]
        if op == "clear":
            names = {"text": ("text_session",), "files": ("record", "diffs", "pair"),
                     "extract": ("items", "files", "source"), "search": ("matches",)}
            for key in names[d["group"]]:
                vars(self).pop(key, None)
            return None
        if d.get("textScope") and op in {"text", "diff", "pair", "findDiff", "annotate", "annotations", "parallel", "compareSave"}:
            if not hasattr(self, "text_session"):
                self.text_session = Session(self.report)
            sub = self.text_session
            sub.settings, sub.cancel = self.settings, self.cancel
            return sub.handle({**d, "textScope": False})
        if op == "saveLog":
            from .paths import 出力ファイル名
            path = output(d) / 出力ファイル名("実行ログ", self.settings.実行ログ名, ".txt")
            with path.open("x", encoding="utf-8-sig") as stream:
                stream.write(d["text"])
            return path
        if op == "document":
            return document()
        if op == "init":
            from . import about_symbols, classic, fontawesome, formats
            from .cli import 引数解析器
            from .commands import コマンド解析器
            from .gui import syntax
            from .sql import swap
            try:
                servers, _ = self.servers()
                labels = [dict(name=s.表示名, key=s.接続名, prod=s.production, color=s.色) for s in servers]
            except ValueError as e:
                labels = []
                self.notify(str(e))
            parser = コマンド解析器(引数解析器, __version__)
            from .sql.config import SQL候補
            defaults = {k: v for k, v in asdict(preferences.GUI設定()).items() if type(v) in (bool, str, int)}
            return dict(defaults=defaults, warning=self.warning,
                        schemas=self.settings.SQLスキーマ候補 or SQL候補("SQLスキーマ候補"),
                        roles=self.settings.SQL権限ロール候補 if self.settings.SQL権限ロール候補 is not None
                        else SQL候補("SQL権限ロール候補"), languages=list(syntax.言語一覧), light=syntax.ライト, dark=syntax.ダーク,
                        themes=preferences.テーマ一覧, seasons=preferences.季節テーマ一覧,
                        version=__version__, settings=self.public(), servers=labels, modes=list(swap.Mode),
                        about=about_symbols.記号,
                        sidebar={key: fontawesome.svg(key) for key in (
                            "file-lines", "clone", "magnifying-glass", "code-branch", "database",
                            "gear", "sun", "moon", "circle-question", "thumbtack", "chevron-right")},
                        icons=fontawesome.paths(), classic=classic.図形, colors=classic.色,
                        extensions=formats.アプリ別拡張子, start=json.loads(os.getenv("DIVE_OPEN") or "{}"),
                        help=[parser.format_help()] + [x.format_help() for x in parser._subparsers._group_actions[0].choices.values()])
        if op == "recover":
            if self.warning:
                preferences.設定を復旧(再作成=True)
                self.settings, self.warning = preferences.設定を診断()
            return self.public()
        if op == "settingsImport":
            value, startup, recent = preferences.個人設定を読み込む(d["path"], self.settings, with_history=True)
            self.preview = value, recent
            return dict(settings=self.public(value), startup=startup, history=bool(recent))
        if op == "discardImport":
            self.preview = None
            return
        base, recent = self.preview if d.get("imported") and self.preview else (self.settings, None)
        if op == "connections":
            from .sql.config import SQL候補
            if d.get("defaults"):
                base = preferences.GUI設定()
            return dict(servers=[{k: v for k, v in asdict(server).items() if k != "保護値"}
                                 for server in self.saved_connections(base)],
                        schemas=base.SQLスキーマ候補 or SQL候補("SQLスキーマ候補"),
                        roles=base.SQL権限ロール候補 if base.SQL権限ロール候補 is not None
                        else SQL候補("SQL権限ロール候補"))
        if op in ("settings", "settingsExport"):
            from .paths import 結果フォルダ名

            valid = self.public()
            opts = {k: v for k, v in d.get("settings", {}).items() if k in valid and type(valid[k]) is type(v)}
            for key in preferences.既定名.keys() & opts.keys():
                opts[key] = opts[key].strip() or preferences.既定名[key]
                try:
                    結果フォルダ名("example.xlsm", opts[key])
                except ValueError:
                    raise ValueError(f"{key}のタグと波括弧を確認してください。") from None
            if "connections" in d:
                from .sql import config
                old = {s.接続名: s for s in self.saved_connections(base)}
                edited = d["connections"]
                for server in edited["servers"]:
                    secret = server.pop("password", "")
                    prev = old.get(server["接続名"])
                    protected = ""
                    if server["認証"] == "SQL":
                        if secret:
                            protected = config.保護(secret)
                        elif prev and prev.server == server["server"] and prev.ユーザー == server["ユーザー"]:
                            protected = prev.保護値
                        if not protected:
                            raise ValueError("SQL認証のパスワードを入力してください。")
                    server["保護値"] = protected
                config.接続一覧(edited["servers"])
                opts.update(SQL接続=edited["servers"], SQLスキーマ候補=edited["schemas"], SQL権限ロール候補=edited["roles"])
            value = preferences.設定を変換(opts, base)
            if op == "settingsExport":
                path = output(d) / preferences.個人設定名(value.設定ファイル名)
                if path.exists():
                    raise ValueError("同じ名前の設定ファイルが既にあります。")
                preferences.個人設定を書き出す(path, value, d.get("startup"),
                                         history=history.history_data(value) if d.get("history") else None)
                return path
            trim = value.履歴件数 < self.settings.履歴件数 or value.履歴日数 < self.settings.履歴日数
            preferences.設定を保存(value)
            self.settings = value
            if d.get("imported"):
                self.preview = None
            if trim or isinstance(recent, dict):
                stored = history.history_data(value)
                for page in history.PAGES:
                    rows = stored.get(page, [])
                    if isinstance(recent, dict):
                        rows += history.valid_records(page, recent.get(page, []))
                    if rows or page in stored:
                        rows.sort(key=lambda r: r["time"], reverse=True)
                        unique = {json.dumps(row, sort_keys=True): row for row in rows}
                        self.write_history(page, list(unique.values())[:value.履歴件数])
            return self.public()
        if op == "startup":
            from .gui import startup
            if "enable" in d:
                startup.自動起動の登録を書き込む(d["enable"])
            return startup.自動起動の登録を読む()
        if op == "history":
            return self.recent(d["page"], d.get("record"))
        if op == "openSaved":
            path = Path(d["path"])
            if path not in self.saved:
                raise ValueError("今回出力したファイルまたはフォルダを指定してください。")
            if path.is_dir() or path.suffix.lower() == ".html":
                os.startfile(path)
            return None
        if op == "releaseDate":
            from . import release
            from .paths import 日本時間

            root, _ = release.リリース設定を読む()
            seconds = release.現在版の日時(root, self.cancel)
            return datetime.fromtimestamp(int(seconds), 日本時間).strftime("%Y/%m/%d %H:%M") if seconds else "未確認"
        if op == "update":
            from . import release
            root, _ = release.リリース設定を読む()
            latest = release.配布状況(root)[1] if root else None
            return latest.バージョン if latest else ""
        if op == "git":
            from .workspace import git
            return git(self, d)
        if op == "sql":
            from .workspace import sql
            return sql(self, d)
        if op == "search":
            from types import SimpleNamespace

            from .commands import 検索
            options = SimpleNamespace(paths=lines(d["paths"]), query=d["keyword"], kind=d["kind"],
                                      output=output(d), recursive=d["recursive"], exclude_dir=lines(d["dirs"]),
                                      exclude_file=lines(d["exclude"]), tsv=None, group_by_type=d["split"], debug_log=d["log"])
            _, result = 検索(options, self.notify)
            self.matches = result["matches"]
            return result
        if op == "tsv":
            from .commands import TSVを書き出す
            path = output(d) / datetime.now().strftime("検索結果_%Y%m%d_%H%M%S_%f.tsv")
            TSVを書き出す(path, ("path", "kind", "location", "value"), self.matches)
            return path
        if op in ("findDiff", "findExtract"):
            term = d["query"]
            pattern = re.escape(term)
            if d.get("wildcard"):
                pattern = "".join({"*": ".*?", "?": "."}.get(c, re.escape(c)) for c in re.sub(r"\*+", "*", term))
                if pattern == ".*?":
                    pattern = ".+"
            if d.get("word"):
                pattern = rf"(?<!\w)(?:{pattern})(?!\w)"
            rx = re.compile(pattern, 0 if d.get("caseSensitive") else re.I)
            hits = []
            if op == "findDiff":
                files = list(self.diffs.values())
                groups = ((i, (r[3] for r in files[i].行を列挙())) for i in d["visible"])
            else:
                groups = (((i, j, str(path)), text.splitlines()) for i, files in enumerate(self.files)
                          for j, (path, text) in enumerate(files))
            for key, rows in groups:
                for n, line in enumerate(rows, 1):
                    if rx.search(line):
                        hits.append((key, n, line))
                        if len(hits) == 500:
                            return hits
            return hits
        if op == "sqlDiff":
            from .diff_rows import 差分項目
            left, right = d["before"], d["after"]
            item = 差分項目(Path("定義.sql"), "変更" if left != right else "同一", "テキスト", left, right)
            return list(item.行を列挙())
        if op == "syntax":
            from .gui import syntax
            rows = d["rows"]
            language = d["language"] or syntax.言語を判定(Path(d["name"]), "\n".join(r[3] for r in rows[:100]))
            if language in syntax.追加言語:
                spans = syntax.追加言語の差分を色分け(rows, language, "diff")
            elif language == "SQL":
                spans = list(syntax.SQL差分の構文(rows, "diff"))
            elif language in ("VBA", "JSON"):
                parse = syntax.VBAを色分け if language == "VBA" else syntax.JSONを色分け
                spans = [list(parse(r[3])) for r in rows]
            else:
                spans = []
            return dict(language=language, spans=spans)
        if op == "textFiles":
            from tempfile import TemporaryDirectory

            from .gui.syntax import 言語の拡張子
            from .output import テキストを保存
            from .paths import 出力ファイル名
            folder = output(d)
            ext = 言語の拡張子(d["language"])
            names = [出力ファイル名(key, getattr(self.settings, "テキスト"+key+"名"), ext) for key in ("変更前", "変更後")]
            if Path(names[0]) == Path(names[1]):
                raise ValueError("変更前と変更後の出力名を分けてください。")
            with TemporaryDirectory(dir=folder) as temp:
                for name, text in zip(names, (d["before"], d["after"])):
                    if (folder/name).exists():
                        raise ValueError(f"{name} は既に存在します。別の保存先を選んでください。")
                    テキストを保存(Path(temp)/name, text)
                for name in names:
                    (Path(temp)/name).rename(folder/name)
            return folder
        if op == "contents":
            return {k.as_posix(): v for k, v in self.files[d["item"]]}
        if op in ("extract", "extractLoad", "extractSave", "file"):
            return self.extract(d)
        return self.compare(d)

    def saved_connections(self, settings=None):
        from .sql import config
        servers = (settings or self.settings).SQL接続
        return config.接続一覧(servers) if servers else config.SQL設定()[0]

    def servers(self):
        from .sql import config
        servers, limit = config.SQL設定()
        if self.running_connections:
            servers = config.接続一覧(self.running_connections)
        return servers, limit

    def extract(self, d):
        from .gui import extraction
        op = d["op"]
        if op == "file":
            return self.files[d["item"]][d["index"]][1]
        if op == "extractSave":
            items = [self.items[d["item"]]] if "item" in d else self.items
            return extraction.export(output(d), items, self.source, self.settings, d["html"], d["split"], d["log"])
        if not lines(d["paths"]):
            raise ValueError("対象を指定してください。")
        root = Path(lines(d["paths"])[0])
        warnings = []
        if op == "extractLoad":
            items = extraction.load(root)
        else:
            paths = [root]
            if root.is_dir():
                paths, children = extraction.scan(root)
                if d["recursive"]:
                    paths += children
            items, warnings = extraction.extract(paths, d["sheets"], self.notify, root)
        if not items:
            raise ValueError("\n".join(warnings) or "抽出できるファイルがありません。")
        files = [list(item.files().items()) for item in items]
        self.items, self.files, self.source = items, files, root
        return dict(files=[dict(name=i.label or i.name, paths=[str(k) for k, _ in f]) for i, f in zip(items, files)],
                    warnings=warnings)

    def move_notes(self, record, d):
        from dataclasses import replace
        from difflib import SequenceMatcher

        from .diff_rows import 差分一覧を取得

        def values(item):
            return [r[3] for r in next(iter(差分一覧を取得(item, 0, 1).values())).行を列挙()]

        notes = self.text_record.コメント
        record.コメント = {p: note for p, note in notes.items() if p.side == "file"}
        for i, side in enumerate(("old", "new", "diff")):
            if not any(p.side == side for p in notes):
                continue
            if side == "diff":
                before, after = values(self.text_record), values(record)
            else:
                before = self.text_values[i].splitlines()
                after = d[("before", "after")[i]].splitlines()
            mapping = {}
            for tag, a, b, c, e in SequenceMatcher(None, before, after).get_opcodes():
                if tag in ("equal", "replace"):
                    mapping.update(zip(range(a+1, b+1), range(c+1, e+1)))
            for p, note in notes.items():
                if p.side != side or p.line not in mapping or (p.end_line or p.line) not in mapping:
                    continue
                pos = replace(p, line=mapping[p.line])
                if p.end_line:
                    end = mapping[p.end_line]
                    start_col = min(p.start_column, len(after[pos.line-1]))
                    end_col = min(p.end_column, len(after[end-1]))
                    if end > pos.line or end_col > start_col:
                        pos = replace(pos, start_column=start_col, end_line=end, end_column=end_col)
                    else:
                        pos = replace(pos, start_column=None, end_line=None, end_column=None)
                record.コメント[pos] = note

    def compare(self, d):
        from . import batch, comparison_export, comparison_import, comparison_store, diff_rows, file_compare
        op = d["op"]
        if op == "compare":
            self.partial = d.get("partial", False)
            self.record = file_compare.比較を実行(d["paths"], d["mode"], None, "", self.notify,
                                          シートを含む=d["sheets"], VBA保存差分を無視=d["ignore"])
        elif op == "text":
            items = [batch.抽出項目(Path(name), None, "成功", "", {Path("テキスト比較"): d[key]}, {})
                     for name, key in (("変更前", "before"), ("変更後", "after"))]
            record = comparison_store.比較記録(None, None, "テキスト比較", items)
            if d.get("continueText") and getattr(self, "text_record", None) is not None:
                self.move_notes(record, d)
            self.partial = False
            self.text_record = self.record = record
            self.text_values = (d["before"], d["after"])
        elif op == "compareLoad":
            self.partial = False
            path = Path(d["paths"])
            self.record = comparison_import.比較HTMLを読む(path) if path.is_file() else comparison_store.比較記録を読む(path)
        elif op == "compareSave":
            if d["html"]:
                visible = None
                if "visible" in d:
                    selected = set(d["visible"])
                    visible = {k: v for i, (k, v) in enumerate(self.diffs.items()) if i in selected}
                return comparison_export.export_html(output(d), self.settings, self.record, self.pair, True, None, visible)
            return comparison_export.export_folder(output(d), self.settings, self.record, d["split"], d["log"])
        elif op in ("annotations", "annotate", "parallel"):
            from dataclasses import replace
            from getpass import getuser
            path, item = list(self.diffs.items())[d["index"]]
            if op == "parallel":
                aligned = diff_rows.差分を整列(list(item.行を列挙()), item)
                return [[aligned.全行[i] if i is not None else None for i in pair] for pair in aligned.左右]
            if op == "annotate":
                pos = comparison_store.行参照(*self.pair, path.as_posix(), d["side"], d["line"],
                                           d.get("start_column"), d.get("end_line"), d.get("end_column"))
                if pos.side not in ("file", "old", "new", "diff") or type(pos.line) is not int or pos.line < 1:
                    raise ValueError("コメントの位置が不正です。")
                bounds = (pos.start_column, pos.end_line, pos.end_column)
                if pos.side == "file":
                    if pos.line != 1 or any(v is not None for v in bounds):
                        raise ValueError("ファイル全体を選び直してください。")
                else:
                    col = {"old": 1, "new": 2, "diff": 0}[pos.side]
                    lengths = {(r[col] if col else n): len(r[3]) for n, r in enumerate(item.行を列挙(), 1)
                               if not col or r[col]}
                    if pos.line not in lengths:
                        raise ValueError("指定した行は存在しません。")
                    if any(v is not None for v in bounds) and not (
                        all(type(v) is int for v in bounds)
                        and pos.end_line in lengths and pos.line <= pos.end_line
                        and 0 <= pos.start_column <= lengths[pos.line]
                        and 0 <= pos.end_column <= lengths[pos.end_line]
                        and (pos.line < pos.end_line or pos.start_column < pos.end_column)
                        and all(i in lengths for i in range(pos.line, pos.end_line + 1))
                    ):
                        raise ValueError("コメントの範囲を選び直してください。")
                old = self.record.コメント.get(pos)
                text = d["text"].strip()
                now, user = comparison_store.比較日時を取得(), getuser()
                note = replace(old, text=text, updated_at=now, updated_by=user) if old else comparison_store.行コメント(text, user, now)
                comparison_store.コメントを更新(self.record, pos, note if text else None, old)
            return [dict(pos=asdict(k), note=asdict(v)) for k, v in self.record.ファイルのコメント(*self.pair, path).items()]
        elif op == "diff":
            item = list(self.diffs.values())[d["index"]]
            return list(item.行を列挙())
        elif op != "pair":
            raise ValueError("未対応の操作です。")
        self.pair = tuple(d.get("pair", [0, 1]))
        if len(set(self.pair)) != 2:
            raise ValueError("異なる2件を指定してください。")
        if self.partial:
            from .folder_match import 対応を設定

            class NeedMatch(Exception):
                pass

            def choose(path, options):
                key = str(path)
                if key not in d.get("matches", {}):
                    raise NeedMatch(key, list(map(str, options)))
                return next((p for p in options if str(p) == d["matches"][key]), None)

            try:
                対応を設定(self.record, *self.pair, choose)
            except NeedMatch as exc:
                return dict(match=exc.args, pair=self.pair)
        from .comparison_sources import 元ファイルの一覧
        self.diffs = diff_rows.差分一覧を取得(self.record, *self.pair)
        sources = 元ファイルの一覧(self.diffs, *(self.record.結果[i] for i in self.pair),
                             self.record.モード, self.record.ファイル対応.get(self.pair))
        return dict(files=[str(i.パス) for i in self.record.結果],
                    notices=[i.診断 for i in self.record.結果 if i.診断],
                    sources=[[str(p), date.isoformat() if date else None, size] for (_, p), date, size in sources.values()],
                    diffs=[[str(k), v.状態] for k, v in self.diffs.items()])


class CancelSignal:
    def __init__(self, name):
        import ctypes
        from ctypes import wintypes
        self.kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel.OpenEventW.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR]
        self.kernel.OpenEventW.restype = wintypes.HANDLE
        self.kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
        self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        self.event = self.kernel.OpenEventW(0x00100000, False, name + "-Cancel")
        if not self.event:
            raise ctypes.WinError(ctypes.get_last_error())

    def is_set(self):
        return self.kernel.WaitForSingleObject(self.event, 0) == 0

    def close(self):
        self.kernel.CloseHandle(self.event)


def serve(name):
    if not re.fullmatch(r"DIVE-[0-9a-f]{32}", name):
        return 2
    with open("\\\\.\\pipe\\" + name, "r+b", buffering=0) as pipe:
        def send(value, prefix=""):
            pipe.write((prefix + encode(value) + "\n").encode("utf8"))

        session = Session(lambda message: send(dict(progress=str(message)), "+"))
        session.cancel = CancelSignal(name)
        reader = io.BufferedReader(pipe, 65536)
        while True:
            try:
                line = reader.readline()
            except (BrokenPipeError, ConnectionResetError):
                break
            if not line:
                break
            request = {}
            try:
                request = json.loads(line)
                result = session.handle(request)
                if isinstance(result, Path) and request.get("op") in ("extractSave", "compareSave", "sql", "git"):
                    session.saved.add(result)
                if session.cancel.is_set():
                    raise InterruptedError("中止を受け付けました。処理済みの内容は結果を確認してください。")
                send(dict(id=request.get("id"), result=result))
            except (BrokenPipeError, ConnectionResetError):
                break
            except Exception as error:
                send(dict(id=request.get("id"), error=str(error) or type(error).__name__))
        session.cancel.close()
    return 0
