"""Git / SQL 画面からドメイン処理への変換。画面に接続資格情報を渡さない。"""
from datetime import datetime
from pathlib import Path

from .backend import lines, output


def git(session, d):
    from . import git_operations
    from .git_preview import 変更の差分, 変更の表示名
    from .git_report import Git比較をHTML保存, Git比較範囲
    from .git_repository import Gitリポジトリ

    action = d["action"]
    if not d["repo"].strip():
        raise ValueError("リポジトリのフォルダを指定してください。")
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
        if action == "code":
            import os
            import subprocess
            for key, tail in (("LOCALAPPDATA", "Programs/Microsoft VS Code/Code.exe"),
                              ("ProgramFiles", "Microsoft VS Code/Code.exe"),
                              ("ProgramFiles(x86)", "Microsoft VS Code/Code.exe")):
                if os.getenv(key) and (exe := Path(os.environ[key])/tail).is_file():
                    env = os.environ.copy()
                    env.pop("ELECTRON_RUN_AS_NODE", None)
                    env.pop("VSCODE_IPC_HOOK_CLI", None)
                    subprocess.Popen([str(exe), str(repo.パス)], env=env)
                    return None
            raise ValueError("Visual Studio Code のインストール先を確認してください。")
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
            if not selected or repo.状態() != state:
                raise ValueError("変更一覧を確認してください。")
            git_operations.変更を破棄(repo, state, selected, d["both"])
        elif action == "log":
            logs = git_operations.ファイル履歴(repo, d["target"], d["path"]) if d["path"] else repo.履歴(state.HEAD)
            session.commits = logs
            return logs
        elif action == "metadata":
            return git_operations.コミット詳細を読む(repo, session.commits[index])[0]
        elif action == "amend":
            git_operations.直前のコミットを修正(repo, state, d["value"])
        elif action == "squash":
            git_operations.コミットをまとめる(repo, state, session.commits[index].ID, d["value"])
        elif action == "reset":
            git_operations.リセット(repo, state, session.commits[index].ID, d["mode"])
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
            if repo.状態() != state:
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
            data = 変更の差分(repo, change, 同一を含む=True)
            return dict(warning=data.注意, files=[[str(i.パス), list(i.行を列挙())] for i in data.項目])
        elif action == "report":
            from .comparison_export import html_path
            from .paths import HTML出力名
            group = d["group"]
            scope = session.scopes[group]
            if not scope.ファイル:
                raise ValueError("変更がありません。")
            path = html_path(output(d), HTML出力名(repo.パス.name, session.settings.GitHTML名))
            try:
                Git比較をHTML保存(path, repo, scope, state.ブランチ, シートを含む=session.settings.シートを含む,
                            VBA保存差分を無視=session.settings.VBA保存差分を無視)
            except Exception:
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
                items = repo.ブランチを比較(state, branch).変更
                scope = Git比較範囲("ブランチ比較", state.ブランチ, branch.表示名, items, state.HEAD, branch.ID)
            else:
                items = git_operations.退避の変更(repo, state.退避一覧[index])
                scope = Git比較範囲("退避", "退避時点のHEAD", state.退避一覧[index].件名, items, 対象ID=state.退避一覧[index].ID)
            session.scopes[action] = scope
            session.changes[action] = items
            session.changes["detail"] = items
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
            git_operations.タグを作成(repo, d["value"], session.commits[index].ID, d["note"])
        elif action == "tagPush":
            git_operations.タグを送信(repo, session.tags[index], state.リモート一覧[d["remote"]])
        elif action == "rebase":
            git_operations.リベース(repo, state, state.参照一覧[index])
        elif action in ("cherry-pick", "revert"):
            git_operations.選択コミットを適用(repo, state, session.commits[index].ID, action, d.get("parent"))
        elif action in ("--continue", "--abort", "--skip"):
            git_operations.進行中の操作を処理(repo, state, action)
        elif action == "resolve":
            repo.競合の版を採用(state, state.競合[index], d["other"])
        elif action == "merge":
            repo.マージ(state, state.参照一覧[index])
        else:
            raise ValueError("Git の操作を確認してください。")
    session.upload = session.patch = session.deletion = None
    session.state = state = repo.状態()
    session.root = d["repo"]
    session.changes = dict(work=state.未ステージ, staged=state.ステージ済み)
    session.scopes = {
        "work": Git比較範囲("未ステージ", "インデックス", "作業ツリー", state.未ステージ, 作業状態=state),
        "staged": Git比較範囲("ステージ済み", "HEAD", "インデックス", state.ステージ済み, 作業状態=state),
    }
    session.commits = repo.履歴(state.HEAD)
    session.tags = git_operations.タグ一覧(repo)
    return dict(merging=state.マージ中, tags=session.tags, ongoing=state.継続操作, branch=state.ブランチ, branches=state.ブランチ一覧, refs=[b.表示名 for b in state.参照一覧],
                ahead=state.送信待ち, behind=state.取得待ち, remote=state.リモート一覧, conflicts=state.競合,
                commits=session.commits, stash=state.退避一覧, work=describe(state.未ステージ), staged=describe(state.ステージ済み))


def sql(session, d):
    from .sql import db, inspection, jobs, report, rows, runner, snapshot, swap
    action = d["action"]
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    slot = d.get("slot", "sql")
    if action == "clear":
        session.objects.pop(slot, None)
        return None
    if action == "load":
        session.objects[slot] = report.読込(Path(d["file"]), d["compare"])
        return session.objects[slot]
    if action in ("html", "save"):
        path = output(d) / ("SQL_" + stamp)
        if action == "html":
            path = path.with_suffix(".html")
            report.HTML出力(path, session.objects[slot], session.settings.アクセントカラー)
        else:
            report.全出力(path, session.objects[slot])
        return path
    if action in ("rewrite", "excelSave"):
        from dataclasses import replace

        records = []
        for line in lines(d["paths"]):
            source, target, prefix = (line.split("\t") + ["", ""])[:3]
            if action == "rewrite":
                def convert(value):
                    name = inspection.環境名(value, d["environment"])
                    return replace(name, schema=d["schema"] or name.schema).three_part()
                if d["side"] == "target":
                    target = convert(target or source)
                else:
                    source = convert(source)
            records.append(rows.TargetRow(source, target, prefix.upper() in ("1", "TRUE", "○", "Y", "YES")))
        if not records:
            raise ValueError("対象を入力してください。")
        if action == "rewrite":
            return "\n".join("\t".join([r.src, r.dst, "1" if r.prefix else "0"]) if d["migration"] else r.src
                             for r in records)
        path = output(d) / ("移行対象_" + stamp + ".xlsx")
        rows.write_excel(path, records)
        return path
    if action == "template":
        path = output(d) / ("移行ひな形_" + stamp + ".xlsx")
        rows.write_template(path)
        return path
    if action == "excel":
        return "\n".join(f"{r.src}\t{r.dst}\t{int(r.prefix)}" for r in rows.read_excel(Path(d["file"])))
    servers, limit = session.servers()
    src = servers[d["src"]]
    dst = servers[d["dst"]]
    targets = lines(d["paths"])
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
        if other == src and d["left"] == d["right"]:
            raise ValueError("接続先または環境を変更してください。")
        session.objects[slot] = snapshot.収集(src, other, targets, d["left"], d["right"], cancel, progress, log)
        return session.objects[slot]
    if action == "permissions":
        result = inspection.現在の権限(src, targets, d["principal"], log, cancel, progress)
        return dict(result=result, log=events, audit=inspection.権限監査Markdown(result, events))
    dry = d.get("dry", True) is not False
    if not dry and d.get("confirm") != (src if action == "grant" else dst).表示名:
        raise ValueError("実行先の表示名が一致しません。")
    if action == "grant":
        if d["verb"] not in inspection.操作一覧 or any(p not in inspection.権限一覧 for p in d["rights"]):
            raise ValueError("権限の指定を確認してください。")
        result = inspection.権限を設定(src, targets, d["principal"], d["verb"], ", ".join(inspection.権限選択(d["rights"])), dry,
                                 output(d), log, cancel, progress)
        return dict(result=result, log=events, audit=inspection.権限監査Markdown(result, events))
    raw = []
    for row in targets:
        source, target, prefix = (row.split("\t") + ["", ""])[:3]
        raw.append([source, target, prefix in ("1", "true", "○")])
    if action == "preview":
        return jobs.preview(db.connect, src, dst, raw, limit, log, cancel, progress)
    if action != "migrate":
        raise ValueError("SQL の操作を確認してください。")
    ops = runner.Ops(d["extract"], d["apply"], d["swap"], swap.Mode(d["mode"]), dry, backup=True)
    if not (ops.extract or ops.apply or ops.swap):
        raise ValueError("移行する項目を指定してください。")
    result = jobs.start(db.connect, src, dst, raw, ops, output(d), limit, d.get("large") is True,
                        log, progress, cancel)
    return dict(result=result, log=events)
