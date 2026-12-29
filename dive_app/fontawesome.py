"""Font Awesome Free 6.7.2 by Fonticons, Inc. (CC BY 4.0). See assets/fontawesome."""

import json
from functools import cache
from pathlib import Path


@cache
def paths():
    return json.loads((Path(__file__).parent / "assets/fontawesome/icons.json").read_bytes())


設定アイコン = {
    "code": "M6.5 6.8 1.5 12l5 5.2 M14.5 3.5l-5 17 M17.5 6.8l5 5.2-5 5.2",
    "power": "M12 3V12 M6.5 5.8a9 9 0 1 0 11 0",
    "clock": "M21.5 12a9.5 9.5 0 1 1-19 0a9.5 9.5 0 1 1 19 0 M12 6.5V12l4 2.5",
    "lock": "M7 10V7a5 5 0 0 1 10 0v3 M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2Z M12 14v3",
    "info": "M21.5 12a9.5 9.5 0 1 1-19 0a9.5 9.5 0 1 1 19 0 M12 7.5v.2 M11 11h1v6m-1.5 0h3",
}


def svg(name, color="currentColor"):
    if name in 設定アイコン:
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" '
                f'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
                f'<path d="{設定アイコン[name]}"/></svg>')
    if name == "bell":
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" '
                'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
                '<path d="M6 9a6 6 0 0 1 12 0c0 6 3 6 3 8H3c0-2 3-2 3-8M10 20a2.4 2.4 0 0 0 4 0M12 2v1"/></svg>')
    if name == "folder":
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" '
                'stroke-width="2" stroke-linejoin="round"><path d="M2 6Q2 4 4 4H9L12 7H20Q22 7 22 9V18Q22 20 '
                '20 20H4Q2 20 2 18Z"/></svg>')
    if name == "database":
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="2">'
                '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0"/></svg>')
    if name == "window-split":
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true">'
                f'<rect x="1.25" y="2.75" width="21.5" height="18.5" rx="2" fill="none" stroke="{color}" stroke-width="2"/>'
                f'<path fill="{color}" d="M2 4h20v4H2zM11 8h2v13h-2z"/></svg>')
    _, width, height, path = paths()[name]
    size = max(width, height)
    x, y = (width - size) / 2, (height - size) / 2
    paint = f'fill="{color}"'
    if name in ("filter", "gear"):
        stroke = 42 if name == "filter" else 34
        paint = f'fill="none" stroke="{color}" stroke-width="{stroke}" stroke-linejoin="round"'
        x, y, size = x - 24, y - 24, size + 48
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {size} {size}" aria-hidden="true">'
            f'<path {paint} d="{path}"/></svg>')
