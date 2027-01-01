// Adapted from Asanize ModernMenu.cs and FontIcons.cs (MIT, © 2026 JINJAHIGH).
// The popup remains a WinForms menu for keyboard navigation and accessibility.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal sealed class TrayMenu : ToolStripProfessionalRenderer
{
    internal bool Dark { get; set; }
    internal bool Animations { get; set; }
    Color Ink { get { return Dark ? Color.FromArgb(241,242,246) : Color.FromArgb(31,34,42); } }
    Color Accent { get { return Dark ? Color.FromArgb(255,125,136) : Color.FromArgb(192,45,57); } }
    Color Line { get { return Dark ? Color.FromArgb(63,66,76) : Color.FromArgb(227,229,235); } }
    Color Paper { get { return Dark ? Color.FromArgb(39,41,48) : Color.FromArgb(253,253,254); } }
    Color Muted { get { return Dark ? Color.FromArgb(182,185,197) : Color.FromArgb(102,108,122); } }
    static readonly Font LabelFont = new Font("Yu Gothic UI", 10F);
    readonly ToolStripDropDown popup;
    readonly Stopwatch clock = new Stopwatch();
    Timer pulse;
    ToolStripItem target;
    float from, center;
    long selectedAt;
    bool animate, entering, newHighlight;
    const int FadeMs = 105, RowMs = 145, GlideMs = 125;

    internal TrayMenu(ContextMenuStrip menu)
    {
        popup = menu;
        if (SystemInformation.HighContrast) return;
        RoundedEdges = false;
        menu.Renderer = this;
        menu.BackColor = Paper;
        menu.Font = LabelFont;
        menu.Padding = new Padding(3, 6, 3, 6);
        menu.ShowItemToolTips = false;
        foreach (ToolStripItem item in menu.Items)
            if (item is ToolStripMenuItem) item.Padding = new Padding(8, 7, 11, 7);
        menu.SizeChanged += delegate { RoundCorners(menu); };
        menu.Opening += delegate(object sender, System.ComponentModel.CancelEventArgs e) {
            if (e.Cancel) return;
            RoundCorners(menu);
            target = null;
            menu.BackColor = Paper;
            animate = Animations && SystemInformation.IsMenuAnimationEnabled && !SystemInformation.HighContrast;
            entering = animate;
            if (animate) clock.Restart();
            menu.Opacity = animate ? .28 : 1;
        };
        menu.Opened += delegate { if (animate) StartPulse(); };
        menu.Closed += delegate { Reset(); };
        menu.Disposed += delegate { Reset(); };
    }

    static GraphicsPath Rounded(RectangleF r, float radius)
    {
        float d = Math.Min(radius*2, Math.Min(r.Width, r.Height));
        var path = new GraphicsPath();
        path.AddArc(r.Left, r.Top, d, d, 180, 90); path.AddArc(r.Right-d, r.Top, d, d, 270, 90);
        path.AddArc(r.Right-d, r.Bottom-d, d, d, 0, 90); path.AddArc(r.Left, r.Bottom-d, d, d, 90, 90);
        path.CloseFigure(); return path;
    }
    static void RoundCorners(ToolStripDropDown menu)
    {
        if (menu.IsDisposed || menu.Width < 16 || menu.Height < 16) return;
        using (var shape = Rounded(menu.ClientRectangle, 12 * menu.DeviceDpi / 96F))
            menu.Region = new Region(shape);
    }

    void Reset()
    {
        if (pulse != null) { pulse.Dispose(); pulse = null; }
        animate = entering = false;
        target = null;
        clock.Reset();
    }

    void StartPulse()
    {
        if (pulse == null) {
            pulse = new Timer { Interval = 16 };
            pulse.Tick += Tick;
        }
        pulse.Start();
    }

    static float Ease(long elapsed, int duration)
    {
        float remaining = 1 - Math.Min(1, Math.Max(0, elapsed / (float)duration));
        return 1 - remaining * remaining * remaining;
    }

    void Tick(object sender, EventArgs args)
    {
        if (!popup.Visible || popup.IsDisposed) { Reset(); return; }
        long now = clock.ElapsedMilliseconds;
        if (entering) {
            if (popup.Opacity < 1) popup.Opacity = .28 + .72 * Ease(now, FadeMs);
            entering = now < RowMs + 9 * Math.Min(8, popup.Items.Count - 1);
        }
        if (!entering && (target == null || now - selectedAt >= GlideMs) && pulse != null) pulse.Stop();
        popup.Invalidate();
    }

    // One highlight shared by pointer, keyboard and submenu activation. Redirect
    // from the last drawn position when the selection changes mid-transition.
    void Highlight(Graphics g)
    {
        long now = clock.ElapsedMilliseconds;
        foreach (ToolStripItem row in popup.Items) {
            if (!(row is ToolStripMenuItem) || !row.Enabled || (!row.Selected && !row.Pressed)) continue;
            if (row != target) {
                newHighlight = target == null;
                from = newHighlight ? row.Bounds.Top + row.Height / 2F : center;
                target = row;
                selectedAt = now;
                if (animate) StartPulse();
            }
            break;
        }
        if (target == null || !target.Enabled || !target.Available) return;
        float progress = animate ? Ease(now - selectedAt, GlideMs) : 1;
        center = from + (target.Bounds.Top + target.Height / 2F - from) * progress;
        float scale = g.DpiX / 96F;
        var box = new RectangleF(5*scale, center-target.Height/2F+scale,
            Math.Max(1, popup.ClientSize.Width-10*scale), Math.Max(1,target.Height-2*scale));
        var fill = HighlightColor(target.Text);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        using (var path = Rounded(box, 8*scale))
        using (var brush = new SolidBrush(newHighlight ? Tint(fill, progress) : fill)) g.FillPath(brush, path);
    }

    float RowProgress(ToolStripItem item)
    {
        if (!entering) return 1;
        int index = Math.Min(8, popup.Items.IndexOf(item));
        return Ease(clock.ElapsedMilliseconds - 9 * index, RowMs);
    }
    Color Tint(Color ink, float opacity)
    {
        if (opacity >= 1) return ink;
        return Color.FromArgb((int)(Paper.R + (ink.R - Paper.R) * opacity),
            (int)(Paper.G + (ink.G - Paper.G) * opacity), (int)(Paper.B + (ink.B - Paper.B) * opacity));
    }

    Color HighlightColor(string label)
    {
        if (label == "終了") return Dark ? Color.FromArgb(84,43,52) : Color.FromArgb(255,233,235);
        return Dark ? Color.FromArgb(65,68,78) : Color.FromArgb(233,235,240);
    }

    protected override void OnRenderToolStripBackground(ToolStripRenderEventArgs e)
    {
        e.Graphics.Clear(Paper);
        Highlight(e.Graphics);
    }
    protected override void OnRenderImageMargin(ToolStripRenderEventArgs e) { }
    protected override void OnRenderItemCheck(ToolStripItemImageRenderEventArgs e) { }
    protected override void OnRenderToolStripBorder(ToolStripRenderEventArgs e)
    {
        var bounds = e.ToolStrip.ClientRectangle;
        if (bounds.Width < 2 || bounds.Height < 2) return;
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (var shape = Rounded(new RectangleF(0, 0, bounds.Width-1, bounds.Height-1), 12*e.Graphics.DpiX/96F))
        using (var pen = new Pen(Line)) e.Graphics.DrawPath(pen, shape);
    }
    protected override void OnRenderSeparator(ToolStripSeparatorRenderEventArgs e)
    {
        int margin = (int)(12 * e.Graphics.DpiX / 96F);
        using (var pen = new Pen(Tint(Line, RowProgress(e.Item)))) e.Graphics.DrawLine(pen, margin, e.Item.Height/2, e.Item.Width-margin, e.Item.Height/2);
    }
    protected override void OnRenderMenuItemBackground(ToolStripItemRenderEventArgs e) { }
    protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e)
    {
        float scale = e.Graphics.DpiX / 96F;
        float progress = RowProgress(e.Item);
        int offset = (int)Math.Round((1 - progress)*8*scale);
        int left = e.TextRectangle.Left;
        e.TextColor = Tint(!e.Item.Enabled ? SystemColors.GrayText : e.Item.Text == "終了" ? Accent : Ink, progress);
        // ToolStrip computes a baseline before applying the extra row padding.
        e.TextRectangle = new Rectangle(left+offset, 0, e.TextRectangle.Width, e.Item.Height);
        e.TextFormat |= TextFormatFlags.SingleLine | TextFormatFlags.VerticalCenter;
        base.OnRenderItemText(e);
        var item = e.Item as ToolStripMenuItem;
        if (item == null || e.Text != item.Text) return;
        int size = (int)Math.Round(14*scale);
        var rect = new Rectangle(offset + (left-size)/2 + (int)(2*scale), (item.Height-size)/2, size, size);
        var color = !item.Enabled ? SystemColors.GrayText : item.Text == "終了" ? Accent : Muted;
        Draw(e.Graphics, item.Tag as string, rect, Tint(color, progress));

    }

    // Font Awesome Free 6.7.2 (CC BY 4.0). See assets/fontawesome/NOTICE.txt.
    static readonly Dictionary<string, Glyph> Glyphs;
    static TrayMenu()
    {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("tray.json"))
        using (var reader = new StreamReader(stream))
            Glyphs = new JavaScriptSerializer().Deserialize<Dictionary<string, Glyph>>(reader.ReadToEnd());
    }

    sealed class Glyph
    {
        public int width { get; set; }
        public int height { get; set; }
        public string path { get; set; }
        GraphicsPath outline;

        // The UI thread only builds a path the first time a native control uses it.
        internal GraphicsPath Outline
        {
            get { return outline ?? (outline = ReadOutline(path)); }
        }
    }

    static PointF ReadPoint(string[] tokens, ref int index)
    {
        return new PointF(Single.Parse(tokens[index++], CultureInfo.InvariantCulture),
                          Single.Parse(tokens[index++], CultureInfo.InvariantCulture));
    }

    // The bundled paths are normalized to absolute M/L/C/Z. Never parse external SVGs.
    static GraphicsPath ReadOutline(string path)
    {
        var result = new GraphicsPath(FillMode.Winding);
        var tokens = path.Split(' ');
        var current = PointF.Empty;
        int i = 0;
        while (i < tokens.Length) {
            switch (tokens[i++]) {
                case "M":
                    result.StartFigure();
                    current = ReadPoint(tokens, ref i);
                    break;
                case "L":
                    var next = ReadPoint(tokens, ref i);
                    result.AddLine(current, next);
                    current = next;
                    break;
                case "C":
                    var control1 = ReadPoint(tokens, ref i);
                    var control2 = ReadPoint(tokens, ref i);
                    var end = ReadPoint(tokens, ref i);
                    result.AddBezier(current, control1, control2, end);
                    current = end;
                    break;
                case "Z":
                    result.CloseFigure();
                    break;
                default:
                    result.Dispose();
                    throw new InvalidDataException("Unexpected icon path command");
            }
        }
        return result;
    }

    static void Draw(Graphics g, string key, Rectangle bounds, Color color)
    {
        Glyph icon;
        if (key == null || bounds.Width <= 0 || bounds.Height <= 0 || !Glyphs.TryGetValue(key, out icon)) return;
        float scale = Math.Min((float)bounds.Width / icon.width, (float)bounds.Height / icon.height);
        var state = g.Save();
        try {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.TranslateTransform(bounds.X + (bounds.Width - scale * icon.width) / 2,
                                 bounds.Y + (bounds.Height - scale * icon.height) / 2);
            g.ScaleTransform(scale, scale);
            using (var brush = new SolidBrush(color)) g.FillPath(brush, icon.Outline);
        } finally { g.Restore(state); }
    }
}
