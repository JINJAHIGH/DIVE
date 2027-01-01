import json
from datetime import datetime, timedelta

from . import preferences

PAGES = ("extract", "compare", "search", "sql", "git")


def valid_records(page, rows):
    if not isinstance(rows, list):
        return []
    valid = []
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("options"), dict):
            continue
        opts = row["options"]
        strings, flags = ["paths"], []
        if page == "extract":
            flags = ["folder", "recursive", "sheets"]
        elif page == "git":
            strings.extend(k for k in ("source", "fetched", "remote") if k in opts)
        elif page == "sql":
            strings.append("connection")
        elif page == "compare":
            strings.append("mode")
            flags = ["sheets", "ignore"]
            if "partial" in opts:
                flags.append("partial")
        else:
            strings.extend(("keyword", "kind", "output", "name"))
            flags = ["folder", "split", "log"]
            if opts.get("folder"):
                flags.append("recursive")
                exclude = opts.get("exclude")
                if not isinstance(exclude, list) or len(exclude) != 2 or not all(
                    isinstance(group, list) and all(isinstance(v, str) for v in group) for group in exclude
                ):
                    continue
        keys = ("time", "mode", "status", "count")
        if not (all(isinstance(row.get(k), str) for k in keys)
                and all(isinstance(opts.get(k), str) for k in strings)
                and all(isinstance(opts.get(k), bool) for k in flags)):
            continue
        clean = {k: opts[k] for k in strings + flags}
        if page == "git" and isinstance(opts.get("fetchTimes"), dict):
            clean["fetchTimes"] = {name: stamp for name, stamp in opts["fetchTimes"].items()
                                   if isinstance(name, str) and isinstance(stamp, str) and stamp.isdecimal()}
        if page == "search" and opts["folder"]:
            clean["exclude"] = exclude
        valid.append({**{k: row[k] for k in keys}, "options": clean})
    return valid


def history_data(settings):
    cutoff = (datetime.now() - timedelta(days=settings.履歴日数)).isoformat(timespec="seconds")
    data = {}
    for page in PAGES:
        path = preferences.設定パス.with_name(f"recent-{page}.json")
        if path.exists():
            rows = valid_records(page, json.loads(path.read_text("utf8")))
            data[page] = [row for row in rows if row["time"] >= cutoff][:settings.履歴件数]
    return data
