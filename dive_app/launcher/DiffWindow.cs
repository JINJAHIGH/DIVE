using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

// 表示行だけを生成し、同期先の更新時も検索条件を保持する。
internal sealed class DiffWindow : Form
{
    IList rows, pairs;
    IDictionary highlights, lightColors, darkColors;
    IList spans;
    int firstVisible = -1;
    readonly List<int> rightIndices = new List<int>();
    bool Aligned { get { return parallel.Checked && pairs != null; } }
    readonly Panel map = new Panel { Dock = DockStyle.Right, Width = 30 };
    bool dark, replacing;
    readonly bool status, notes;
    internal event Action<string, int> Changed;
    readonly List<int> indices = new List<int>();
    readonly TextList grid = new TextList {
        Dock = DockStyle.Fill, View = View.Details, VirtualMode = true,
        FullRowSelect = true, HideSelection = false, HeaderStyle = ColumnHeaderStyle.Nonclickable
    };
    readonly TextBox search = new TextBox { Width = 200 };
    readonly CheckBox changes = new CheckBox { Text = "差分のみ", AutoSize = true };
    readonly CheckBox parallel = new CheckBox { Text = "左右に並べる", AutoSize = true };

    internal DiffWindow(Dictionary<string,object> data, Icon icon)
    {
        Text = data["title"] + "  |  DIVE";
        string kind = data.ContainsKey("kind") ? Convert.ToString(data["kind"]) : "";
        status = kind == "status";
        notes = kind == "notes";
        parallel.Visible = changes.Visible = !status && !notes;
        Icon = icon;
        Size = new Size(980, 640);
        MinimumSize = new Size(540, 320);
        ApplyTheme((bool)data["dark"]);
        changes.Checked = (bool)data["changes"];
        SetRows(data);
        grid.Font = new Font("Consolas", 10);
        foreach (string name in status ? new[] { "ファイル", "状態", "理由" } : new[] { "旧", "新", "内容", "変更後" })
            grid.Columns.Add(name, 60);
        if (status)
        {
            grid.Columns[0].Width = 400;
            grid.Columns[1].Width = 120;
            grid.Columns[2].Width = 840;
        }
        grid.ShowItemToolTips = true;
        if (!status && !notes)
        {
            grid.OwnerDraw = true;
            grid.DrawColumnHeader += (s,e) => e.DrawDefault = true;
            grid.DrawSubItem += DrawChanges;
        }
        grid.RetrieveVirtualItem += (s,e) => {
            var r = (IList)rows[indices[e.ItemIndex]];
            if (status)
            {
                e.Item = new ListViewItem(new[] { Convert.ToString(r[0]), Convert.ToString(r[1]), Convert.ToString(r[2]) });
                e.Item.ToolTipText = String.Join(Environment.NewLine, e.Item.Text, Convert.ToString(r[2]));
                return;
            }
            if (Aligned)
            {
                var values = PairValues(e.ItemIndex);
                e.Item = new ListViewItem(values);
                e.Item.UseItemStyleForSubItems = false;
                if (values[2] != values[3])
                {
                    e.Item.SubItems[2].BackColor = dark ? Color.FromArgb(98,45,52) : Color.MistyRose;
                    e.Item.SubItems[3].BackColor = dark ? Color.FromArgb(23,73,53) : Color.Honeydew;
                }
                return;
            }
            var text = Convert.ToString(r[3]);
            e.Item = new ListViewItem(new[] { Convert.ToString(r[1]), Convert.ToString(r[2]),
                parallel.Checked && Equals(r[0],"追加") ? "" : text, r.Count>4 ? Convert.ToString(r[4]) : Equals(r[0],"削除") ? "" : text });
            if (Equals(r[0],"追加")) e.Item.BackColor = dark ? Color.FromArgb(23,73,53) : Color.Honeydew;
            if (Equals(r[0],"削除")) e.Item.BackColor = dark ? Color.FromArgb(98,45,52) : Color.MistyRose;
        };
        grid.KeyDown += (s,e) => {
            if (!status && !notes && e.KeyData == (Keys.Control | Keys.Space))
            {
                e.SuppressKeyPress=true;
                RequestComment(cursor);
                return;
            }
            if (e.KeyCode != Keys.C || !e.Control)
            {
                if (e.KeyCode == Keys.Escape || e.KeyData == (Keys.Control | Keys.A) || (e.KeyCode >= Keys.PageUp && e.KeyCode <= Keys.Down))
                {
                    anchor = cursor = null;
                    grid.Invalidate();
                }
                return;
            }
            var lines = new List<string>();
            var html = new System.Text.StringBuilder("<table>");
            if (HasRange)
            {
                for (int i=Start.Row; i<=End.Row; i++)
                {
                    string text = grid.Items[i].SubItems[Start.Column].Text;
                    int a,b;
                    string part = SelectedText(i,Start.Column,text,out a,out b) ? text.Substring(a,b-a) : "";
                    lines.Add(part);
                    html.Append("<tr><td style=\"white-space:pre\">").Append(System.Net.WebUtility.HtmlEncode(part)).Append("</td></tr>");
                }
            }
            else foreach (int i in grid.SelectedIndices)
            {
                if (Aligned)
                {
                    var fields = PairValues(i);
                    lines.Add(fields[2]+"\t"+fields[3]);
                    html.Append("<tr>");
                    foreach (string value in fields)
                        html.Append("<td style=\"white-space:pre\">").Append(System.Net.WebUtility.HtmlEncode(value)).Append("</td>");
                    html.Append("</tr>");
                    continue;
                }
                var row = (IList)rows[indices[i]];
                html.Append("<tr>");
                var color = Equals(row[0],"追加") ? "#daf6e6" : Equals(row[0],"削除") ? "#fce7eb" : "#ffffff";
                for (int col = status ? 0 : 1; col <= (status ? 2 : 3); col++)
                    html.Append("<td style=\"white-space:pre;color:#202124;background-color:").Append(color)
                        .Append("\">").Append(System.Net.WebUtility.HtmlEncode(Convert.ToString(row[col]))).Append("</td>");
                html.Append("</tr>");
                lines.Add(status ? String.Join("\t", row[0], row[1], row[2]) : Convert.ToString(row[3]));
            }
            if (lines.Count == 0) return;
            e.SuppressKeyPress = true;
            try {
                HostWindow.CopyText(new Dictionary<string,object> {
                    {"text", String.Join(Environment.NewLine, lines)}, {"html", html.Append("</table>").ToString()}
                });
            }
            catch (Exception ex) { MessageBox.Show(this, ex.Message, Text); }
        };
        var bar = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(6) };
        var close = new Button { Text = "本体に戻る", AutoSize = true, ForeColor = Color.Black, BackColor = Color.White };
        close.Click += delegate { Close(); };
        bar.Controls.AddRange(new Control[] { new Label { Text = "検索", AutoSize = true }, search, changes, parallel, close });
        Controls.Add(grid);
        if (!status && !notes)
        {
            map.Paint += DrawMap;
            map.MouseDown += Seek;
            map.MouseMove += Seek;
            grid.Resize += delegate { map.Invalidate(); };
            grid.DrawItem += (s,e) => {
                if (grid.TopItem == null || firstVisible == grid.TopItem.Index) return;
                firstVisible = grid.TopItem.Index;
                map.Invalidate();
            };
            Controls.Add(map);
        }
        Controls.Add(bar);
        search.TextChanged += Filter;
        parallel.CheckedChanged += Filter;
        changes.CheckedChanged += delegate {
            Filter(null, null);
            if (!replacing && Changed != null) Changed("changes", changes.Checked ? 1 : 0);
        };
        if (!status && data.ContainsKey("kind"))
        {
            grid.ItemActivate += delegate { Selected("jump"); };
            var edit = new Button { Text = notes ? "コメントを編集" : "行にコメント", AutoSize = true,
                ForeColor = Color.Black, BackColor = Color.White };
            edit.Click += delegate { if (notes) Selected("comment"); else RequestComment(cursor); };
            if (!notes)
            {
                grid.StartSelection = BeginSelection;
                grid.ExtendSelection = ContinueSelection;
            }
            grid.MouseClick += (sender,e) => {
                if (e.Button != MouseButtons.Right || grid.HitTest(e.Location).Item == null) return;
                if (notes) Selected("comment");
                else
                {
                    var pos = Locate(e.Location);
                    if (HasRange && (pos == null || pos.Side != Start.Side || pos.Before(Start) || End.Before(pos)))
                    {
                        anchor = cursor = null;
                        grid.Invalidate();
                    }
                    RequestComment(pos);
                }
            };
            bar.Controls.Add(edit);
        }
        Filter(null, null);
    }

    // 行番号列は標準の行選択。本文では Python と同じく Unicode 文字数で位置を渡す。
    sealed class TextList : ListView
    {
        internal Func<Point, bool> StartSelection;
        internal Action<Point> ExtendSelection;
        bool selecting;

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == 0x201 && StartSelection != null &&
                StartSelection(new Point(unchecked((int)m.LParam.ToInt64()))))
            {
                Focus();
                Capture = selecting = true;
                return;
            }
            if (selecting && (m.Msg == 0x200 || m.Msg == 0x202))
            {
                ExtendSelection(new Point(unchecked((int)m.LParam.ToInt64())));
                if (m.Msg == 0x202) Capture = selecting = false;
                return;
            }
            if (m.Msg == 0x215) selecting = false;
            base.WndProc(ref m);
        }
    }

    sealed class Position
    {
        internal int Row, Line, Column, Offset;
        internal string Side;
        internal bool Before(Position other)
        {
            return Line < other.Line || (Line == other.Line && Offset < other.Offset);
        }
    }

    Position anchor, cursor;
    Position Start { get { return anchor.Before(cursor) ? anchor : cursor; } }
    Position End { get { return anchor.Before(cursor) ? cursor : anchor; } }
    bool HasRange { get { return anchor != null && (anchor.Line != cursor.Line || anchor.Offset != cursor.Offset); } }
    internal event Action<object> CommentAt;

    Position Locate(Point point)
    {
        var hit = grid.HitTest(point);
        if (hit.Item == null || hit.SubItem == null) return null;
        int i = hit.Item.Index, col = hit.Item.SubItems.IndexOf(hit.SubItem);
        if (col < 2) return null;
        bool right = col == 3;
        int line = indices[i] + 1;
        if (Aligned && !Int32.TryParse(hit.Item.SubItems[right ? 1 : 0].Text, out line)) return null;
        string text = hit.SubItem.Text;
        int x = point.X - hit.SubItem.Bounds.Left - 4, count = 0;
        using (var g = grid.CreateGraphics())
        {
            int low = 0, high = text.Length;
            while (low < high)
            {
                int mid = low + (high-low+1)/2;
                int width = TextRenderer.MeasureText(g,text.Substring(0,mid),grid.Font,Size.Empty,
                    TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine).Width;
                if (width <= x) low = mid;
                else high = mid-1;
            }
            for (int n=0; n<low; n+=Char.IsSurrogatePair(text,n)?2:1) count++;
        }
        return new Position { Row=i, Line=line, Column=col, Offset=count, Side=Aligned ? (right ? "new" : "old") : "diff" };
    }

    bool BeginSelection(Point point)
    {
        anchor = cursor = null;
        grid.Invalidate();
        if (ModifierKeys != Keys.None) return false;
        var pos = Locate(point);
        if (pos == null) return false;
        grid.SelectedIndices.Clear();
        grid.Items[pos.Row].Selected = true;
        grid.Items[pos.Row].Focused = true;
        anchor = cursor = pos;
        return true;
    }

    void ContinueSelection(Point point)
    {
        if (anchor == null) return;
        var pos = Locate(point);
        if (pos == null || pos.Side != anchor.Side) return;
        // 非表示の行を意図せずコメント範囲に含めない。
        if (Math.Abs(pos.Line-anchor.Line) != Math.Abs(pos.Row-anchor.Row)) return;
        if (pos.Line == cursor.Line && pos.Offset == cursor.Offset) return;
        cursor = pos;
        grid.Invalidate();
    }

    void RequestComment(Position pos)
    {
        if (CommentAt == null) return;
        if (HasRange)
        {
            CommentAt(new { side=Start.Side, line=Start.Line, start_column=Start.Offset, end_line=End.Line, end_column=End.Offset });
        }
        else if (pos != null) CommentAt(new { side=pos.Side, line=pos.Line, column=pos.Offset });
        else Selected("comment");
    }

    bool SelectedText(int i, int column, string text, out int a, out int b)
    {
        a = b = 0;
        if (!HasRange || i < Start.Row || i > End.Row || column != Start.Column) return false;
        a = i == Start.Row ? Offset(text,Start.Offset) : 0;
        b = i == End.Row ? Offset(text,End.Offset) : text.Length;
        return b > a;
    }

    internal int ChooseComment(IList labels)
    {
        using (var dialog = new Form { Text="コメントを選択", Icon=Icon, StartPosition=FormStartPosition.CenterParent,
            Size=new Size(460,260), ShowInTaskbar=false, BackColor=BackColor, ForeColor=ForeColor })
        {
            var list = new FlowLayoutPanel { Dock=DockStyle.Fill, AutoScroll=true, FlowDirection=FlowDirection.TopDown, WrapContents=false };
            int result = -1;
            foreach (string label in labels)
            {
                int index = list.Controls.Count;
                var button = new Button { Text=label, AutoSize=true, MaximumSize=new Size(405,0), UseMnemonic=false };
                button.Click += delegate { result=index; dialog.Close(); };
                list.Controls.Add(button);
            }
            dialog.Controls.Add(list);
            dialog.KeyPreview=true;
            dialog.KeyDown += (s,e) => { if (e.KeyCode==Keys.Escape) dialog.Close(); };
            dialog.ShowDialog(this);
            return result;
        }
    }

    internal string EditComment(string title, string value)
    {
        using (var dialog = new Form { Text = title, Icon = Icon, StartPosition = FormStartPosition.CenterParent,
            ClientSize = new Size(470,210), MinimumSize = new Size(410,190), Padding = new Padding(12),
            ForeColor = ForeColor, BackColor = BackColor, ShowInTaskbar = false })
        {
            var field = new TextBox { Multiline = true, AcceptsReturn = true, Dock = DockStyle.Fill,
                ScrollBars = ScrollBars.Vertical, ForeColor = ForeColor, BackColor = BackColor, Text = value };
            var buttons = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true, FlowDirection = FlowDirection.RightToLeft };
            var save = new Button { Text = value.Length == 0 ? "追加" : "変更", Enabled = value.Length > 0, DialogResult = DialogResult.OK };
            var cancel = new Button { Text = "閉じる", DialogResult = DialogResult.Cancel };
            var remove = new Button { Text = "削除", Visible = value.Length > 0 };
            remove.Click += delegate {
                if (MessageBox.Show(dialog, "このコメントを削除しますか？", "削除", MessageBoxButtons.YesNo,
                    MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes) dialog.DialogResult = DialogResult.Yes;
            };
            field.TextChanged += delegate { save.Enabled = !String.IsNullOrWhiteSpace(field.Text); };
            field.KeyDown += (s,e) => {
                if (e.KeyData == (Keys.Control | Keys.Enter)) { e.SuppressKeyPress = true; save.PerformClick(); }
            };
            dialog.CancelButton = cancel;
            buttons.Controls.AddRange(new Control[] { save, cancel, remove, new Label { AutoSize = true, Text = "Ctrl + Enter で送信" } });
            dialog.Controls.Add(field);
            dialog.Controls.Add(buttons);
            var choice = dialog.ShowDialog(this);
            return choice == DialogResult.OK ? field.Text : choice == DialogResult.Yes ? "" : null;
        }
    }

    void SetRows(Dictionary<string,object> data)
    {
        rows = (IList)data["rows"];
        spans = data.ContainsKey("spans") ? data["spans"] as IList : null;
        lightColors = data.ContainsKey("light") ? data["light"] as IDictionary : null;
        darkColors = data.ContainsKey("darkColors") ? data["darkColors"] as IDictionary : null;
        highlights = data.ContainsKey("highlights") ? data["highlights"] as IDictionary : null;
        pairs = data.ContainsKey("pairs") ? (IList)data["pairs"] : null;
    }

    static int Offset(string text, int count)
    {
        int i = 0;
        while (i < text.Length && count-- > 0)
            i += Char.IsSurrogatePair(text, i) ? 2 : 1;
        return i;
    }

    void DrawChanges(object sender, DrawListViewSubItemEventArgs e)
    {
        e.DrawDefault = true;
        if (e.ColumnIndex < 2 || (e.Item.Selected && !HasRange) || e.ItemIndex < 0 || e.ItemIndex >= indices.Count) return;
        int index = indices[e.ItemIndex];
        if (e.ColumnIndex == 3)
        {
            if (!Aligned) return;
            index = rightIndices[e.ItemIndex];
        }
        if (index < 0) return;
        var ranges = highlights == null ? null : highlights[index.ToString()] as IList;
        string text = e.SubItem.Text;
        var tokens = spans != null && index < spans.Count ? spans[index] as IList : null;
        int a,b;
        bool selected = SelectedText(e.ItemIndex, e.ColumnIndex, text, out a, out b);
        if (text.Length == 0 || (!selected && (ranges == null || ranges.Count == 0) && (tokens == null || tokens.Count == 0))) return;
        e.DrawDefault = false;
        var flags = TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix | TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
        var rect = e.Bounds;
        using (var bg = new SolidBrush(e.SubItem.BackColor)) e.Graphics.FillRectangle(bg,rect);
        rect.X += 4;
        Color mark = Equals(((IList)rows[index])[0],"削除") ? Color.FromArgb(250,133,149) : Color.FromArgb(66,206,148);
        if (ranges != null) using (var brush = new SolidBrush(mark))
        {
            foreach (IList range in ranges)
            {
                int start = Offset(text,Convert.ToInt32(range[0])), end = Offset(text,Convert.ToInt32(range[1]));
                if (end <= start) continue;
                int x = rect.X + TextRenderer.MeasureText(e.Graphics,text.Substring(0,start),grid.Font,Size.Empty,flags).Width;
                int width = TextRenderer.MeasureText(e.Graphics,text.Substring(start,end-start),grid.Font,Size.Empty,flags).Width;
                if (x < e.Bounds.Right) e.Graphics.FillRectangle(brush, x, rect.Y, Math.Min(width,e.Bounds.Right-x), rect.Height);
            }
        }
        if (selected)
        {
            int x = rect.X + TextRenderer.MeasureText(e.Graphics,text.Substring(0,a),grid.Font,Size.Empty,flags).Width;
            int width = TextRenderer.MeasureText(e.Graphics,text.Substring(a,b-a),grid.Font,Size.Empty,flags).Width;
            if (x < e.Bounds.Right) using (var fill = new SolidBrush(Color.FromArgb(110,SystemColors.Highlight)))
                e.Graphics.FillRectangle(fill,x,rect.Y,Math.Min(width,e.Bounds.Right-x),rect.Height);
        }
        var palette = dark ? darkColors : lightColors;
        int cursor = 0, limit = e.Bounds.Right;
        if (tokens != null && palette != null) foreach (IList token in tokens)
        {
            if (rect.X >= limit) break;
            int start = Offset(text, Convert.ToInt32(token[0])), end = Offset(text, Convert.ToInt32(token[1]));
            if (start < cursor || end <= start) continue;
            var color = palette[token[2]] as string;
            DrawSegment(e.Graphics, ref rect, text.Substring(cursor,start-cursor), grid.ForeColor, flags);
            DrawSegment(e.Graphics, ref rect, text.Substring(start,end-start), color == null ? grid.ForeColor : ColorTranslator.FromHtml(color), flags);
            cursor = end;
        }
        if (rect.X < limit) TextRenderer.DrawText(e.Graphics,text.Substring(cursor),grid.Font,rect,grid.ForeColor,flags);
    }

    void DrawSegment(Graphics g, ref Rectangle rect, string value, Color color, TextFormatFlags flags)
    {
        if (value.Length == 0 || rect.Width <= 0) return;
        TextRenderer.DrawText(g,value,grid.Font,rect,color,flags);
        int width = TextRenderer.MeasureText(g,value,grid.Font,Size.Empty,flags).Width;
        rect.X += width;
        rect.Width -= width;
    }

    string[] PairValues(int index)
    {
        var left = (IList)rows[indices[index]];
        var right = rightIndices[index] < 0 ? null : (IList)rows[rightIndices[index]];
        bool missing = Equals(left[0], "追加");
        return new[] { missing ? "" : Convert.ToString(left[1]), right == null ? "" : Convert.ToString(right[2]),
            missing ? "" : Convert.ToString(left[3]), right == null ? "" : Convert.ToString(right[3]) };
    }

    void DrawMap(object sender, PaintEventArgs e)
    {
        if (indices.Count == 0) return;
        float step = (float)map.Height / indices.Count;
        for (int i = 0; i < indices.Count; i++)
        {
            var row = (IList)rows[indices[i]];
            var color = Equals(row[0],"削除") ? Brushes.IndianRed : Equals(row[0],"追加") ? Brushes.MediumSeaGreen : Brushes.Gray;
            e.Graphics.FillRectangle(color, 2, i*step, Math.Min(map.Width-4, 2+Convert.ToString(row[3]).Length/3), Math.Max(1,step));
        }
        var first = grid.TopItem;
        if (first == null) return;
        int visible = Math.Max(1,(grid.ClientSize.Height-first.Bounds.Top)/Math.Max(1,first.Bounds.Height));
        float y = Math.Min(map.Height-2, first.Index*step);
        using (var pen = new Pen(grid.ForeColor))
            e.Graphics.DrawRectangle(pen,0,y,map.Width-1,Math.Max(1,Math.Min(map.Height-y-1,visible*step)));
    }

    void Seek(object sender, MouseEventArgs e)
    {
        if (e.Button != MouseButtons.Left || indices.Count == 0) return;
        int i = (int)((long)e.Y*indices.Count/Math.Max(1,map.Height));
        grid.EnsureVisible(Math.Min(indices.Count-1, Math.Max(0,i)));
    }

    void Selected(string action)
    {
        if (Changed != null && grid.SelectedIndices.Count > 0)
            Changed(action, indices[grid.SelectedIndices[0]]);
    }

    internal void ApplyTheme(bool isDark)
    {
        dark = isDark;
        grid.BackColor = BackColor = dark ? Color.FromArgb(48,49,54) : Color.White;
        grid.ForeColor = ForeColor = dark ? Color.WhiteSmoke : Color.FromArgb(32,33,40);
        search.BackColor = BackColor;
        search.ForeColor = ForeColor;
        grid.Invalidate();
    }

    internal void ReplaceRows(Dictionary<string,object> data)
    {
        grid.VirtualListSize = 0;
        SetRows(data);
        if (data.ContainsKey("title")) Text = data["title"] + "  |  DIVE";
        replacing = true;
        try { if (data.ContainsKey("changes")) changes.Checked = (bool)data["changes"]; }
        finally { replacing = false; }
        Filter(null, null);
    }

    void Filter(object sender, EventArgs args)
    {
        anchor = cursor = null;
        grid.VirtualListSize = 0;
        if (!status)
        {
            grid.Columns[3].Width = parallel.Checked ? 900 : 0;
            grid.Columns[2].Width = parallel.Checked ? Math.Max(340, (ClientSize.Width - 150)/2) : 1800;
            grid.Columns[2].Text = parallel.Checked ? "変更前" : "内容";
        }
        indices.Clear();
        rightIndices.Clear();
        map.Invalidate();
        if (Aligned)
        {
            foreach (IList pair in pairs)
            {
                if (pair[0] == null && pair[1] == null) continue;
                int i = Convert.ToInt32(pair[0] ?? pair[1]);
                int j = pair[1] == null ? -1 : Convert.ToInt32(pair[1]);
                var a = (IList)rows[i];
                var b = j < 0 ? null : (IList)rows[j];
                if (changes.Checked && Equals(a[0],"同一") && b != null && Equals(b[0],"同一")) continue;
                if (Convert.ToString(a[3]).IndexOf(search.Text,StringComparison.OrdinalIgnoreCase) < 0 &&
                    (b == null || Convert.ToString(b[3]).IndexOf(search.Text,StringComparison.OrdinalIgnoreCase) < 0)) continue;
                indices.Add(i);
                rightIndices.Add(j);
            }
        }
        else for (int i = 0; i < rows.Count; i++)
        {
            var r = (IList)rows[i];
            if (status)
            {
                if (String.Join(" ", r[0], r[1], r[2]).IndexOf(search.Text, StringComparison.OrdinalIgnoreCase) >= 0) indices.Add(i);
                continue;
            }
            if (changes.Checked && Equals(r[0], "同一")) continue;
            if (Convert.ToString(r[3]).IndexOf(search.Text, StringComparison.OrdinalIgnoreCase) >= 0) indices.Add(i);
        }
        grid.VirtualListSize = indices.Count;
        grid.Invalidate();
    }
}
