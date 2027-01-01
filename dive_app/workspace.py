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
        session.repo = Gitリポジトリ(d["repo"])
        session.root = d["repo"]
    elif getattr(session, "root", None) != d["repo"]:
        raise ValueError("変更一覧を更新してください。")
    repo = session.repo

    def describe(items):
        return [[i.種別, 変更の表示名(i)] for i in items]

    if action not in ("refresh", "clone"):
        state = session.state
        index = d.get("index", 0)
        if action in ("stage", "unstage"):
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
            repo.変更を退避(state, d["value"], True)
        elif action == "restore":
            repo.退避を復元(state, state.退避一覧[index], True)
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
            git_operations.選択コミットを適用(repo, state, session.commits[index].ID, action)
        elif action in ("--continue", "--abort", "--skip"):
            git_operations.進行中の操作を処理(repo, state, action)
        elif action == "resolve":
            repo.競合の版を採用(state, state.競合[index], d["other"])
        elif action == "merge":
            repo.マージ(state, state.参照一覧[index])
        else:
            raise ValueError("Git の操作を確認してください。")
    session.state = state = repo.状態()
    session.changes = dict(work=state.未ステージ, staged=state.ステージ済み)
    session.scopes = {
        "work": Git比較範囲("未ステージ", "インデックス", "作業ツリー", state.未ステージ, 作業状態=state),
        "staged": Git比較範囲("ステージ済み", "HEAD", "インデックス", state.ステージ済み, 作業状態=state),
    }
    session.commits = repo.履歴(state.HEAD)
    session.tags = git_operations.タグ一覧(repo)
    return dict(tags=session.tags, ongoing=state.継続操作, branch=state.ブランチ, branches=state.ブランチ一覧, refs=[b.表示名 for b in state.参照一覧],
                ahead=state.送信待ち, behind=state.取得待ち, remote=state.リモート一覧, conflicts=state.競合,
                commits=session.commits, stash=state.退避一覧, work=describe(state.未ステージ), staged=describe(state.ステージ済み))


def sql(session, d):
    from .sql import db, inspection, jobs, report, rows, runner, snapshot, swap
    action = d["action"]
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    slot = d.get("slot", "sql")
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
        return inspection.現在の権限(src, targets, d["principal"], log, cancel, progress)
    dry = d.get("dry", True) is not False
    if not dry and d.get("confirm") != (src if action == "grant" else dst).表示名:
        raise ValueError("実行先の表示名が一致しません。")
    if action == "grant":
        if d["verb"] not in inspection.操作一覧 or any(p not in inspection.権限一覧 for p in d["rights"]):
            raise ValueError("権限の指定を確認してください。")
        result = inspection.権限を設定(src, targets, d["principal"], d["verb"], ", ".join(inspection.権限選択(d["rights"])), dry,
                                 output(d), log, cancel, progress)
        return dict(result=result, log=events)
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
