using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

// 表示行だけを生成し、本体で比較対象を変えても開いた時点の内容を保持する。
internal sealed class DiffWindow : Form
{
    readonly IList rows;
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
        Icon = icon;
        Size = new Size(980, 640);
        MinimumSize = new Size(540, 320);
        bool dark = (bool)data["dark"];
        grid.BackColor = BackColor = dark ? Color.FromArgb(34,38,44) : Color.White;
        grid.ForeColor = ForeColor = dark ? Color.WhiteSmoke : Color.FromArgb(36,44,58);
        changes.Checked = (bool)data["changes"];
        rows = (IList)data["rows"];
        grid.Font = new Font("Consolas", 10);
        foreach (string name in new[] { "旧", "新", "内容", "変更後" }) grid.Columns.Add(name, 60);
        grid.RetrieveVirtualItem += (s,e) => {
            var r = (IList)rows[indices[e.ItemIndex]];
            var text = Convert.ToString(r[3]);
            e.Item = new ListViewItem(new[] { Convert.ToString(r[1]), Convert.ToString(r[2]),
                parallel.Checked && Equals(r[0],"追加") ? "" : text, Equals(r[0],"削除") ? "" : text });
            if (Equals(r[0],"追加")) e.Item.BackColor = dark ? Color.FromArgb(23,73,53) : Color.Honeydew;
            if (Equals(r[0],"削除")) e.Item.BackColor = dark ? Color.FromArgb(98,45,52) : Color.MistyRose;
        };
        grid.KeyDown += (s,e) => {
            if (!e.Control || e.KeyCode != Keys.C) return;
            var lines = new List<string>();
            foreach (int i in grid.SelectedIndices) lines.Add(Convert.ToString(((IList)rows[indices[i]])[3]));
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
        changes.CheckedChanged += Filter;
        Filter(null, null);
    }

    void Filter(object sender, EventArgs args)
    {
        grid.VirtualListSize = 0;
        grid.Columns[3].Width = parallel.Checked ? 900 : 0;
        grid.Columns[2].Width = parallel.Checked ? Math.Max(340, (ClientSize.Width - 150)/2) : 1800;
        grid.Columns[2].Text = parallel.Checked ? "変更前" : "内容";
        indices.Clear();
        for (int i = 0; i < rows.Count; i++)
        {
            var r = (IList)rows[i];
            if (changes.Checked && Equals(r[0], "同一")) continue;
            if (Convert.ToString(r[3]).IndexOf(search.Text, StringComparison.OrdinalIgnoreCase) >= 0) indices.Add(i);
        }
        grid.VirtualListSize = indices.Count;
        grid.Invalidate();
    }
}
