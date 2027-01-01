using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Web.Script.Serialization;
using System.Windows.Forms;

// The detached log has its own category filters and follows the shared session log.
internal sealed class LogWindow : Form
{
    readonly List<CheckBox> filters = new List<CheckBox>();
    readonly CheckBox all = new CheckBox { Text = "すべて", Checked = true, AutoSize = true };
    readonly RichTextBox text = new RichTextBox { Dock = DockStyle.Fill, ReadOnly = true, DetectUrls = false,
        WordWrap = false, BorderStyle = BorderStyle.None, Font = new Font("Consolas",10) };
    readonly List<Dictionary<string,object>> entries = new List<Dictionary<string,object>>();
    bool changing;
    string folder = "", name = "実行ログ.txt";

    internal LogWindow(Icon icon, Action<string> send)
    {
        Icon = icon;
        Text = "実行ログ - DIVE";
        Size = new Size(830, 530);
        MinimumSize = new Size(460, 300);
        StartPosition = FormStartPosition.CenterParent;
        Padding = new Padding(10);
        var bar = new FlowLayoutPanel { Dock = DockStyle.Top, AutoSize = true };
        var bottom = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true };
        bar.Controls.Add(all);
        foreach (string category in new[] { "アプリ", "抽出", "比較", "検索", "Git", "SQL", "設定" })
        {
            var f = new CheckBox { Text = category, Checked = true, AutoSize = true };
            filters.Add(f);
            bar.Controls.Add(f);
            f.CheckedChanged += delegate {
                if (changing) return;
                changing = true;
                all.Checked = filters.TrueForAll(x => x.Checked);
                changing = false;
                RefreshText();
            };
        }
        all.CheckedChanged += delegate {
            if (changing) return;
            changing = true;
            foreach (var f in filters) f.Checked = all.Checked;
            changing = false;
            RefreshText();
        };
        text.AccessibleName = "実行ログ";
        var save = new Button { Text = "TXTに書き出す…", AutoSize = true };
        save.Click += delegate {
            using (var dlg = new SaveFileDialog { FileName = name, InitialDirectory = folder, DefaultExt = "txt", Filter = "テキスト (*.txt)|*.txt" })
            {
                if (dlg.ShowDialog(this) != DialogResult.OK) return;
                try { File.WriteAllText(dlg.FileName, text.Text, new System.Text.UTF8Encoding(false)); }
                catch (Exception ex) { MessageBox.Show(this, ex.Message, Text); }
            }
        };
        var clear = new Button { Text = "ログをクリア", AutoSize = true };
        clear.Click += delegate { send("{\"clearLog\":true}"); };
        bottom.Controls.AddRange(new Control[] { save, clear });
        Controls.Add(text);
        Controls.Add(bar);
        Controls.Add(bottom);
        text.MouseClick += (sender,e) => {
            if (e.Button != MouseButtons.Left || (ModifierKeys & Keys.Control) == 0) return;
            int pos = text.GetCharIndexFromPosition(e.Location);
            int line = text.GetLineFromCharIndex(pos);
            string[] lines = text.Lines;
            if (line < 0 || line >= lines.Length) return;
            int offset = pos - text.GetFirstCharIndexFromLine(line);
            send(new JavaScriptSerializer().Serialize(new { logPath = lines[line], position = offset }));
        };
        FormClosed += delegate { send("{\"logClosed\":true}"); };
    }

    internal void ApplyTheme(bool isDark)
    {
        BackColor = isDark ? Color.FromArgb(48,49,54) : Color.White;
        ForeColor = isDark ? Color.WhiteSmoke : Color.FromArgb(32,33,40);
        text.BackColor = Color.FromArgb(17,25,33);
        text.ForeColor = Color.FromArgb(214,227,236);
        RefreshText();
    }

    internal void LoadEntries(Dictionary<string,object> data)
    {
        if (data.ContainsKey("name")) name = Convert.ToString(data["name"]);
        if (data.ContainsKey("folder")) folder = Convert.ToString(data["folder"]);
        entries.Clear();
        if (data.ContainsKey("entries"))
            foreach (Dictionary<string,object> entry in (IList)data["entries"]) entries.Add(entry);
        else entries.Add(new Dictionary<string,object> { {"category","アプリ"}, {"line",data["text"]}, {"level","INFO"} });
        RefreshText();
    }

    void RefreshText()
    {
        var enabled = new HashSet<string>();
        foreach (var f in filters) if (f.Checked) enabled.Add(f.Text);
        int first = text.GetCharIndexFromPosition(Point.Empty);
        bool follow = text.TextLength == 0 || text.GetCharIndexFromPosition(
            new Point(text.ClientSize.Width - 1, text.ClientSize.Height - 1)) >= text.TextLength - 2;
        int start = text.SelectionStart, length = text.SelectionLength;
        text.Clear();
        foreach (var entry in entries)
        {
            if (!enabled.Contains((string)entry["category"])) continue;
            string level = Convert.ToString(entry["level"]);
            text.SelectionColor = level == "ERROR" || level == "CRITICAL" ? Color.FromArgb(255,121,126)
                : level == "WARNING" ? Color.FromArgb(255,210,123)
                : level == "DEBUG" ? Color.FromArgb(156,174,195) : text.ForeColor;
            text.AppendText(entry["line"] + Environment.NewLine);
        }
        text.SelectionStart = follow ? text.TextLength : Math.Min(first, text.TextLength);
        text.ScrollToCaret();
        if (!follow || length > 0) text.Select(Math.Min(start, text.TextLength), length);
    }
}
