using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

internal sealed class CommitWindow : Form
{
    readonly TaskCompletionSource<string> result = new TaskCompletionSource<string>();
    readonly ToolTip tip = new ToolTip { InitialDelay = 0 };
    readonly TableLayoutPanel fields = new TableLayoutPanel {
        Dock = DockStyle.Fill, AutoScroll = true, ColumnCount = 2, Padding = new Padding(6)
    };
    readonly FlowLayoutPanel actions = new FlowLayoutPanel { Dock = DockStyle.Bottom, AutoSize = true };
    string action;

    internal CommitWindow(Dictionary<string,object> data, Icon icon)
    {
        Icon = icon;
        Text = (string)data["title"] + "  |  DIVE";
        Size = new Size(690, 580);
        MinimumSize = new Size(500, 330);
        Padding = new Padding(12);
        StartPosition = FormStartPosition.CenterParent;
        fields.ColumnStyles.Add(new ColumnStyle(SizeType.AutoSize));
        fields.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        foreach (var pair in (Dictionary<string,object>)data["fields"])
        {
            var value = Convert.ToString(pair.Value);
            bool multi = pair.Key == "説明" || pair.Key.StartsWith("変更ファイル ") || value.Contains("\n") || value.Length > 90;
            var input = new TextBox { Text = value.Replace("\r\n","\n").Replace("\n","\r\n"),
                ReadOnly = true, Dock = DockStyle.Top, Multiline = multi,
                Height = multi ? 110 : 26, ScrollBars = multi ? ScrollBars.Vertical : ScrollBars.None };
            input.DoubleClick += delegate {
                input.SelectAll();
                try { if (value.Length > 0) Clipboard.SetDataObject(value,true,5,40); }
                catch (System.Runtime.InteropServices.ExternalException ex) { MessageBox.Show(this, ex.Message, Text); }
            };
            tip.SetToolTip(input, "ダブルクリックで全体をコピー");
            fields.Controls.Add(new Label { AutoSize = true, Text = pair.Key, Margin = new Padding(4,7,12,4) });
            fields.Controls.Add(input);
        }
        AddAction("HEAD と比較", "compare");
        AddAction("タグを作成", "tag");
        AddAction("Revert", "revert");
        AddAction("Cherry-pick", "cherry-pick");
        AddAction("Reset", "reset");
        AddAction("閉じる", null);
        Controls.Add(fields);
        Controls.Add(actions);
        ApplyTheme((bool)data["dark"]);
        FormClosed += delegate { tip.Dispose(); result.TrySetResult(action); };
    }

    void AddAction(string label, string name)
    {
        var button = new Button { AutoSize = true, Text = label, Padding = new Padding(5) };
        button.Click += delegate { action = name; Close(); };
        if (name == null) CancelButton = button;
        actions.Controls.Add(button);
    }

    internal void ApplyTheme(bool dark)
    {
        BackColor = dark ? Color.FromArgb(32,33,36) : Color.FromArgb(247,247,250);
        ForeColor = dark ? Color.WhiteSmoke : Color.FromArgb(32,33,40);
        foreach (Control c in fields.Controls)
            if (c is TextBox) { c.BackColor = dark ? Color.FromArgb(48,49,54) : Color.White; c.ForeColor = ForeColor; }
        foreach (Control c in actions.Controls) { c.BackColor = BackColor; c.ForeColor = ForeColor; }
    }

    internal Task<string> Open(Form owner)
    {
        Show(owner);
        return result.Task;
    }
}
