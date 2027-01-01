using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

// 表示行だけを生成し、同期先の更新時も検索条件を保持する。
internal sealed class DiffWindow : Form
{
    IList rows;
    bool dark, replacing;
    readonly bool status, notes;
    internal event Action<string, int> Changed;
    readonly List<int> indices = new List<int>();
    readonly ListView grid = new ListView {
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
        rows = (IList)data["rows"];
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
        grid.RetrieveVirtualItem += (s,e) => {
            var r = (IList)rows[indices[e.ItemIndex]];
            if (status)
            {
                e.Item = new ListViewItem(new[] { Convert.ToString(r[0]), Convert.ToString(r[1]), Convert.ToString(r[2]) });
                e.Item.ToolTipText = String.Join(Environment.NewLine, e.Item.Text, Convert.ToString(r[2]));
                return;
            }
            var text = Convert.ToString(r[3]);
            e.Item = new ListViewItem(new[] { Convert.ToString(r[1]), Convert.ToString(r[2]),
                parallel.Checked && Equals(r[0],"追加") ? "" : text, r.Count>4 ? Convert.ToString(r[4]) : Equals(r[0],"削除") ? "" : text });
            if (Equals(r[0],"追加")) e.Item.BackColor = dark ? Color.FromArgb(23,73,53) : Color.Honeydew;
            if (Equals(r[0],"削除")) e.Item.BackColor = dark ? Color.FromArgb(98,45,52) : Color.MistyRose;
        };
        grid.KeyDown += (s,e) => {
            if (!e.Control || e.KeyCode != Keys.C) return;
            var lines = new List<string>();
            foreach (int i in grid.SelectedIndices)
            {
                var row = (IList)rows[indices[i]];
                lines.Add(status ? String.Join("\t", row[0], row[1], row[2]) : Convert.ToString(row[3]));
            }
            if (lines.Count > 0) Clipboard.SetDataObject(String.Join(Environment.NewLine, lines), true);
        };
        var bar = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true, Padding = new Padding(6) };
        var close = new Button { Text = "本体に戻る", AutoSize = true, ForeColor = Color.Black, BackColor = Color.White };
        close.Click += delegate { Close(); };
        bar.Controls.AddRange(new Control[] { new Label { Text = "検索", AutoSize = true }, search, changes, parallel, close });
        Controls.Add(grid);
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
            edit.Click += delegate { Selected("comment"); };
            grid.MouseClick += (sender,e) => { if (e.Button == MouseButtons.Right) Selected("comment"); };
            bar.Controls.Add(edit);
        }
        Filter(null, null);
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
        rows = (IList)data["rows"];
        if (data.ContainsKey("title")) Text = data["title"] + "  |  DIVE";
        replacing = true;
        try { if (data.ContainsKey("changes")) changes.Checked = (bool)data["changes"]; }
        finally { replacing = false; }
        Filter(null, null);
    }

    void Filter(object sender, EventArgs args)
    {
        grid.VirtualListSize = 0;
        if (!status)
        {
            grid.Columns[3].Width = parallel.Checked ? 900 : 0;
            grid.Columns[2].Width = parallel.Checked ? Math.Max(340, (ClientSize.Width - 150)/2) : 1800;
            grid.Columns[2].Text = parallel.Checked ? "変更前" : "内容";
        }
        indices.Clear();
        for (int i = 0; i < rows.Count; i++)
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
