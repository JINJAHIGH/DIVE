using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

// 起動画面とメイン画面で同じ輪郭を使い、切り替え時にも四隅を揃える。
internal abstract class FlatWindow : Form
{
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] protected static extern bool PostMessage(IntPtr window, int message, IntPtr w, IntPtr l);

    const int DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWA_BORDER_COLOR = 34;
    const int DWMWCP_ROUND = 2, DWMWA_COLOR_NONE = -2;
    const int WM_NCPAINT = 0x85, WM_NCACTIVATE = 0x86;
    bool useRegion;

    protected FlatWindow()
    {
        AutoScaleMode = AutoScaleMode.None;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
    }

    bool SetAttribute(int attribute, int value)
    {
        return DwmSetWindowAttribute(Handle, attribute, ref value, sizeof(int)) >= 0;
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        // Windows 11ではDWMが滑らかな角丸と最大化・スナップ時の切替を担当する。
        useRegion = !SetAttribute(DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND)
                    || !SetAttribute(DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE);
        if (useRegion)
        {
            SetAttribute(2, 1); // DWMWA_NCRENDERING_POLICY = DWMNCRP_DISABLED
            UpdateCorners();
        }
    }

    protected override void WndProc(ref Message m)
    {
        // リサイズ用のスタイルは残し、フォーカス移動でも標準の立体枠を描き直さない。
        if (m.Msg == WM_NCPAINT) { m.Result = IntPtr.Zero; return; }
        if (m.Msg == WM_NCACTIVATE && WindowState != FormWindowState.Minimized)
            m.LParam = new IntPtr(-1);
        base.WndProc(ref m);
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (useRegion && IsHandleCreated) UpdateCorners();
    }

    void UpdateCorners()
    {
        // Windows 10用。DWMによる角丸とウィンドウ領域の指定は併用しない。
        if (WindowState == FormWindowState.Minimized) return;
        if (WindowState == FormWindowState.Maximized)
        {
            Region = null;
            return;
        }
        int d = (int)Math.Round(16 * GetDpiForWindow(Handle) / 96.0);
        if (d <= 0 || Width < d || Height < d) return;
        using (var path = new GraphicsPath())
        {
            path.AddArc(0, 0, d, d, 180, 90);
            path.AddArc(Width - d, 0, d, d, 270, 90);
            path.AddArc(Width - d, Height - d, d, d, 0, 90);
            path.AddArc(0, Height - d, d, d, 90, 90);
            path.CloseFigure();
            Region = new Region(path);
        }
    }
}
