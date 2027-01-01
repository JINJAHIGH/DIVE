using System;
using System.Diagnostics;
using System.Drawing;
using System.IO.MemoryMappedFiles;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

// タスクバーに出すトップレベルウィンドウは、バージョンに依存しない配布用EXEが持つ。
internal sealed class HostWindow : FlatWindow
{
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr window);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after,
        int x, int y, int width, int height, int flags);

    const int WM_CLOSE = 0x10, WM_SETFOCUS = 7, WM_NCCALCSIZE = 0x83, WM_GETMINMAXINFO = 0x24;
    const int ReplayAnimation = 0x8002; // WM_APP + 2
    readonly MemoryMappedViewAccessor handles;
    OpeningAnimation.AnimationWindow splash;
    IntPtr child;
    bool restoring;
    bool minimized;

    HostWindow(Icon icon, Color background, MemoryMappedViewAccessor handles)
    {
        this.handles = handles;
        Text = "DIVE.exe";
        Icon = icon;
        BackColor = background;
        OpeningAnimation.Place(this);
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        TaskbarIdentity.Apply(Handle, Application.ExecutablePath);
    }

    protected override void OnHandleDestroyed(EventArgs e)
    {
        TaskbarIdentity.Apply(Handle, null);
        base.OnHandleDestroyed(e);
    }

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            // WS_CLIPCHILDREN, WS_SYSMENU, WS_THICKFRAME, WS_MINIMIZEBOX, WS_MAXIMIZEBOX
            cp.Style |= 0x020f0000;
            return cp;
        }
    }

    protected override void SetBoundsCore(int x, int y, int width, int height, BoundsSpecified specified)
    {
        // Windowsが元の矩形へ復元した直後、WinFormsが標準枠の厚みを再加算するのを防ぐ。
        if (!restoring) base.SetBoundsCore(x, y, width, height, specified);
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == ReplayAnimation)
        {
            if (child != IntPtr.Zero && m.WParam == child && GetParent(child) == Handle
                && Visible && WindowState != FormWindowState.Minimized && splash == null)
                Animate(true);
            return;
        }
        if (m.Msg == WM_NCCALCSIZE) { m.Result = IntPtr.Zero; return; }
        if (m.Msg == 0x47) // WM_WINDOWPOSCHANGED
        {
            restoring = WindowState != FormWindowState.Normal;
            try { base.WndProc(ref m); }
            finally { restoring = false; }
            if (splash != null && WindowState != FormWindowState.Minimized)
                splash.Bounds = Bounds;
            return;
        }
        if (m.Msg == WM_CLOSE)
        {
            // SQLの中断、常駐、終了予約は本体のcloseEventだけが判断する。
            if (child != IntPtr.Zero && IsWindowEnabled(child))
                PostMessage(child, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
            return;
        }
        base.WndProc(ref m);
        if (m.Msg == WM_SETFOCUS && child != IntPtr.Zero && IsWindowEnabled(child))
            SetFocus(child);
        if (m.Msg == WM_GETMINMAXINFO)
        {
            // 非クライアント枠をなくした分、最大化位置と寸法は作業領域そのものにする。
            Screen screen = Screen.FromHandle(m.HWnd);
            Rectangle area = screen.WorkingArea;
            float dpi = GetDpiForWindow(m.HWnd) / 96f;
            Marshal.WriteInt32(m.LParam, 8, area.Width);
            Marshal.WriteInt32(m.LParam, 12, area.Height);
            Marshal.WriteInt32(m.LParam, 16, area.Left - screen.Bounds.Left);
            Marshal.WriteInt32(m.LParam, 20, area.Top - screen.Bounds.Top);
            Marshal.WriteInt32(m.LParam, 24, Math.Min((int)(760 * dpi), area.Width - (int)(32 * dpi)));
            Marshal.WriteInt32(m.LParam, 28, Math.Min((int)(530 * dpi), area.Height - (int)(48 * dpi)));
        }
    }

    void FitChild()
    {
        if (child == IntPtr.Zero) return;
        bool iconic = WindowState == FormWindowState.Minimized;
        if (minimized != iconic)
        {
            // 子窓自身のWindowStateは変わらない。最小化中はQt側の背景描画を止める。
            minimized = iconic;
            PostMessage(child, 0x8001, IntPtr.Zero, IntPtr.Zero); // WM_APP + 1
        }
        if (iconic) return;
        // SWP_NOZORDER | SWP_NOACTIVATE。子を動かしても、入力中の部品からフォーカスを奪わない。
        SetWindowPos(child, IntPtr.Zero, 0, 0, ClientSize.Width, ClientSize.Height, 0x14);
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        FitChild();
    }

    void Animate(bool replay = false)
    {
        try
        {
            // 手動再生は起動時の有効設定にかかわらず、現在のテーマで一巡する。
            bool enabled;
            Color background = replay ? OpeningAnimation.Background(out enabled) : BackColor;
            splash = new OpeningAnimation.AnimationWindow(
                () => child != IntPtr.Zero, handles, background, this, replay);
            splash.FormClosed += delegate {
                splash = null;
                if (child == IntPtr.Zero) Hide();
                else if (Visible) Activate();
            };
            if (!replay) Show();
            splash.Show(this);
        }
        catch (Exception error)
        {
            Debug.WriteLine(error);
            if (splash != null) splash.Dispose();
            splash = null;
            if (!replay) Hide();
        }
    }

    void WaitForApp(Task<Process> launch, EventWaitHandle ready)
    {
        using (var timer = new System.Windows.Forms.Timer { Interval = 32 })
        {
            timer.Tick += delegate {
                if (!launch.IsCompleted) return;
                if (launch.IsFaulted || launch.Result.HasExited)
                {
                    Application.ExitThread();
                    return;
                }
                if (child != IntPtr.Zero || !ready.WaitOne(0)) return;
                IntPtr window = new IntPtr(handles.ReadInt64(8));
                if (window == IntPtr.Zero || GetParent(window) != Handle)
                {
                    // 旧版など、独立した画面を表示した場合。
                    Application.ExitThread();
                    return;
                }
                child = window;
                FitChild();
                if (!Visible) Show();
                timer.Interval = 500;
            };
            timer.Start();
            Application.Run();
        }
        using (var app = launch.GetAwaiter().GetResult())
        {
            if (!ready.WaitOne(0) && app.HasExited && app.ExitCode != 0)
                throw new InvalidOperationException("本体が起動中に終了しました。終了コード " + app.ExitCode);
        }
    }

    internal static void Run(Func<string, Process> start, bool animate)
    {
        OpeningAnimation.Initialize();
        bool enabled;
        Color background = OpeningAnimation.Background(out enabled);
        string name = @"Local\DIVE-Ready-" + Guid.NewGuid().ToString("N");
        using (var ready = new EventWaitHandle(false, EventResetMode.ManualReset, name))
        using (var shared = MemoryMappedFile.CreateNew(name + "-Host", 32))
        using (var handles = shared.CreateViewAccessor())
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.ico"))
        using (var icon = new Icon(stream))
        using (var host = new HostWindow(icon, background, handles))
        {
            // Qt側と共有するのは親・子のHWNDと、着地点の中心座標・幅（物理ピクセル）。
            handles.Write(0, host.Handle.ToInt64());
            var launch = Task.Run(() => start(name));
            if (animate && enabled) host.Animate();
            host.WaitForApp(launch, ready);
        }
    }
}
