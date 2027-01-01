using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class OpeningAnimation
{
    static readonly Color Light = Color.FromArgb(247, 247, 250);
    static readonly Color Dark = Color.FromArgb(11, 20, 36);

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);

    internal static void Initialize()
    {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
    }

    internal static void Place(Form window)
    {
        Rectangle screen = Screen.FromPoint(Cursor.Position).WorkingArea;
        window.Location = new Point(screen.Left + screen.Width / 2, screen.Top + screen.Height / 2);
        float dpi = GetDpiForWindow(window.Handle) / 96f;
        int width = Math.Min((int)(1190 * dpi), screen.Width - (int)(32 * dpi));
        int height = Math.Min((int)(770 * dpi), screen.Height - (int)(48 * dpi));
        window.Bounds = new Rectangle(screen.Left + (screen.Width - width) / 2,
            screen.Top + (screen.Height - height) / 2, width, height);
    }

    internal static bool UseGpu { get; private set; }

    internal static Color Background(out bool animate)
    {
        animate = true;
        try
        {
            string path = Path.Combine(Path.GetTempPath(), "DIVE", "settings.json");
            if (!File.Exists(path)) return Light;
            var settings = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
            object value;
            if (settings != null)
            {
                if (settings.TryGetValue("アニメーション", out value) && value is bool) animate = (bool)value;
                UseGpu = settings.TryGetValue("GPU描画", out value) && Equals(value, true);
                if (settings.TryGetValue("外観", out value))
                {
                    if (Equals(value, "dark")) return Dark;
                    if (Equals(value, "auto") && Equals(Registry.GetValue(
                        @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                        "AppsUseLightTheme", 1), 0)) return Dark;
                }
            }
        }
        catch (Exception error) { Debug.WriteLine(error); } // 設定の復旧案内は本体で行う。
        return Light;
    }

    static float Unit(double x) { return (float)Math.Max(0, Math.Min(1, x)); }
    static float Ease(double x)
    {
        float u = Unit(x);
        return u * u * (3 - 2 * u);
    }

    // 起動からの実時間を使うので、描画が遅れてもコマを溜めない。
    internal sealed class Motion
    {
        readonly Color color;
        Color target;
        double ready = double.PositiveInfinity, landing = double.PositiveInfinity;
        double speed = 1;

        public Motion(Color color)
        {
            this.color = target = color;
        }

        public void Ready(double now, int accent, bool once = false)
        {
            if (!double.IsInfinity(ready)) return;
            if (accent != 0) target = Color.FromArgb(accent);
            ready = now;
            // 手動再生は最後の一段が既に完成している。次の記号は表示しない。
            if (once) { landing = now; return; }
            // 初回は三層の完成まで、以降は進行中の一段が着地するまで。待ち時間に上限を設ける。
            double within = now % Cycle;
            double remaining = now < Complete ? Complete - now :
                (within >= Beat * 3 ? 0 : Beat - within % Beat);
            speed = Math.Max(1, remaining / 1.08);
            landing = now + remaining / speed;
        }

        double AnimationTime(double now)
        {
            if (now >= landing) return Complete;
            return now < ready ? now : ready + (now - ready) * speed;
        }

        public float Travel(double now) { return Ease((now - landing) / .52); }

        Color TravelColor(float t)
        {
            if (t <= 0) return color;
            return Color.FromArgb((int)Mix(color.R, target.R, t),
                (int)Mix(color.G, target.G, t), (int)Mix(color.B, target.B, t));
        }

        static float Mix(float a, float b, float t) { return a + (b - a) * t; }
        static float Pop(double t)
        {
            float u = Unit(t) - 1;
            return 1 + u * u * (2.9f * u + 1.9f);
        }

        // assets/DIVE.svg の32単位の中心を基準に、上面・中段・下段の順に定義。
        static readonly float[] Level = { -7, 1.1f, 8.65f };

        // 表示順。左右の切り替えと三層の更新は記号の数に依存させない。
        enum Mark { File, Git, Sql, Excel, Word, Access, Code, Search, Exe, Compare, Python }
        static readonly Mark[] Order = (Mark[])Enum.GetValues(typeof(Mark));

        static void DrawOffice(Graphics g, Mark mark, Pen p)
        {
            // about_logo.py と同じ二つの輪郭に、ファイルの種類を示す頭文字を描く。
            p.Width = 1.85f;
            using (var sheet = new GraphicsPath())
            {
                sheet.AddLine(-4, -6, -4, -8);
                sheet.AddArc(-4, -10, 4, 4, 180, 90);
                sheet.AddArc(6, -10, 4, 4, 270, 90);
                sheet.AddArc(6, 6, 4, 4, 0, 90);
                sheet.AddArc(-4, 6, 4, 4, 90, 90);
                sheet.AddLine(-4, 8, -4, 6);
                sheet.StartFigure();
                sheet.AddArc(-10, -6, 4, 4, 180, 90);
                sheet.AddArc(-2, -6, 4, 4, 270, 90);
                sheet.AddArc(-2, 2, 4, 4, 0, 90);
                sheet.AddArc(-10, 2, 4, 4, 90, 90);
                sheet.CloseFigure();
                g.DrawPath(p, sheet);
            }
            switch (mark)
            {
                case Mark.Excel:
                    g.DrawLine(p, -6.35f, -3, -1.65f, 3);
                    g.DrawLine(p, -6.35f, 3, -1.65f, -3);
                    break;
                case Mark.Word:
                    p.Width = 1.4f;
                    g.DrawLines(p, new[] { new PointF(-7.2f, -3), new PointF(-5.65f, 3),
                        new PointF(-4, -1.2f), new PointF(-2.35f, 3), new PointF(-.8f, -3) });
                    break;
                case Mark.Access:
                    p.Width = 1.65f;
                    g.DrawLines(p, new[] { new PointF(-6.8f, 3), new PointF(-4, -3), new PointF(-1.2f, 3) });
                    g.DrawLine(p, -5.9f, 1.25f, -2.1f, 1.25f);
                    break;
            }
        }

        static void DrawPython(Graphics g, Color ink)
        {
            // about_logo.py と同じ輪郭を半回転して、二匹のヘビを組み合わせる。
            using (var snake = new GraphicsPath())
            using (var brush = new SolidBrush(ink))
            {
                snake.AddLine(-5.5f, -6, -5.5f, -7.3f);
                snake.AddBezier(-5.5f, -7.3f, -5.5f, -9.6f, -4, -10.6f, 0, -10.6f);
                snake.AddBezier(0, -10.6f, 4, -10.6f, 5.5f, -9.6f, 5.5f, -7.3f);
                snake.AddBezier(5.5f, -4, 5.5f, -1.87f, 4.43f, -.8f, 2.3f, -.8f);
                snake.AddBezier(-2, -.8f, -5.33f, -.8f, -7, .87f, -7, 4.2f);
                snake.AddBezier(-7, 5.5f, -9.6f, 5.5f, -10.6f, 3.4f, -10.6f, 0);
                snake.AddBezier(-10.6f, 0, -10.6f, -3.4f, -9.6f, -4.4f, -7, -4.4f);
                snake.AddLine(0, -4.4f, 0, -6);
                snake.CloseFigure();
                snake.AddEllipse(-3.7f, -8.9f, 2.2f, 2.2f);
                g.FillPath(brush, snake);
                g.RotateTransform(180);
                g.FillPath(brush, snake);
            }
        }

        static void DrawDocument(Graphics g, Pen p)
        {
            using (var file = new GraphicsPath())
            {
                file.AddLine(-6, -10, 2, -10);
                file.AddLine(2, -10, 8, -4);
                file.AddArc(4, 6, 4, 4, 0, 90);
                file.AddArc(-8, 6, 4, 4, 90, 90);
                file.AddArc(-8, -10, 4, 4, 180, 90);
                file.CloseFigure();
                g.DrawPath(p, file);
                g.DrawLines(p, new[] { new PointF(2, -10), new PointF(2, -4), new PointF(8, -4) });
            }
            p.Width = 1.85f;
            g.DrawLine(p, -4, 1, 3.8f, 1);
            g.DrawLine(p, -4, 5, -.5f, 5);
        }

        static void Symbol(Graphics g, Mark mark, Color ink)
        {
            using (var p = new Pen(ink, 2.15f) {
                StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
            {
                switch (mark)
                {
                    case Mark.File:
                        DrawDocument(g, p);
                        break;
                    case Mark.Excel:
                    case Mark.Word:
                    case Mark.Access:
                        DrawOffice(g, mark, p);
                        break;
                    case Mark.Python:
                        DrawPython(g, ink);
                        break;
                    case Mark.Exe:
                        using (var window = new GraphicsPath())
                        {
                            window.AddArc(-10, -9, 5, 5, 180, 90);
                            window.AddArc(5, -9, 5, 5, 270, 90);
                            window.AddArc(5, 4, 5, 5, 0, 90);
                            window.AddArc(-10, 4, 5, 5, 90, 90);
                            window.CloseFigure();
                            g.DrawPath(p, window);
                            g.DrawLine(p, -10, -4.2f, 10, -4.2f);
                            // ウィンドウに「EXE」を描く。小さな表示でも字間を保つ。
                            p.Width = 1.35f;
                            foreach (float x in new[] { -7f, 4f })
                            {
                                g.DrawLines(p, new[] { new PointF(x + 3, -.6f), new PointF(x, -.6f),
                                    new PointF(x, 5.5f), new PointF(x + 3, 5.5f) });
                                g.DrawLine(p, x, 2.45f, x + 2.5f, 2.45f);
                            }
                            g.DrawLine(p, -1.55f, -.6f, 1.55f, 5.5f);
                            g.DrawLine(p, -1.55f, 5.5f, 1.55f, -.6f);
                        }
                        break;
                    case Mark.Git:
                        g.DrawLine(p, -6, -4.25f, -6, 4.25f);
                        g.DrawBezier(p, -6, 4, -6, -2, 6, 3, 6, -4.25f);
                        g.DrawEllipse(p, -8.8f, -9.8f, 5.6f, 5.6f);
                        g.DrawEllipse(p, 3.2f, -9.8f, 5.6f, 5.6f);
                        g.DrawEllipse(p, -8.8f, 4.2f, 5.6f, 5.6f);
                        break;
                    case Mark.Sql:
                        g.DrawEllipse(p, -8.5f, -9.5f, 17, 6);
                        g.DrawLine(p, -8.5f, -6.5f, -8.5f, 6.5f);
                        g.DrawLine(p, 8.5f, -6.5f, 8.5f, 6.5f);
                        g.DrawArc(p, -8.5f, -3, 17, 6, 0, 180);
                        g.DrawArc(p, -8.5f, 3.5f, 17, 6, 0, 180);
                        break;
                    case Mark.Code:
                        p.Width = 2.25f;
                        g.DrawLines(p, new[] { new PointF(-6, -5.2f), new PointF(-11.2f, 0), new PointF(-6, 5.2f) });
                        g.DrawLine(p, 2.6f, -8.5f, -2.6f, 8.5f);
                        g.DrawLines(p, new[] { new PointF(6, -5.2f), new PointF(11.2f, 0), new PointF(6, 5.2f) });
                        break;
                    case Mark.Search:
                        p.Width = 2.5f;
                        g.DrawEllipse(p, -9.2f, -9.2f, 14.1f, 14.1f);
                        p.Width = 3.25f;
                        g.DrawLine(p, 3.2f, 3.2f, 9, 9);
                        break;
                    case Mark.Compare:
                        g.DrawLine(p, -9.5f, -4, 9.5f, -4);
                        g.DrawLines(p, new[] { new PointF(5, -8.5f), new PointF(9.5f, -4), new PointF(5, .5f) });
                        g.DrawLine(p, 9.5f, 4, -9.5f, 4);
                        g.DrawLines(p, new[] { new PointF(-5, -.5f), new PointF(-9.5f, 4), new PointF(-5, 8.5f) });
                        break;
                }
            }
        }

        const double Beat = .70, Pause = .24, Cycle = Beat * 3 + Pause;
        const double Contact = .601;
        const double Complete = Beat * 3 + .08;
        internal static readonly double ReplayDuration = Order.Length * Beat + (Order.Length - 1) / 3 * Pause;

        // 菱形を折りながら下ろす。fold = 1 で中段・下段の形になる。
        static void Sheet(Graphics g, Brush brush, float y, float width, float stretch, float fold)
        {
            float half = Mix(5.5f, 2.25f, fold) * stretch;
            float bend = 2.75f * fold * stretch;
            float edge = y - bend, middle = y + bend;
            float thick = 2.25f * stretch * fold;
            g.FillPolygon(brush, new[] {
                new PointF(-width, edge - thick), new PointF(0, middle - half), new PointF(width, edge - thick),
                new PointF(width, edge + thick), new PointF(0, middle + half), new PointF(-width, edge + thick) });
        }

        static float Hit(double age)
        {
            float t = Unit(age / .20);
            return (float)Math.Sin(Math.PI * 2 * t) * (1 - t) * (1 - t);
        }

        void AddLayer(Graphics g, Brush brush, int index, double age)
        {
            float pop = Pop(age / .265);
            float direction = index % 2 == 0 ? -1 : 1;
            float flight = Ease((age - .226) / .375);
            float press = Ease((age - .333) / .185);
            float unfold = Ease((age - .429) / .172);
            float x = direction * (23f + 1.1f * Ease((age - .13) / .13)) * (1 - flight);
            float y = Mix(-10.25f, Level[0], flight) - (float)Math.Sin(Math.PI * flight) * 5.6f + (1 - pop) * 3.2f;
            var state = g.Save();
            g.TranslateTransform(x, y);
            if (press > 0)
            {
                float w = 4.1f * Ease(press / .89) + 7.9f * unfold;
                float h = Ease(press / .85f) * (.54f + .46f * unfold);
                Sheet(g, brush, 0, w, h, 0);
            }
            if (press < 1 && pop > 0)
            {
                float scale = .59f * pop * (1 - .75f * press);
                g.RotateTransform(direction * (-12 * (1 - Ease(age / .21)) + 15 * (float)Math.Sin(Math.PI * flight)));
                g.ScaleTransform(scale, scale);
                Symbol(g, Order[index % Order.Length], Color.FromArgb((int)(255 * Ease(age / .08) * (1 - press)), color));
            }
            g.Restore(state);
        }

        public void Draw(Graphics g, float center, float side, double now)
        {
            double time = AnimationTime(now);
            var saved = g.Save();
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            g.TranslateTransform(center, center);
            g.ScaleTransform(side / 32, side / 32);
            int round = (int)(time / Cycle);
            double within = time - round * Cycle;
            int phase = Math.Min(2, (int)(within / Beat));
            int index = round * 3 + phase;
            // 初回は上から一段ずつ増やし、四段目以降は一番下の層だけを送り出す。
            int count = round == 0 ? phase : 3;
            double age = within - Beat * phase;
            float slip = Ease((age - .325) / .285);
            float hit = Hit(age - Contact);
            using (var brush = new SolidBrush(TravelColor(Travel(now))))
            {
                if (count == 3 && slip < 1)
                {
                    float k = 1 - slip;
                    using (var fading = new SolidBrush(Color.FromArgb((int)(255 * k), color)))
                        Sheet(g, fading, Level[2] + slip * 5, 12 * k, k, 1);
                }
                if (count >= 2)
                    Sheet(g, brush, Mix(Level[1], Level[2], slip) + hit * .25f, 12, 1, 1);
                if (count >= 1)
                    Sheet(g, brush, Mix(Level[0], Level[1], slip) + hit * .4f, 12, 1, slip);
                if (age < Contact)
                    AddLayer(g, brush, index, age);
                else
                    Sheet(g, brush, Level[0]+hit * .72f, 12 + .92f * hit, 1 - .11f * hit, 0);
            }
            g.Restore(saved);
        }
    }

    // 背景の不透明度とは独立した小さなレイヤー。クリックは背後の演出画面に渡す。
    sealed class LogoWindow : Form
    {
        [DllImport("user32.dll")] static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr dest,
            ref Point position, ref Size size, IntPtr src, ref Point origin, int key, ref int blend, int flags);
        [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
        [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);

        readonly Bitmap image;
        public LogoWindow(int side)
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            image = new Bitmap(side, side, PixelFormat.Format32bppPArgb);
        }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams p = base.CreateParams;
                p.ExStyle |= 0x80000 | 0x20 | 0x08000000; // WS_EX_LAYERED | TRANSPARENT | NOACTIVATE
                return p;
            }
        }

        public void Render(Motion motion, double now, PointF center, float side)
        {
            using (Graphics g = Graphics.FromImage(image))
            {
                g.Clear(Color.Transparent);
                motion.Draw(g, image.Width / 2f, side, now);
            }
            Point dest = Point.Round(new PointF(center.X - image.Width / 2f, center.Y - image.Height / 2f));
            Point origin = Point.Empty;
            Size size = image.Size;
            int blend = 0x01ff0000; // BLENDFUNCTION: AC_SRC_OVER, opacity 255, AC_SRC_ALPHA
            IntPtr dc = CreateCompatibleDC(IntPtr.Zero);
            IntPtr bitmap = image.GetHbitmap(Color.FromArgb(0));
            IntPtr old = SelectObject(dc, bitmap);
            try
            {
                if (!UpdateLayeredWindow(Handle, IntPtr.Zero, ref dest, ref size, dc, ref origin, 0, ref blend, 2))
                    throw new InvalidOperationException("起動アイコンを描画できません。");
            }
            finally
            {
                SelectObject(dc, old);
                DeleteObject(bitmap);
                DeleteDC(dc);
            }
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) image.Dispose();
            base.Dispose(disposing);
        }
    }

    internal sealed class AnimationWindow : FlatWindow
    {
        [DllImport("user32.dll")] static extern int GetMessagePos();
        const int WM_NCLBUTTONDOWN = 0x00A1, HTCAPTION = 2;

        readonly Timer timer = new Timer { Interval = 15 };
        readonly Stopwatch clock = new Stopwatch();
        readonly Motion motion;
        readonly LogoWindow logo;
        readonly float side;
        readonly Func<bool> finished;
        readonly MemoryMappedViewAccessor handles;
        readonly bool once;
        Rectangle clickArea;
        PointF target;
        int small;

        public AnimationWindow(Func<bool> finished, MemoryMappedViewAccessor handles, Color background,
            Form host = null, bool once = false)
        {
            this.finished = finished;
            this.handles = handles;
            this.once = once;
            Text = finished == null || once ? "DIVE | Animation Preview" : "DIVE | 起動中";
            BackColor = background;
            motion = new Motion(background == Dark ? Color.FromArgb(94, 182, 255) : Color.FromArgb(0, 101, 206));

            if (host == null) Place(this);
            else
            {
                ShowInTaskbar = false;
                Bounds = host.Bounds;
                Icon = host.Icon;
            }
            float dpi = GetDpiForWindow(Handle) / 96f;
            side = Math.Min(144 * dpi, Math.Min(Width, Height) * .23f);
            // 32単位のマークの左右に、出現位置とポップ時の拡大分を確保する。
            logo = new LogoWindow((int)Math.Ceiling(side * 2.2));
            timer.Tick += Tick;
            Shown += delegate {
                logo.Render(motion, 0, new PointF(Left + Width / 2f, Top + Height / 2f), side);
                clock.Start();
                logo.Show(this);
                timer.Start();
            };
            KeyDown += delegate(object sender, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
            MouseDown += delegate(object sender, MouseEventArgs e) {
                if (e.Button != MouseButtons.Left)
                {
                    if (once) Close();
                    return;
                }
                Size size = SystemInformation.DragSize;
                clickArea = new Rectangle(e.X - size.Width / 2, e.Y - size.Height / 2, size.Width, size.Height);
            };
            MouseCaptureChanged += delegate { clickArea = Rectangle.Empty; };
            MouseMove += DragWindow;
            if (once) MouseUp += delegate(object sender, MouseEventArgs e) {
                if (e.Button == MouseButtons.Left && clickArea.Contains(e.Location)) Close();
            };
        }

        void DragWindow(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left || clickArea.IsEmpty || clickArea.Contains(e.Location)) return;
            // 演出が途中で終わっても移動を続けられるよう、本体の外枠にドラッグを渡す。
            Capture = false;
            PostMessage((Owner ?? this).Handle, WM_NCLBUTTONDOWN, new IntPtr(HTCAPTION), new IntPtr(GetMessagePos()));
        }

        bool FindTarget()
        {
            // WebView2が初回レイアウトを終えてから通知する、サイドバーのロゴの実座標。
            if (handles == null) return false;
            small = handles.ReadInt32(24);
            if (small < 1) return false;
            target = new PointF(handles.ReadInt32(16), handles.ReadInt32(20));
            return true;
        }

        void Tick(object sender, EventArgs args)
        {
            double now = clock.Elapsed.TotalSeconds;
            if (small == 0 && (once ? now >= Motion.ReplayDuration : finished != null && finished()))
            {
                if (!FindTarget()) { Close(); return; }
                motion.Ready(now, handles.ReadInt32(28), once);
            }
            float t = motion.Travel(now);
            float x = Width / 2f, y = Height / 2f;
            // 弧を描きながら左上へ。三層のロゴは最後まで不透明に保ち、下の画面だけを見せる。
            var center = new PointF(Left + x + (target.X - x) * t,
                Top + y + (target.Y - y) * t - Height * .24f * t * (1 - t));
            logo.Render(motion, now, center, side + (small - side) * t);
            if (t > 0) Opacity = 1 - .999 * Ease(t / .96);
            if (t >= 1) Close();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { timer.Dispose(); if (logo != null) logo.Dispose(); }
            base.Dispose(disposing);
        }
    }

    internal static void Play(Func<bool> finished, MemoryMappedViewAccessor handles = null, bool once = false)
    {
        if (finished != null && finished()) return;
        bool animate;
        Color background = Background(out animate);
        if (!animate && finished != null) return;
        Initialize();
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
        using (var icon = new Icon(stream))
        using (var window = new AnimationWindow(finished, handles, background, once: once))
        {
            window.Icon = icon;
            if (finished == null || !finished()) Application.Run(window);
        }
    }
}
