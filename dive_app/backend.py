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
    for name in ("theme.css", "app.js", "settings.js", "tools.js"):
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
        self.settings = preferences.設定を読む()
        self.cancel = threading.Event()
        self.objects = {}
        self.saved = set()
        self.running_connections = self.settings.SQL接続

    def notify(self, message):
        if self.cancel.is_set():
            raise InterruptedError("処理を中止しました。")
        self.report(message)

    def public(self):
        return {k: v for k, v in asdict(self.settings).items() if type(v) in (bool, str, int)}

    def recent(self, page, row=None):
        if page not in history.PAGES:
            raise ValueError("履歴の種類が不正です。")
        if not self.settings.履歴を保存:
            return []
        path = preferences.設定パス.with_name("recent-" + page + ".json")
        if row is not None:
            entries = []
            if row:
                old = self.recent(page)
                entries = [row] + [x for x in old if x["options"] != row["options"]]
            path.parent.mkdir(parents=True, exist_ok=True)
            with NamedTemporaryFile("w", encoding="utf8", dir=path.parent, delete=False) as f:
                f.write(encode(entries[:self.settings.履歴件数]))
            Path(f.name).replace(path)
        return history.history_data(self.settings).get(page, [])

    def handle(self, d):
        op = d["op"]
        if op == "document":
            return document()
        if op == "init":
            from . import classic, fontawesome, formats
            from .cli import 引数解析器
            from .commands import コマンド解析器
            from .sql import swap
            try:
                servers, _ = self.servers()
                labels = [dict(name=s.表示名, key=s.接続名, prod=s.production, color=s.色) for s in servers]
            except ValueError as e:
                labels = []
                self.notify(str(e))
            parser = コマンド解析器(引数解析器, __version__)
            return dict(version=__version__, settings=self.public(), servers=labels, modes=list(swap.Mode),
                        icons=fontawesome.paths(), classic=classic.図形, colors=classic.色,
                        extensions=formats.アプリ別拡張子, start=json.loads(os.getenv("DIVE_OPEN") or "{}"),
                        help=[parser.format_help()] + [x.format_help() for x in parser._subparsers._group_actions[0].choices.values()])
        if op == "settingsExport":
            path = output(d) / preferences.個人設定名(self.settings.設定ファイル名)
            if path.exists():
                raise ValueError("同じ名前の設定ファイルが既にあります。")
            preferences.個人設定を書き出す(path, self.settings)
            return path
        if op == "settingsImport":
            value, _ = preferences.個人設定を読み込む(d["path"], self.settings)
            preferences.設定を保存(value)
            self.settings = value
            return self.public()
        if op == "connections":
            from .sql.config import SQL候補
            return dict(servers=[{k: v for k, v in asdict(server).items() if k != "保護値"}
                                 for server in self.saved_connections()],
                        schemas=self.settings.SQLスキーマ候補 or SQL候補("SQLスキーマ候補"),
                        roles=self.settings.SQL権限ロール候補 if self.settings.SQL権限ロール候補 is not None
                        else SQL候補("SQL権限ロール候補"))
        if op == "settings":
            valid = self.public()
            opts = {k: v for k, v in d["settings"].items() if k in valid and type(valid[k]) is type(v)}
            if "connections" in d:
                from .sql import config
                old = {s.接続名: s for s in self.saved_connections()}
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
            value = preferences.設定を変換(opts, self.settings)
            preferences.設定を保存(value)
            self.settings = value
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
        if op == "contents":
            return {k.as_posix(): v for k, v in self.files[d["item"]]}
        if op in ("extract", "extractLoad", "extractSave", "file"):
            return self.extract(d)
        return self.compare(d)

    def saved_connections(self):
        from .sql import config
        return config.接続一覧(self.settings.SQL接続) if self.settings.SQL接続 else config.SQL設定()[0]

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
            return extraction.export(output(d), self.items, self.source, self.settings, d["html"], d["split"], d["log"])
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

    def compare(self, d):
        from . import batch, comparison_export, comparison_import, comparison_store, diff_rows, file_compare
        op = d["op"]
        if op == "compare":
            self.record = file_compare.比較を実行(d["paths"], d["mode"], None, "", self.notify,
                                          シートを含む=d["sheets"], VBA保存差分を無視=d["ignore"])
        elif op == "text":
            items = [batch.抽出項目(Path(name), None, "成功", "", {Path("テキスト比較"): d[key]}, {})
                     for name, key in (("変更前", "before"), ("変更後", "after"))]
            self.record = comparison_store.比較記録(None, None, "テキスト比較", items)
        elif op == "compareLoad":
            path = Path(d["paths"])
            self.record = comparison_import.比較HTMLを読む(path) if path.is_file() else comparison_store.比較記録を読む(path)
        elif op == "compareSave":
            if d["html"]:
                return comparison_export.export_html(output(d), self.settings, self.record, self.pair, True, None)
            return comparison_export.export_folder(output(d), self.settings, self.record, d["split"], d["log"])
        elif op in ("annotations", "annotate", "parallel"):
            from dataclasses import replace
            from getpass import getuser
            path, item = list(self.diffs.items())[d["index"]]
            if op == "parallel":
                aligned = diff_rows.差分を整列(list(item.行を列挙()), item)
                return [[aligned.全行[i] if i is not None else None for i in pair] for pair in aligned.左右]
            if op == "annotate":
                pos = comparison_store.行参照(*self.pair, path.as_posix(), d["side"], d["line"])
                if pos.side not in ("file", "old", "new", "diff") or type(pos.line) is not int or pos.line < 1:
                    raise ValueError("コメントの位置が不正です。")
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
        self.diffs = diff_rows.差分一覧を取得(self.record, *self.pair)
        return dict(files=[str(i.パス) for i in self.record.結果],
                    notices=[i.診断 for i in self.record.結果 if i.診断],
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
