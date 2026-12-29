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
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int index, uint dpi);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute,
        out NativeRect bounds, int size);
    [StructLayout(LayoutKind.Sequential)]
    struct NativeRect { public int Left, Top, Right, Bottom; }

    internal static Color Background(out bool animate)
    {
        animate = true;
        try
        {
            string path = Path.Combine(Path.GetTempPath(), "VBA2SRC", "settings.json");
            if (!File.Exists(path)) return Color.White;
            var settings = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path));
            object value;
            if (settings != null)
            {
                if (settings.TryGetValue("アニメーション", out value) && value is bool) animate = (bool)value;
                if (settings.TryGetValue("外観", out value))
                {
                    if (Equals(value, "dark")) return Color.Black;
                    if (Equals(value, "auto") && Equals(Registry.GetValue(
                        @"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
                        "AppsUseLightTheme", 1), 0)) return Color.Black;
                }
            }
        }
        catch (Exception error) { Debug.WriteLine(error); } // 設定の復旧案内は本体で行う。
        return Color.White;
    }

    static float Unit(double x) { return (float)Math.Max(0, Math.Min(1, x)); }
    static float Ease(double x)
    {
        float u = Unit(x);
        return u * u * (3 - 2 * u);
    }

    // アニメーションの時刻は常に起動からの秒数。遅いフレームでもコマを溜めない。
    internal sealed class Motion
    {
        const double Intro = .56, Hold = .36, Flow = .72, Step = Hold + Flow;
        readonly Ink ink = new Ink();
        double landing = double.PositiveInfinity;
        double readyTime = double.PositiveInfinity;
        int returnStep = int.MaxValue;

        public void Ready(double now)
        {
            if (!double.IsInfinity(landing)) return;
            // 雫が離れた瞬間なら行き先だけ変更できる。合流中なら次の分離を待つ。
            int step = Math.Max(0, (int)Math.Floor((now - Intro + Flow / 2) / Step));
            double start = Intro + step * Step;
            if (step % 4 == 0 && now <= start + Hold)
                landing = Math.Max(now, start + .08);
            else
            {
                returnStep = step + 1;
                readyTime = now;
                landing = now + (start + Step - now) / 1.35 + .09;
            }
        }

        public float Travel(double now) { return Ease((now - landing) / .52); }

        public void Draw(Graphics g, float center, float size, double now)
        {
            g.SmoothingMode = SmoothingMode.AntiAlias;
            // 書類が跳ねて着地してから、無地の内側に最初の記号を出す。
            float u = Unit(now / .38) - 1;
            float pop = 1 + u * u * (2.65f * u + 1.65f);
            if (pop <= .001f) return;
            g.TranslateTransform(center, center + size * (1 - pop) * .20f);
            g.ScaleTransform(size * pop / 64, size * pop / 64);
            g.TranslateTransform(-32, -32);
            DrawFile(g);
            float reveal = Ease((now - .28) / (Intro - .28));
            if (reveal <= 0) return;
            g.TranslateTransform(32, 37.3f);
            if (now >= landing) { DrawMark(g, 0); return; }
            double elapsed = Math.Max(0, now - Intro) + .35 * Math.Max(0, now - readyTime);
            int step = (int)(elapsed / Step);
            float flow = Unit((elapsed - step * Step - Hold) / Flow);
            int from = step % 4, to = step + 1 >= returnStep ? 0 : (step + 1) % 4;
            if (step >= returnStep) { DrawMark(g, 0); return; }
            if (reveal < 1)
            {
                g.ScaleTransform(reveal, reveal);
                ink.Draw(g, 0, .5f + .5f * reveal);
            }
            else if (flow == 0) DrawMark(g, from);
            else ink.Draw(g, flow < .5f ? from : to, flow);
        }
    }

    // 記号のインクを粒子に分け、近い粒子の密度を足し合わせて一つの輪郭にする。
    // 液滴どうしが近づくと細い首ができ、離れると自然にちぎれる。
    sealed class Ink
    {
        const int Pixels = 112, Scale = 4;
        static readonly PointF[] Drops = {
            new PointF(-7.8f, -5), new PointF(6.1f, -6.3f), new PointF(.4f, .6f),
            new PointF(-6.2f, 6.5f), new PointF(8.5f, 5.1f)
        };
        static readonly float[] Radius = { 4.3f, 3.6f, 4.9f, 3.3f, 3.9f };
        readonly List<PointF>[][] shapes = new List<PointF>[4][];
        readonly float[] density = new float[Pixels * Pixels];
        readonly int[] pixels = new int[Pixels * Pixels];

        static List<PointF>[] Sample(int index)
        {
            var groups = new List<PointF>[Drops.Length];
            for (int i = 0; i < groups.Length; i++) groups[i] = new List<PointF>();
            using (var mask = new Bitmap(48, 48))
            {
                using (var g = Graphics.FromImage(mask))
                {
                    g.Clear(Color.White);
                    g.TranslateTransform(24, 24);
                    g.ScaleTransform(2, 2);
                    DrawMark(g, index);
                }
                for (int y = 0; y < 48; y++)
                    for (int x = 0; x < 48; x++)
                    {
                        if (mask.GetPixel(x, y).R > 128) continue;
                        var point = new PointF((x - 24) / 2f, (y - 24) / 2f);
                        float best = float.MaxValue;
                        int group = 0;
                        for (int i = 0; i < Drops.Length; i++)
                        {
                            float dx = point.X - Drops[i].X, dy = point.Y - Drops[i].Y;
                            float d = dx * dx + dy * dy;
                            if (d < best) { best = d; group = i; }
                        }
                        groups[group].Add(point);
                    }
            }
            return groups;
        }

        void Deposit(float x, float y, float radius, float weight)
        {
            float inv = 1 / (radius * radius);
            int right = Math.Min(Pixels - 1, (int)(x + radius));
            int bottom = Math.Min(Pixels - 1, (int)(y + radius));
            for (int row = Math.Max(0, (int)(y - radius)); row <= bottom; row++)
            {
                float band = 1 - (row - y) * (row - y) * inv;
                for (int col = Math.Max(0, (int)(x - radius)); col <= right; col++)
                {
                    float k = band - (col - x) * (col - x) * inv;
                    if (k > 0) density[row * Pixels + col] += weight * k * k * k;
                }
            }
        }

        public void Draw(Graphics g, int index, float phase)
        {
            var groups = shapes[index] ?? (shapes[index] = Sample(index));
            Array.Clear(density, 0, density.Length);
            for (int i = 0; i < Drops.Length; i++)
            {
                // 時差をつけてほどけ、少し浮き上がったあと重力に沿って落ちて合流する。
                float t = Ease((Math.Min(phase, 1 - phase) - .016 * (i % 3)) / .43);
                float drift = (phase - .5f) * 2;
                float spread = 1 - .32f * (1 - t);
                float x = Drops[i].X * spread + drift * (i % 2 == 0 ? 3 : -3);
                float y = Drops[i].Y * spread + 4 * drift + 2 * drift * drift;
                float radius = 1.25f + (Radius[i] - 1.25f) * t;
                var points = groups[i];
                // 完全に分離した時点で液滴の位置と大きさを全記号で揃える。
                if (t >= 1 || points.Count == 0)
                {
                    Deposit(56 + x * Scale, 56 + y * Scale, radius * Scale, 4 * t);
                    continue;
                }
                float mass = 1 / ((1 - t) * 3.14159f * radius * radius + t * points.Count / 4);
                foreach (PointF p in points)
                    Deposit(56 + (p.X + (x - p.X) * t) * Scale,
                        56 + (p.Y + (y - p.Y) * t) * Scale, radius * Scale, mass);
            }
            int rgb = Blue.ToArgb() & 0xffffff;
            for (int j = 0; j < pixels.Length; j++)
            {
                int alpha = (int)(255 * Ease((density[j] - .34) / .32));
                pixels[j] = (alpha << 24) | rgb;
            }
            using (var image = new Bitmap(Pixels, Pixels, PixelFormat.Format32bppArgb))
            {
                var data = image.LockBits(new Rectangle(0, 0, Pixels, Pixels), ImageLockMode.WriteOnly, image.PixelFormat);
                try { Marshal.Copy(pixels, 0, data.Scan0, pixels.Length); }
                finally { image.UnlockBits(data); }
                g.DrawImage(image, -14, -14, 28, 28);
            }
        }
    }

    // app.ico と同じ64単位の座標で輪郭と記号を別々に描き、拡大時も線を滑らかにする。
    static readonly Color Blue = Color.FromArgb(9, 101, 199);
    static void DrawFile(Graphics g)
    {
        using (var blue = new SolidBrush(Blue))
        using (var tile = new GraphicsPath())
        using (var file = new GraphicsPath())
        {
            tile.AddArc(0, 0, 24, 24, 180, 90);
            tile.AddArc(40, 0, 24, 24, 270, 90);
            tile.AddArc(40, 40, 24, 24, 0, 90);
            tile.AddArc(0, 40, 24, 24, 90, 90);
            tile.CloseFigure();
            g.FillPath(blue, tile);
            file.AddLine(21.3f, 10.7f, 34.7f, 10.7f);
            file.AddLine(34.7f, 10.7f, 34.7f, 21.3f);
            file.AddArc(34.7f, 18.6f, 5.4f, 5.4f, 180, -90);
            file.AddLine(37.4f, 24, 48, 24);
            file.AddArc(37.4f, 42.7f, 10.6f, 10.6f, 0, 90);
            file.AddArc(16, 42.7f, 10.6f, 10.6f, 90, 90);
            file.AddArc(16, 10.7f, 10.6f, 10.6f, 180, 90);
            file.CloseFigure();
            file.AddPolygon(new[] { new PointF(37.3f, 10.7f), new PointF(48, 21.3f), new PointF(37.3f, 21.3f) });
            g.FillPath(Brushes.White, file);
        }
    }

    static void DrawMark(Graphics g, int index)
    {
        using (var fill = new SolidBrush(Blue))
        using (var line = new Pen(Blue, 3.3f) {
            StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
        {
            switch (index)
            {
                case 0: // コード
                    line.Width = 4;
                    foreach (int sign in new int[] { -1, 1 })
                        g.DrawLines(line, new[] { new PointF(4.7f * sign, -4), new PointF(8.7f * sign, 0),
                                                  new PointF(4.7f * sign, 4) });
                    break;
                case 1: // データベース
                    for (int y = 4; y >= -6; y -= 5)
                    {
                        g.FillRectangle(fill, -8, y, 16, 3);
                        g.FillEllipse(fill, -8, y, 16, 6);
                        g.FillEllipse(Brushes.White, -8.5f, y - 3, 17, 7);
                    }
                    g.FillEllipse(fill, -8, -9, 16, 5.5f);
                    break;
                case 2: // 検索
                    g.DrawEllipse(line, -8.5f, -8.5f, 12.5f, 12.5f);
                    line.Width = 4;
                    g.DrawLine(line, 2.6f, 2.6f, 8, 8);
                    break;
                case 3: // Gitの分岐
                    line.Width = 2.8f;
                    g.DrawLine(line, -5, -6, -5, 6);
                    g.DrawBezier(line, -5, 5, -5, -1, 6, 3, 6, -6);
                    foreach (Point node in new[] { new Point(-5, -6), new Point(6, -6), new Point(-5, 6) })
                    {
                        g.FillEllipse(fill, node.X - 3.6f, node.Y - 3.6f, 7.2f, 7.2f);
                        g.FillEllipse(Brushes.White, node.X - 1.3f, node.Y - 1.3f, 2.6f, 2.6f);
                    }
                    break;
            }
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

    sealed class AnimationWindow : Form
    {
        readonly Timer timer = new Timer { Interval = 15 };
        readonly Stopwatch clock = new Stopwatch();
        readonly Motion motion = new Motion();
        readonly LogoWindow logo;
        readonly float side;
        readonly Func<bool> finished;
        readonly MemoryMappedViewAccessor handles;
        PointF target;
        int small;

        public AnimationWindow(Func<bool> finished, MemoryMappedViewAccessor handles, Color background)
        {
            this.finished = finished;
            this.handles = handles;
            Text = finished == null ? "VBA2SRC | Animation Preview" : "VBA2SRC | 起動中";
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            BackColor = background;

            // 本体の初期寸法（1190×770とタイトルバー）を作業領域に収める。
            Rectangle screen = Screen.FromPoint(Cursor.Position).WorkingArea;
            Location = new Point(screen.Left + screen.Width / 2, screen.Top + screen.Height / 2);
            float dpi = GetDpiForWindow(Handle) / 96f;
            int width = Math.Min((int)(1192 * dpi), screen.Width - (int)(28 * dpi));
            int height = Math.Min((int)(804 * dpi), screen.Height - (int)(12 * dpi));
            Bounds = new Rectangle(screen.Left + (screen.Width - width) / 2,
                screen.Top + (screen.Height - height) / 2, width, height);
            side = Math.Min(144 * dpi, Math.Min(width, height) * .23f);
            logo = new LogoWindow((int)Math.Ceiling(side * 1.3));
            timer.Tick += Tick;
            Shown += delegate {
                if (handles != null) handles.Write(0, Handle.ToInt64());
                logo.Render(motion, 0, new PointF(Left + Width / 2f, Top + Height / 2f), side);
                clock.Start();
                logo.Show(this);
                timer.Start();
            };
            Click += delegate { Close(); };
            KeyDown += delegate(object sender, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
        }

        bool FindTarget()
        {
            // 旧本体や既存インスタンスへの転送では移動先がないのでそのまま閉じる。
            IntPtr main = handles == null ? IntPtr.Zero : new IntPtr(handles.ReadInt64(8));
            NativeRect frame;
            const int ExtendedFrameBounds = 9;
            if (main == IntPtr.Zero || DwmGetWindowAttribute(main, ExtendedFrameBounds, out frame, 16) != 0)
                return false;
            uint dpi = GetDpiForWindow(main);
            small = GetSystemMetricsForDpi(49, dpi); // SM_CXSMICON
            if (small < 1) return false;
            target = new PointF(frame.Left + small, frame.Top + small);
            return true;
        }

        void Tick(object sender, EventArgs args)
        {
            double now = clock.Elapsed.TotalSeconds;
            if (small == 0 && finished != null && finished())
            {
                if (!FindTarget()) { Close(); return; }
                motion.Ready(now);
            }
            float t = motion.Travel(now);
            float x = Left + Width / 2f, y = Top + Height / 2f;
            // 弧を描きながら左上へ。書類は最後まで不透明に保ち、下の画面だけを見せる。
            var center = new PointF(x + (target.X - x) * t,
                y + (target.Y - y) * t - Height * .24f * t * (1 - t));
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

    internal static void Play(Func<bool> finished, MemoryMappedViewAccessor handles = null)
    {
        if (finished != null && finished()) return;
        bool animate;
        Color background = Background(out animate);
        if (!animate && finished != null) return;
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
        using (var icon = new Icon(stream))
        using (var window = new AnimationWindow(finished, handles, background))
        {
            window.Icon = icon;
            if (finished == null || !finished()) Application.Run(window);
        }
    }
}
