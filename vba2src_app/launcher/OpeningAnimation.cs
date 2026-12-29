// 水面の描画はCodexの実装を移植・変更。出典と変更内容はVBA2SRC_START.NOTICE.txtを参照。
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

internal static class OpeningAnimation
{
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);

    // 書類のピクセルと折り返し（+）の配置。
    static readonly string[] Logo = {
        "   ######       ",
        "  ####### +     ",
        "  ####### ++    ",
        "  ####### +++   ",
        "  ####### ++++  ",
        "  #######       ",
        "  ############  ",
        "  ############  ",
        "  #### ## ####  ",
        "  ###  ##  ###  ",
        "  ##  ####  ##  ",
        "  ###  ##  ###  ",
        "  #### ## ####  ",
        "  ############  ",
        "  ############  ",
        "  ############  ",
        "  ############  ",
        "   ##########   "
    };

    // 背景だけを320×144画素で計算する。文字とロゴは表示解像度で別途描く。
    const int OceanWidth = 320, OceanHeight = 144;
    static float Sin(float x) { return (float)Math.Sin(x); }
    static float Cos(float x) { return (float)Math.Cos(x); }
    static float Exp(float x) { return (float)Math.Exp(x); }
    static float Clamp(float x) { return Math.Max(0f, Math.Min(1f, x)); }
    // 色成分は0～255に収め、明るい部分がオーバーフローで暗転するのを防ぐ。
    static byte Channel(float x) { return (byte)Math.Max(0f, Math.Min(255f, x)); }
    static float Random(ref uint seed)
    {
        // 同じ初期値から粒子を配置し、時刻を進めても位置関係が飛ばないようにする。
        seed = unchecked(seed * 1664525u + 1013904223u);
        return (float)seed / (float)uint.MaxValue;
    }
    // 粒子の中心ほど濃く、輪郭ほど薄くなる円形の光を重ねる。
    static void Glow(byte[] pixels, float x, float y, float radius, float alpha)
    {
        for (int row = (int)Math.Floor(y - radius); row <= (int)(y + radius); row++)
            for (int col = (int)Math.Floor(x - radius); col <= (int)(x + radius); col++)
            {
                float dx = col - x, dy = row - y;
                float d = (dx * dx + dy * dy) / (radius * radius);
                if (d >= 1 || col < 0 || row < 0 || col >= OceanWidth || row >= OceanHeight) continue;
                float opacity = alpha * ((1 - d) * (1 - d));
                int p = (row * OceanWidth + col) * 3;
                pixels[p] = Channel(pixels[p] + (156 - pixels[p]) * opacity);
                pixels[p + 1] = Channel(pixels[p + 1] + (207 - pixels[p + 1]) * opacity);
                pixels[p + 2] = Channel(pixels[p + 2] + (203 - pixels[p + 2]) * opacity);
            }
    }

    static void FillOcean(byte[] pixels, double seconds)
    {
        float t = (float)seconds;
        // 深さによる減衰と複数の波を組み合わせ、各画素の明るさを決める。
        for (int row = 0; row < OceanHeight; row++)
        {
            float y = row, ambient = Exp(-y / 81f);
            for (int col = 0; col < OceanWidth; col++)
            {
                float x = col, u = (x - 188f) / (73f + 1.14f * y);
                float beam = Math.Max(Cos(21f * u + .47f * t + Sin(8f * u - t * .3f)), 0f);
                beam = (beam * beam) * (beam * beam) * beam;
                float wave = Sin(x * .09f + y * .68f + t * .77f
                           + 1.4f * Sin(x * .046f - y * .2f - t * .35f));
                float glow = Exp(-u * u * .9f);
                float light = ambient * (.44f + .56f * glow + beam * .44f
                            + Math.Max(wave, 0f) * Exp(-y / 12f));
                int p = (row * OceanWidth + col) * 3;
                pixels[p] = Channel(3f + 44f * light);
                pixels[p + 1] = Channel(13f + 113f * light);
                pixels[p + 2] = Channel(26f + 93f * light + ambient * 13f);
            }
        }
        // 奥行きごとに速さ・半径・濃さを変えた138個の粒子を流す。
        uint seed = 61317;
        for (int i = 0; i < 138; i++)
        {
            float depth = Random(ref seed);
            float x = (Random(ref seed) * 320f + t * (1f + depth * 5f)) % 320f;
            float y = (Random(ref seed) * 144f + t * depth * 2f) % 144f;
            Glow(pixels, x, y, .7f + depth, .18f + .5f * depth);
        }
        // 左側を暗くして起動案内を読みやすくする。570成分は190画素分。
        for (int row = 0; row < OceanHeight; row++)
            for (int i = 0; i < 570; i++)
            {
                int p = row * OceanWidth * 3 + i;
                pixels[p] = Channel(pixels[p] * (.2f + .8f * Clamp((i - 240f) / 330f)));
            }
    }

    internal sealed class Renderer : IDisposable
    {
        readonly byte[] pixels = new byte[OceanWidth * OceanHeight * 3];
        readonly byte[] bitmapPixels = new byte[OceanWidth * OceanHeight * 4];
        readonly Bitmap ocean = new Bitmap(OceanWidth, OceanHeight, PixelFormat.Format32bppPArgb);
        readonly Font titleFont = new Font("Segoe UI", 54, FontStyle.Bold, GraphicsUnit.Pixel);
        readonly Font messageFont = new Font("Yu Gothic UI", 19, FontStyle.Regular, GraphicsUnit.Pixel);
        readonly Font hintFont = new Font("Yu Gothic UI", 14, FontStyle.Regular, GraphicsUnit.Pixel);
        readonly SolidBrush titleBrush = new SolidBrush(Color.FromArgb(255, 241, 212));
        readonly SolidBrush textBrush = new SolidBrush(Color.FromArgb(143, 217, 213));
        readonly SolidBrush hintBrush = new SolidBrush(Color.FromArgb(159, 187, 194));
        readonly StringFormat textFormat = new StringFormat(StringFormat.GenericTypographic);

        public void Draw(Graphics graphics, Size size, double seconds)
        {
            if (size.Width <= 0 || size.Height <= 0) return;
            FillOcean(pixels, seconds);
            for (int p = 0, q = 0; p < pixels.Length; p += 3, q += 4)
            {
                bitmapPixels[q] = pixels[p + 2]; bitmapPixels[q + 1] = pixels[p + 1];
                bitmapPixels[q + 2] = pixels[p]; bitmapPixels[q + 3] = 255;
            }
            BitmapData data = ocean.LockBits(new Rectangle(0, 0, OceanWidth, OceanHeight),
                ImageLockMode.WriteOnly, PixelFormat.Format32bppPArgb);
            try
            {
                for (int row = 0; row < OceanHeight; row++)
                    Marshal.Copy(bitmapPixels, row * OceanWidth * 4,
                        IntPtr.Add(data.Scan0, row * data.Stride), OceanWidth * 4);
            }
            finally { ocean.UnlockBits(data); }

            GraphicsState state = graphics.Save();
            try
            {
                graphics.Clear(Color.FromArgb(3, 10, 24));
                // 任意の表示サイズでも縦横比を保ち、文字やロゴを引き伸ばさない。
                float scale = Math.Min(size.Width / 800f, size.Height / 480f);
                graphics.TranslateTransform((size.Width - 800 * scale) / 2, (size.Height - 480 * scale) / 2);
                graphics.ScaleTransform(scale, scale);
                graphics.InterpolationMode = InterpolationMode.HighQualityBilinear;
                graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                using (ImageAttributes edges = new ImageAttributes())
                {
                    edges.SetWrapMode(WrapMode.TileFlipXY);
                    graphics.DrawImage(ocean, new Rectangle(0, 0, 800, 480), 0, 0,
                        OceanWidth, OceanHeight, GraphicsUnit.Pixel, edges);
                }
                DrawLogo(graphics, (float)seconds);
                graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                graphics.DrawString("VBA2SRC", titleFont, titleBrush, 68, 179, textFormat);
                graphics.DrawString("起動しています", messageFont, textBrush, 72, 260, textFormat);
                graphics.DrawString("クリックまたは Esc でスキップ", hintFont, hintBrush, 28, 435, textFormat);
            }
            finally { graphics.Restore(state); }
        }

        static void DrawLogo(Graphics g, float t)
        {
            // 下方の光が集まって書類になり、待機が長ければほどけて再び集まる。
            uint seed = 42;
            float bob = 5f * Sin(t * 2.1f);
            float phase = t % 6f;
            float gather = Math.Min(phase, 6f - phase);
            using (var light = new SolidBrush(Color.Empty))
            {
                for (int row = 0; row < Logo.Length; row++)
                    for (int col = 0; col < Logo[row].Length; col++)
                    {
                        char cell = Logo[row][col];
                        if (cell == ' ') continue;
                        float delay = .023f * (Logo.Length - row) + Random(ref seed) * .26f;
                        float progress = Clamp((gather + .17f - delay) / .64f);
                        float drift = (Random(ref seed) - .5f) * 220f;
                        float depth = 52f + 114f * Random(ref seed);
                        float ease = progress * progress * (3 - 2 * progress);
                        float x = 514 + 10 * col + (1 - ease) * drift;
                        float y = 148 + 10 * row + (1 - ease) * depth + bob;
                        float size = 2 + 8 * ease;
                        float shine = Clamp(1 - Math.Abs((phase - 1.35f) * 34 - (col + row)) / 4);
                        var color = cell == '+' ? Color.FromArgb(255, 180, 92)
                            : Color.FromArgb((int)(247 + 8 * shine), (int)(238 + 17 * shine), (int)(211 + 44 * shine));
                        light.Color = Color.FromArgb((int)(50 + 205 * ease), color);
                        g.FillRectangle(light, x, y, size, size);
                    }
            }
        }

        public void Dispose()
        {
            ocean.Dispose(); titleFont.Dispose(); messageFont.Dispose(); hintFont.Dispose();
            titleBrush.Dispose(); textBrush.Dispose(); hintBrush.Dispose(); textFormat.Dispose();
        }
    }

    sealed class AnimationWindow : Form
    {
        readonly Renderer renderer = new Renderer();
        readonly Timer timer = new Timer { Interval = 15 };
        readonly Stopwatch clock = new Stopwatch();
        int requestedFrame = -1;

        public AnimationWindow(Func<bool> finished)
        {
            Text = finished == null ? "VBA2SRC | Animation Preview" : "VBA2SRC | 起動中";
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(3, 10, 24);
            DoubleBuffered = ResizeRedraw = true;

            Rectangle screen = Screen.FromPoint(Cursor.Position).WorkingArea;
            Location = new Point(screen.Left + screen.Width / 2, screen.Top + screen.Height / 2);
            float dpi = GetDpiForWindow(Handle) / 96f;
            float scale = Math.Min(dpi, Math.Min((screen.Width - 40) / 800f, (screen.Height - 40) / 480f));
            ClientSize = new Size(Math.Max(1, (int)(800 * scale)), Math.Max(1, (int)(480 * scale)));
            Location = new Point(screen.Left + (screen.Width - Width) / 2, screen.Top + (screen.Height - Height) / 2);

            // 30fpsを目標とし、古いフレームは蓄積しない。
            timer.Tick += delegate {
                if (finished != null && finished()) { Close(); return; }
                int frame = (int)(clock.Elapsed.TotalSeconds * 30);
                if (frame != requestedFrame) { requestedFrame = frame; Invalidate(); }
            };
            Shown += delegate { clock.Start(); timer.Start(); };
            Click += delegate { Close(); };
            KeyDown += delegate(object sender, KeyEventArgs e) { if (e.KeyCode == Keys.Escape) Close(); };
        }

        protected override void OnPaintBackground(PaintEventArgs e) { }
        protected override void OnPaint(PaintEventArgs e)
        {
            renderer.Draw(e.Graphics, ClientSize, clock.Elapsed.TotalSeconds);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) { timer.Dispose(); renderer.Dispose(); }
            base.Dispose(disposing);
        }
    }

    internal static void Play(Func<bool> finished)
    {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        Application.EnableVisualStyles();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
        using (var icon = new Icon(stream))
        using (var window = new AnimationWindow(finished))
        {
            window.Icon = icon;
            if (finished == null || !finished()) Application.Run(window);
        }
    }
}
