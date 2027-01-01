"""起動演出と「DIVEについて」で使用するファイルアイコン。"""

# OpeningAnimation.Motion と同じ24単位の座標系。ヘビは片方を半回転して組み合わせる。
ヘビ = ("M6.5 6V4.7C6.5 2.4 8 1.4 12 1.4S17.5 2.4 17.5 4.7V8"
      "Q17.5 11.2 14.3 11.2H10Q5 11.2 5 16.2V17.5"
      "C2.4 17.5 1.4 15.4 1.4 12S2.4 7.6 5 7.6H12V6Z "
      "M10.5 4.2A1.1 1.1 0 1 0 8.3 4.2A1.1 1.1 0 1 0 10.5 4.2Z")


def Office記号(文字, 太さ=1.85):
    # 奥の書類に手前の角丸枠を重ねる。書類内の罫線は描かない。
    return ('<g stroke-width="1.85"><path d="M8 6V4Q8 2 10 2H20Q22 2 22 4V20Q22 22 20 22H10Q8 22 8 20V18"/>'
            '<rect x="2" y="6" width="12" height="12" rx="2"/>'
            f'<path stroke-width="{太さ}" d="{文字}"/></g>')


記号 = {
    "file": ('<path d="M6 2H14L20 8V20Q20 22 18 22H6Q4 22 4 20V4Q4 2 6 2Z M14 2V8H20"/>'
             '<path stroke-width="1.85" d="M8 13H16 M8 17H11.5"/>'),
    "git": ('<path d="M6 7.75V16.25 M6 16C6 10 18 15 18 7.75"/>'
            '<circle cx="6" cy="5" r="2.8"/><circle cx="18" cy="5" r="2.8"/><circle cx="6" cy="19" r="2.8"/>'),
    "sql": ('<ellipse cx="12" cy="5.5" rx="8.5" ry="3"/>'
            '<path d="M3.5 5.5V18.5A8.5 3 0 0 0 20.5 18.5V5.5 M3.5 12A8.5 3 0 0 0 20.5 12"/>'),
    "excel": Office記号("M5.65 9L10.35 15M5.65 15L10.35 9"),
    "word": Office記号("M4.8 9L6.35 15L8 10.8L9.65 15L11.2 9", 1.4),
    "access": Office記号("M5.2 15L8 9L10.8 15M6.1 13.25H9.9", 1.65),
    "code": '<path stroke-width="2.25" d="M6 6.8L.8 12L6 17.2 M14.6 3.5L9.4 20.5 M18 6.8L23.2 12L18 17.2"/>',
    "search": ('<circle stroke-width="2.5" cx="9.85" cy="9.85" r="7.05"/>'
               '<path stroke-width="3.25" d="M15.2 15.2L21 21"/>'),
    "exe": ('<rect x="2" y="3" width="20" height="18" rx="2.5"/><path d="M2 7.8H22"/>'
            '<path stroke-width="1.35" d="M8 11.4H5V17.5H8 M5 14.45H7.5 M10.45 11.4L13.55 17.5 '
            'M10.45 17.5L13.55 11.4 M19 11.4H16V17.5H19 M16 14.45H18.5"/>'),
    "compare": '<path d="M2.5 8H21.5 M17 3.5L21.5 8L17 12.5 M21.5 16H2.5 M7 11.5L2.5 16L7 20.5"/>',
    "python": (f'<g fill="currentColor" stroke="none" fill-rule="evenodd"><path d="{ヘビ}"/>'
               f'<path transform="rotate(180 12 12)" d="{ヘビ}"/></g>'),
}
