"""Git / SQL 画面からドメイン処理への変換。画面に接続資格情報を渡さない。"""
import os
import re
import shutil
import subprocess
import time
from dataclasses import replace
from datetime import datetime
from pathlib import Path

from .backend import lines, output


def _git_rows(session):
    from .git_preview import 変更の表示名
    from .git_repository import Git変更

    state = session.state
    working = {c.パス: i for i, c in enumerate(state.未ステージ)}
    staged = {c.パス: i for i, c in enumerate(state.ステージ済み)}
    conflicts = {c.パス: i for i, c in enumerate(state.競合)}
    combined, conflict_files, rows = [], [], []
    for path in sorted(working.keys() | staged.keys() | conflicts.keys(),
                       key=lambda p: (p not in conflicts, p.casefold(), p)):
        if path in conflicts:
            conflict = state.競合[conflicts[path]]
            index = len(conflict_files) if conflict.現在 or conflict.相手 else None
            if index is not None:
                conflict_files.append(Git変更("U", conflict.現在, conflict.相手))
            rows.append(dict(path=path, label=path, kind="U", conflict=conflicts[path], index=index))
            continue
        a = state.ステージ済み[staged[path]] if path in staged else None
        b = state.未ステージ[working[path]] if path in working else None
        before, after = (a or b).前, (b or a).後
        kind = "D" if not after else "A" if not before else (a or b).種別
        if before and after and before.パス == after.パス:
            kind = "M" if before.モード == after.モード or not after.モード else "T"
        index = None
        if before or after:
            index = len(combined)
            combined.append(Git変更(kind, before, after))
        rows.append(dict(path=path, label=変更の表示名(a or b), work=working.get(path), staged=staged.get(path),
                         index=index, kind=kind if a and b and index is not None else (a or b).種別))
    session.changes.update(combined=combined, conflict=conflict_files)
    return rows


def _git_recent(session, d):
    rows = session.recent("git")
    if not session.settings.履歴を保存:
        return []
    path = d.get("repo")
    if d["action"] == "forget":
        rows = [r for r in rows if r["options"]["paths"] != path]
    else:
        opts = {"paths": path}
        for row in rows:
            if row["options"]["paths"] in (path, d.get("replacePath")):
                opts.update(row["options"])
                opts["paths"] = path
                break
        if d.get("source"):
            # URL 内の認証情報、クエリー文字列、フラグメントは保存しない。
            source = re.split("[?#]", d["source"], maxsplit=1)[0]
            opts["source"] = re.sub(r"(?i)^(https?://)[^/]*@", r"\1", source)
        if d.get("fetched"):
            times = opts.setdefault("fetchTimes", {})
            if opts.get("remote") and opts.get("fetched"):
                times.setdefault(opts["remote"], opts["fetched"])
            opts["remote"] = d["fetched"]
            times[opts["remote"]] = opts["fetched"] = str(int(time.time()))
        rows = [r for r in rows if r["options"]["paths"] not in (path, d.get("replacePath"))]
        rows.insert(0, dict(time=datetime.now().isoformat(timespec="seconds"), mode="開く", status="完了",
                            options=opts, count=str(len(session.state.未ステージ))))
    session.write_history("git", rows[:session.settings.履歴件数])
    return rows


def git(session, d):
    from . import git_operations
    from .git_preview import 変更の差分, 変更の表示名
    from .git_report import Git比較をHTML保存, Git比較範囲
    from .git_repository import Gitリポジトリ

    action = d["action"]
    if action == "cloneTarget":
        from ntpath import isreserved

        path = Path(d["repo"].strip())
        if not path.is_absolute() or not path.name or path.name.casefold() == ".git" or isreserved(path.name):
            return "フォルダ名まで入力するか、参照から親フォルダを選んでください。"
        return "" if path.parent.is_dir() else "実在する親フォルダを選んでください。"
    if not d["repo"].strip():
        raise ValueError("リポジトリのフォルダを指定してください。")
    if action == "forget":
        return _git_recent(session, d)
    if action == "exists":
        return Path(d["repo"]).is_dir()
    if action == "clone":
        Gitリポジトリ.クローン(d["value"], Path(d["repo"]))
    if action in ("refresh", "clone"):
        session.root = None
        session.repo = Gitリポジトリ(d["repo"])
    elif getattr(session, "root", None) != d["repo"]:
        raise ValueError("変更一覧を更新してください。")
    repo = session.repo

    def describe(items):
        return [[i.種別, 変更の表示名(i)] for i in items]

    if action not in ("refresh", "clone"):
        state = session.state
        index = d.get("index", 0)
        if action == "stashList":
            session.state = replace(state, 退避一覧=repo.退避一覧を読む())
            return session.state.退避一覧
        if action == "remember":
            return _git_recent(session, d)
        if action == "reportName":
            from .paths import HTML出力名
            return HTML出力名(repo.パス.name, session.settings.GitHTML名)
        if action in ("editConflict", "resolveEdited"):
            from .formats import 対応拡張子
            conflict = state.競合[index]
            current = repo.状態()
            repo.作業位置を確認(current, state)
            if conflict not in current.競合:
                raise ValueError("競合の状態が変わりました。")
            if action == "editConflict":
                path = repo.パス / conflict.パス
                if path.suffix.lower() in 対応拡張子 or not path.is_file() or path.is_symlink() or not path.resolve().is_relative_to(repo.パス.resolve()):
                    raise ValueError("テキストファイルを選択してください。")
                subprocess.Popen([str(Path(os.environ["SystemRoot"]) / "System32/notepad.exe"), str(path)])
                return None
            repo.ステージ((conflict.パス,))
            return git(session, dict(action="refresh", repo=d["repo"]))
        if action == "revision":
            rev = git_operations.コミットを解決(repo, d["revision"])
            return dict(id=rev, parents=git_operations.親を読む(repo, rev))
        if action == "code":
            for key, tail in (("LOCALAPPDATA", "Programs/Microsoft VS Code/Code.exe"),
                              ("ProgramFiles", "Microsoft VS Code/Code.exe"),
                              ("ProgramFiles(x86)", "Microsoft VS Code/Code.exe")):
                if os.getenv(key) and (exe := Path(os.environ[key])/tail).is_file():
                    env = os.environ.copy()
                    env.pop("ELECTRON_RUN_AS_NODE", None)
                    env.pop("VSCODE_IPC_HOOK_CLI", None)
                    subprocess.Popen([str(exe), str(repo.パス)], env=env)
                    return None
            search = os.pathsep.join(p for p in os.get_exec_path() if Path(p).is_absolute())
            if search and (exe := shutil.which("Code.exe", path=search)):
                env = {k: v for k, v in os.environ.items() if k not in ("ELECTRON_RUN_AS_NODE", "VSCODE_IPC_HOOK_CLI")}
                subprocess.Popen([exe, str(repo.パス)], env=env)
                return None
            raise ValueError("Visual Studio Code のインストール先を確認してください。")
        revision = d.get("revision")
        if revision:
            revision = git_operations.コミットを解決(repo, revision)
        if action == "uploadPreview":
            from . import git_upload
            if not d["source"].strip():
                raise ValueError("取り込み元を指定してください。")
            dest = repo.パス / d["destination"]
            plan = git_upload.差分を調べる(git_upload.保存先を決める(repo.パス, d["source"], dest))
            session.upload = plan
            return dict(destination=str(plan.指定.保存先), **{
                k: [str(p) for p in getattr(plan, k)]
                for k in ("追加", "更新", "削除", "作成フォルダ", "削除フォルダ")})
        if action == "upload":
            from . import git_upload
            plan, session.upload = session.upload, None
            if not plan or str(plan.指定.保存先) != d["destination"]:
                raise ValueError("取り込み内容を再確認してください。")
            git_upload.取り込む(plan.指定, 計画=plan, 削除を許可=True,
                           書込みを確認=lambda: repo.作業位置を確認(repo.状態(), state))
        elif action == "lines":
            from .git_patch import 行差分を取得
            patch = 行差分を取得(repo, state, state.未ステージ[index])
            session.patch = (index, patch)
            return list(patch.選択欄())
        elif action == "stageLines":
            from .git_patch import 行をステージ
            if not session.patch or session.patch[0] != index:
                raise ValueError("行を選び直してください。")
            行をステージ(repo, state, state.未ステージ[index], session.patch[1], d["selection"])
        elif action == "selectedCommit":
            paths = {p for group in (state.ステージ済み, state.未ステージ) for change in group for p in change.操作パス}
            chosen = {p: key == "work" for key in ("staged", "work") for i in d[key]
                      for p in session.changes[key][i].操作パス}
            repo.選択をコミット(state, d["value"].strip(), paths, chosen)
        elif action == "ignore":
            repo.無視ルールを追加(state, d["path"], d["folder"])
        elif action == "discard":
            selected = [("ステージ済み" if key == "staged" else "未ステージ", session.changes[key][i])
                        for key in ("staged", "work") for i in d[key]]
            if not selected or repo.状態(退避を含む=bool(state.退避一覧)) != state:
                raise ValueError("変更一覧を確認してください。")
            git_operations.変更を破棄(repo, state, selected, d["both"])
        elif action == "log":
            logs = git_operations.ファイル履歴(repo, d["target"], d["path"]) if d["path"] else repo.履歴(state.HEAD)
            session.commits = logs
            return logs
        elif action == "metadata":
            from .git_preview import 変更の表示名, 状態名

            fields, files = git_operations.コミット詳細を読む(repo, session.commits[index])
            fields[f"変更ファイル {len(files)} 件"] = "\n".join(
                f"{状態名.get(row.種別, row.種別)}  {変更の表示名(row)}" for row in files
            )
            return fields
        elif action == "amend":
            git_operations.直前のコミットを修正(repo, state, d["value"])
        elif action == "squash":
            git_operations.コミットをまとめる(repo, state, revision or session.commits[index].ID, d["value"])
        elif action == "reset":
            git_operations.リセット(repo, state, revision or session.commits[index].ID, d["mode"])
        elif action in ("rename", "deleteBranch"):
            git_operations.ローカルブランチを変更(repo, state, state.参照一覧[index],
                                           d["value"] if action == "rename" else None, 強制=d.get("force", False))
        elif action == "track":
            git_operations.リモートをチェックアウト(repo, state, state.参照一覧[index], d["value"])
        elif action == "remotePreview":
            session.deletion = git_operations.リモート削除先を読む(repo, state, state.参照一覧[index])
            return session.deletion.リモート + " / " + session.deletion.参照
        elif action == "remoteDelete":
            if not session.deletion:
                raise ValueError("削除対象を再確認してください。")
            git_operations.リモートブランチを削除(repo, state, state.参照一覧[index], 確認した削除先=session.deletion)
        elif action == "drop":
            repo.退避を削除(state.退避一覧[index])
        elif action == "abortMerge":
            repo.マージを中止(state)
        elif action in ("stage", "unstage"):
            if repo.状態(退避を含む=bool(state.退避一覧)) != state:
                raise ValueError("変更一覧を更新してください。")
            items = state.未ステージ if action == "stage" else state.ステージ済み
            paths = [p for i in d["selection"] for p in items[i].操作パス]
            if not paths:
                raise ValueError("ファイルを選択してください。")
            if action == "stage":
                repo.ステージ(paths)
            else:
                repo.ステージを解除(paths, state.HEAD)
        elif action == "diff":
            change = session.changes[d["group"]][index]
            from .git_preview import Office変更か, 表示用の行
            data = 変更の差分(repo, change, シートを含む=session.settings.シートを含む,
                          VBA保存差分を無視=session.settings.VBA保存差分を無視, 同一を含む=True)
            office = Office変更か(change)
            preview = replace(data, 項目=tuple(i for i in data.項目 if i.状態 != "同一")) if office else data
            session.git_preview = change, preview
            files, warning = [], data.注意
            for item in data.項目:
                visible = 表示用の行(item)
                if visible is None:
                    warning += " 行差分の表示上限を超えています。"
                files.append([str(item.パス), list(visible.行を列挙()) if visible else []])
            return dict(warning=warning, files=files, office=office, statuses=[i.状態 for i in data.項目])
        elif action == "report":
            from .paths import HTML出力名
            group = d["group"]
            if group == "selected":
                items = tuple(session.changes[k][i] for k in ("staged", "combined") for i in d.get(k, []))
                scope = Git比較範囲("コミット対象", "HEAD" if state.HEAD else "初回コミット前", "選択した変更",
                                items, 基準ID=state.HEAD, 作業状態=state)
            else:
                scope = session.scopes[group]
            change, preview = getattr(session, "git_preview", (None, None))
            if change not in scope.ファイル:
                change = preview = None
            if not scope.ファイル:
                raise ValueError("変更がありません。")
            path = _output_file(d, HTML出力名(repo.パス.name, session.settings.GitHTML名))
            try:
                Git比較をHTML保存(path, repo, scope, state.ブランチ, 選択=change,
                            モジュール=Path(d["module"]) if change and d.get("module") else None,
                            表示内容=preview, シートを含む=session.settings.シートを含む,
                            VBA保存差分を無視=session.settings.VBA保存差分を無視)
            except Exception:
                if not d.get("destination"):
                    path.unlink(missing_ok=True)
                raise
            return path
        elif action in ("commitFiles", "branchFiles", "stashFiles", "between"):
            if action == "commitFiles":
                commit = session.commits[index]
                items = repo.コミットの変更(commit)
                scope = Git比較範囲("コミット", "第1親", commit.件名, items, commit.親, commit.ID)
            elif action == "between":
                a, b, items = git_operations.コミットを比較(repo, d["base"], d["target"])
                scope = Git比較範囲("コミット間比較", a[:8], b[:8], items, a, b)
            elif action == "branchFiles":
                branch = state.参照一覧[index]
                counts = repo.ブランチを比較(state, branch)
                items = counts.変更
                scope = Git比較範囲("ブランチ比較", state.ブランチ, branch.表示名, items, state.HEAD, branch.ID)
            else:
                items = git_operations.退避の変更(repo, state.退避一覧[index])
                scope = Git比較範囲("退避", "退避時点のHEAD", state.退避一覧[index].件名, items, 対象ID=state.退避一覧[index].ID)
            session.scopes[action] = scope
            session.changes[action] = items
            session.changes["detail"] = items
            if action == "branchFiles" and d.get("summary"):
                return dict(rows=describe(items), ahead=counts.現在のみ, behind=counts.比較先のみ)
            return describe(items)
        elif action == "commit":
            repo.コミット(state, d["value"])
        elif action == "branch":
            repo.ブランチを作成(d["value"])
        elif action == "switch":
            repo.ブランチに切替(state.ブランチ一覧[index])
        elif action == "stash":
            repo.変更を退避(state, d["value"], d.get("untracked", True))
        elif action == "restore":
            repo.退避を復元(state, state.退避一覧[index], d.get("restoreIndex", True))
        elif action == "fetch":
            repo.Fetch(state.リモート一覧[index])
        elif action == "pull":
            repo.Pull(state)
        elif action == "push":
            repo.Push(state, state.リモート一覧[index])
        elif action == "tag":
            git_operations.タグを作成(repo, d["value"], revision or session.commits[index].ID, d["note"])
        elif action == "tagPush":
            git_operations.タグを送信(repo, session.tags[index], state.リモート一覧[d["remote"]])
        elif action == "rebase":
            git_operations.リベース(repo, state, state.参照一覧[index])
        elif action in ("cherry-pick", "revert"):
            git_operations.選択コミットを適用(repo, state, revision or session.commits[index].ID, action, d.get("parent"))
        elif action in ("--continue", "--abort", "--skip"):
            git_operations.進行中の操作を処理(repo, state, action)
        elif action == "resolve":
            repo.競合の版を採用(state, state.競合[index], d["other"])
        elif action == "merge":
            repo.マージ(state, state.参照一覧[index])
        else:
            raise ValueError("Git の操作を確認してください。")
    session.upload = session.patch = session.deletion = None
    lazy = d.get("lazy", False)
    session.state = state = repo.状態(退避を含む=not lazy)
    session.root = d["repo"]
    session.changes = dict(work=state.未ステージ, staged=state.ステージ済み)
    session.scopes = {
        "work": Git比較範囲("未ステージ", "インデックス", "作業ツリー", state.未ステージ, 作業状態=state),
        "staged": Git比較範囲("ステージ済み", "HEAD", "インデックス", state.ステージ済み, 作業状態=state),
    }
    session.git_preview = None, None
    rows = _git_rows(session)
    if state.競合:
        names = ("積み直し先", "適用中のコミット") if state.継続操作 == "rebase" else ("現在側", "相手側")
        session.scopes["conflict"] = Git比較範囲("競合", *names, tuple(session.changes["conflict"]), state.HEAD,
                                              state.マージ中[0] if len(state.マージ中) == 1 else "")
    session.commits = () if lazy else repo.履歴(state.HEAD)
    session.tags = git_operations.タグ一覧(repo)
    return dict(head=state.HEAD, rows=rows, upstream=state.追跡先, tracking=state.追跡リモート,
                currentRef=next((i for i, b in enumerate(state.参照一覧) if b.参照 == f"refs/heads/{state.ブランチ}"), -1),
                localRefs=[b.参照.startswith("refs/heads/") for b in state.参照一覧], merging=state.マージ中, tags=session.tags, ongoing=state.継続操作, branch=state.ブランチ, branches=state.ブランチ一覧, refs=[b.表示名 for b in state.参照一覧],
                ahead=state.送信待ち, behind=state.取得待ち, remote=state.リモート一覧, conflicts=state.競合,
                commits=None if lazy else session.commits, stash=None if lazy else state.退避一覧, work=describe(state.未ステージ), staged=describe(state.ステージ済み))


def _sql_targets(text):
    """空の移行先やタブを落とさず、画面・Excel・実行で共通の形式にする。"""
    from .sql.rows import TargetRow
    targets = []
    for line in text.splitlines():
        if line.strip():
            source, target, prefix = (line.split("\t") + ["", ""])[:3]
            targets.append(TargetRow(source.strip(), target.strip(), prefix.strip().upper() in ("1", "TRUE", "○", "Y", "YES")))
    return targets


def _output_file(d, name):
    from .comparison_export import html_path
    if d.get("destination"):
        path = Path(d["destination"])
        if not path.is_absolute() or path.suffix.lower() != Path(name).suffix.lower():
            raise ValueError("ファイルの保存先を指定してください。")
        return path
    return html_path(output(d), name)


def sql(session, d):
    from .paths import HTML出力名, 出力ファイル名, 結果フォルダ名
    from .sql import db, inspection, jobs, report, rows, runner, snapshot, swap
    action, settings = d["action"], session.settings
    slot = d.get("slot", "sql")
    if action == "labels":
        from .sql.config import SQL候補
        servers, _ = session.servers()
        return dict(kinds=snapshot.種類名, columns=snapshot.項目, rights=snapshot.権限項目,
                    servers=[dict(key=s.接続名, name=s.表示名, prod=s.production, color=s.色,
                                  address=s.server, auth=s.認証) for s in servers],
                    schemas=settings.SQLスキーマ候補 or SQL候補("SQLスキーマ候補"),
                    roles=settings.SQL権限ロール候補 if settings.SQL権限ロール候補 is not None else SQL候補("SQL権限ロール候補"))
    if action == "clear":
        session.objects.pop(slot, None)
        return None
    if action == "load":
        session.objects[slot] = report.読込(Path(d["file"]), d["compare"])
        return session.objects[slot]
    if action == "statuses":
        return [{name: snapshot.状態(item, name) for name in snapshot.ファイル一覧(item)}
                for item in session.objects[slot]]
    if action == "displayRows":
        return list(snapshot.表示行(session.objects[slot][d["index"]], d["file"]))
    if action in ("html", "save", "htmlName"):
        records = session.objects[slot]
        source = records[0]["入力"]
        compare = "比較対象" in records[0]
        if action in ("html", "htmlName"):
            name = HTML出力名(source, settings.SQL比較HTML名 if compare else settings.SQL定義HTML名)
            if action == "htmlName":
                return name
            path = _output_file(d, name)
            report.HTML出力(path, records, settings.アクセントカラー, (settings.表の差分のみ, settings.コードの差分のみ))
        else:
            name = 結果フォルダ名(source, settings.SQL比較フォルダ名 if compare else settings.SQL定義フォルダ名)
            path = output(d) / name
            number = 0
            while path.exists():
                number += 1
                path = output(d) / f"{name}_{number:03d}"
            report.全出力(path, records)
        return path
    if action == "exportLog":
        name = (datetime.now().strftime("移行ログ_%Y%m%d_%H%M%S.md") if d.get("migration")
                else 出力ファイル名(d["source"], settings.権限ログ名, ".md"))
        if d.get("nameOnly"):
            return name
        path = _output_file(d, name)
        path.write_text(d["text"].replace("\r\n", "\n"), encoding="utf-8-sig")
        return path
    if action in ("rewrite", "excelSave"):
        schema = d.get("schema", "").strip()
        env = inspection.環境.get(d.get("environment"))
        if action == "rewrite" and not d["migration"]:
            text = d["paths"]
            if schema:
                text = snapshot.一括変換(text, スキーマ=schema)
            return snapshot.一括変換(text, 環境=env) if env is not None else text
        records = _sql_targets(d["paths"])
        if not records:
            raise ValueError("対象を入力してください。")
        if action == "rewrite":
            from dataclasses import replace
            def convert(value):
                if "." in schema:
                    value = snapshot.一括変換(value, スキーマ=schema)
                name = inspection.環境名(value, d["environment"])
                if schema and "." not in schema:
                    name = replace(name, schema=schema)
                return name.three_part()
            result = []
            for r in records:
                a, b = r.src, r.dst
                if d["side"] == "target":
                    b = convert(b or a)
                else:
                    a = convert(a)
                result.append(f"{a}\t{b}\t{int(r.prefix)}")
            return "\n".join(result)
        name = 出力ファイル名(records[0].src, settings.移行Excel名, ".xlsx")
        if d.get("nameOnly"):
            return name
        path = _output_file(d, name)
        rows.write_excel(path, records)
        return path
    if action == "template":
        name = 出力ファイル名("移行ひな形", settings.移行ひな形名, ".xlsx")
        if d.get("nameOnly"):
            return name
        path = _output_file(d, name)
        rows.write_template(path)
        return path
    if action == "excel":
        return "\n".join(f"{r.src}\t{r.dst}\t{int(r.prefix)}" for r in rows.read_excel(Path(d["file"])))
    servers, limit = session.servers()
    if not 0 <= d["src"] < len(servers):
        raise ValueError("接続先を選択してください。")
    src = servers[d["src"]]
    if action in ("compare", "preview", "migrate") and not 0 <= d["dst"] < len(servers):
        raise ValueError("移行先または比較先を選択してください。")
    dst = servers[d["dst"]] if action in ("compare", "preview", "migrate") else src
    for key, server in (("sourceKey", src), ("targetKey", dst)):
        if key in d and d[key] != server.接続名:
            raise ValueError("接続先が変更されました。再選択してください。")
    targets = list(dict.fromkeys(x.strip() for x in d["paths"].splitlines() if x.strip()))
    if not targets:
        raise ValueError("対象を1行ずつ入力してください。")
    events = []
    cancel = session.cancel

    def progress(*parts):
        session.report("  ".join(map(str, parts)))

    def log(kind, message):
        events.append(f"{kind}  {message}")
        progress(kind, message)

    if action in ("snapshot", "compare"):
        other = dst if action == "compare" else None
        if other and other.server.strip().casefold() == src.server.strip().casefold() and d["left"] == d["right"]:
            raise ValueError("接続先または環境を変更してください。")
        session.objects[slot] = snapshot.収集(src, other, targets, d["left"], d["right"], cancel, progress, log)
        return session.objects[slot]
    if action == "permissions":
        result = inspection.現在の権限(src, targets, d["principal"], log, cancel, progress)
        return dict(result=result, log=events, audit=inspection.権限監査Markdown(result, events))
    raw = [[r.src, r.dst, r.prefix] for r in _sql_targets(d["paths"])]
    if action == "preview":
        import json

        def cell(v):
            if v is None:
                return "NULL"
            if isinstance(v, bytes):
                return "0x" + v.hex()
            return json.dumps(v, ensure_ascii=False) if isinstance(v, str) else str(v)

        result = jobs.preview(db.connect, src, dst, raw, limit, log, cancel, progress)
        for item in result.items:
            data = item["data"]
            if data:
                data.details = [[list(map(cell, row)) if row is not None else None for row in pair]
                                for pair in data.details]
        return result
    dry = d.get("dry", True) is not False
    server = src if action == "grant" else dst
    if not dry and d.get("confirm") != (server.server if server.production else server.表示名):
        raise ValueError("実行先の表示名またはサーバー名が一致しません。")
    if action == "grant":
        if d["verb"] not in inspection.操作一覧 or any(p not in inspection.権限一覧 for p in d["rights"]):
            raise ValueError("権限の指定を確認してください。")
        result = inspection.権限を設定(src, targets, d["principal"], d["verb"], ", ".join(inspection.権限選択(d["rights"])), dry,
                                 Path.home() / "Documents" / "DIVE" / "SQL" / "out", log, cancel, progress)
        return dict(result=result, log=events, audit=inspection.権限監査Markdown(result, events))
    if action != "migrate":
        raise ValueError("SQL の操作を確認してください。")
    mode = d.get("backupMode", "SQL Server上に出力")
    if mode not in ("SQL Server上に出力", "フォルダに出力"):
        raise ValueError("BKの出力先を確認してください。")
    ops = runner.Ops(d["extract"], d["apply"], d["swap"], swap.Mode(d["mode"]), dry,
                     backup=d.get("backup", True) is not False, backup_mode=mode)
    if ops.swap and (src.認証 != "Windows" or dst.認証 != "Windows"):
        raise ValueError("bcpによる入替には両側でWindows認証を使用してください。")
    if not (ops.extract or ops.apply or ops.swap):
        raise ValueError("移行する項目を指定してください。")
    result = jobs.start(db.connect, src, dst, raw, ops, output(d), limit, d.get("large") is True,
                        log, progress, cancel, folder_name=結果フォルダ名(src.表示名, settings.移行フォルダ名))
    return dict(result=result, log=events)
