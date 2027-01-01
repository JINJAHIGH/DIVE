using System.IO;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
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
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern int GetMessagePos();
    const int WM_NCCALCSIZE = 0x83, WM_GETMINMAXINFO = 0x24;
    readonly WebView2 view = new WebView2();
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
    readonly Backend backend;
    readonly NotifyIcon tray;
    readonly TrayMenu trayMenu;
    static readonly string UserKey = @"Local\DIVE.Web." + System.Security.Principal.WindowsIdentity.GetCurrent().User.Value;
    bool ready, exiting;
    static bool restart;
    readonly MemoryMappedViewAccessor handles;
    OpeningAnimation.AnimationWindow splash;
    bool restoring;

    HostWindow(Backend backend, Icon icon, Color background, MemoryMappedViewAccessor handles)
    {
        this.handles = handles;
        Text = "DIVE.exe";
        Icon = icon;
        BackColor = background;
        this.backend = backend;
        OpeningAnimation.Place(this);
        tray = new NotifyIcon { Icon = icon, Text = "DIVE", ContextMenuStrip = new ContextMenuStrip() };
        tray.MouseClick += (s,e) => { if (e.Button == MouseButtons.Left) Restore(); };
        tray.MouseDoubleClick += (s,e) => { if (e.Button == MouseButtons.Left) Restore(); };
        tray.BalloonTipClicked += delegate { Restore(); };
        var menu = tray.ContextMenuStrip;
        menu.Items.Add("DIVEを表示", null, delegate { Restore(); }).Tag = "house";
        menu.Items.Add("DIVE 設定", null, delegate { OpenFromTray("settings"); }).Tag = "settings";
        menu.Items.Add("全てのウィンドウを表示", null, delegate { RevealAll(); }).Tag = "window-restore";
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Officeファイルを抽出", null, delegate { OpenFromTray("extract"); }).Tag = "folder";
        menu.Items.Add("ファイル・フォルダを比較", null, delegate { OpenFromTray("compare"); }).Tag = "clone";
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("再起動", null, delegate { OpenFromTray("restart"); }).Tag = "restart";
        menu.Items.Add("終了", null, delegate { exiting = true; Close(); }).Tag = "power-off";
        trayMenu = new TrayMenu(menu);
        Padding = new Padding(4);
        view.Dock = DockStyle.Fill;
        view.DefaultBackgroundColor = background;
        view.AllowExternalDrop = true;
        Controls.Add(view);
        Activated += delegate { BeginInvoke((Action)UpdateMemoryTarget); };
        Deactivate += delegate { BeginInvoke((Action)UpdateMemoryTarget); };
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
        if (m.Msg == 0x84 && WindowState == FormWindowState.Normal)
        {
            Point p = PointToClient(new Point(unchecked((int)m.LParam.ToInt64())));
            int x = p.X < 4 ? -1 : p.X >= Width - 4 ? 1 : 0;
            int y = p.Y < 4 ? -1 : p.Y >= Height - 4 ? 1 : 0;
            if (x != 0 || y != 0)
            {
                m.Result = new IntPtr(y == 0 ? (x < 0 ? 10 : 11) :
                    (y < 0 ? 12 : 15) + (x < 0 ? 1 : x > 0 ? 2 : 0));
                return;
            }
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
        base.WndProc(ref m);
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

    void Animate(bool replay = false)
    {
        try
        {
            // 手動再生は起動時の有効設定にかかわらず、現在のテーマで一巡する。
            bool enabled;
            Color background = replay ? OpeningAnimation.Background(out enabled) : BackColor;
            splash = new OpeningAnimation.AnimationWindow(
                () => ready, handles, background, this, replay);
            splash.FormClosed += delegate {
                splash = null;
                if (!ready) return;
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
            Show();
        }
    }

    void OpenFromTray(string page)
    {
        Restore();
        Send(json.Serialize(new { trayPage = page }));
    }

    // CLI から起動された個別プロセスにも同じユーザー・セッション内でだけ通知する。
    void RevealAll()
    {
        using (var self = Process.GetCurrentProcess())
        {
            foreach (var other in Process.GetProcessesByName(self.ProcessName))
            using (other)
            {
                if (other.Id == self.Id) continue;
                try
                {
                    EventWaitHandle signal;
                    if (!EventWaitHandle.TryOpenExisting(UserKey + ".Reveal." + other.Id, out signal)) continue;
                    using (signal)
                        if (String.Equals(other.MainModule.FileName, Application.ExecutablePath, StringComparison.OrdinalIgnoreCase))
                            signal.Set();
                }
                catch (InvalidOperationException) { } // 一覧の取得後に終了した場合。
                catch (System.ComponentModel.Win32Exception) { }
                catch (UnauthorizedAccessException) { }
            }
        }
        RevealWindows();
    }

    void RevealWindows()
    {
        Restore();
        foreach (var window in OwnedForms)
        {
            if (window == splash || window.IsDisposed || window.Disposing) continue;
            window.Show();
            if (window.WindowState == FormWindowState.Minimized) window.WindowState = FormWindowState.Normal;
            window.BringToFront();
        }
    }

    void Restore()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
        view.Focus();
    }

    protected override void OnVisibleChanged(EventArgs e)
    {
        base.OnVisibleChanged(e);
        UpdateMemoryTarget();
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        UpdateMemoryTarget();
    }

    void UpdateMemoryTarget()
    {
        if (!ready || Disposing || IsDisposed || view.IsDisposed || view.CoreWebView2 == null) return;
        try
        {
            view.CoreWebView2.MemoryUsageTargetLevel = ContainsFocus && Visible && WindowState != FormWindowState.Minimized
                ? CoreWebView2MemoryUsageTargetLevel.Normal : CoreWebView2MemoryUsageTargetLevel.Low;
        }
        catch (NotImplementedException) { } // 旧 WebView2 Runtime でも起動可能にする。
        catch (COMException error) { Debug.WriteLine(error); }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (ready && e.CloseReason == CloseReason.UserClosing)
        {
            if (exiting && backend.Busy)
            {
                e.Cancel = true;
                restart = exiting = false;
                MessageBox.Show(this, "処理が完了してから終了してください。", "DIVE");
                return;
            }
            if (!exiting) { e.Cancel = true; Hide(); return; }
        }
        base.OnFormClosing(e);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing && tray != null)
        {
            tray.Visible = false;
            if (tray.ContextMenuStrip != null) tray.ContextMenuStrip.Dispose();
            tray.Dispose();
        }
        base.Dispose(disposing);
    }

    const string Origin = "https://dive.invalid/";
    string Pick(string mode)
    {
        if (mode == "folder")
        {
            using (var dlg = new FolderBrowserDialog())
                return dlg.ShowDialog(this) == DialogResult.OK ? dlg.SelectedPath : "";
        }
        using (var dlg = new OpenFileDialog { Multiselect = mode == "files" })
            return dlg.ShowDialog(this) == DialogResult.OK ? String.Join("\n", dlg.FileNames) : "";
    }

    void Send(string message)
    {
        if (!IsDisposed && view.CoreWebView2 != null && view.Source.AbsoluteUri == Origin)
            view.CoreWebView2.PostWebMessageAsJson(message);
    }

    async void Message(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (e.Source != Origin) return;
        int id = 0;
        try
        {
            var data = json.Deserialize<Dictionary<string,object>>(e.WebMessageAsJson);
            id = (int)data["id"];
            string op = (string)data["op"];
            object result = null;
            switch (op)
            {
                case "ready":
                    Target(data);
                    ready = true;
                    tray.Visible = true;
                    UpdateMemoryTarget();
                    view.Focus();
                    return;
                case "trayTheme":
                    trayMenu.Dark = (bool)data["dark"];
                    trayMenu.Animations = (bool)data["animations"];
                    return;
                case "notify":
                    if (!Visible && tray.Visible)
                        tray.ShowBalloonTip(3000, "DIVE", (string)data["text"], ToolTipIcon.Info);
                    return;
                case "drop":
                    var paths = new List<string>();
                    foreach (object obj in e.AdditionalObjects)
                        if (obj is CoreWebView2File) paths.Add(((CoreWebView2File)obj).Path);
                    result = String.Join("\n", paths);
                    break;
                case "replay":
                    Target(data);
                    if (splash == null) Animate(true);
                    return;
                case "drag":
                    ReleaseCapture();
                    PostMessage(Handle, 0xa1, new IntPtr(2), new IntPtr(GetMessagePos()));
                    return;
                case "min": WindowState = FormWindowState.Minimized; return;
                case "max": WindowState = WindowState == FormWindowState.Maximized ?
                    FormWindowState.Normal : FormWindowState.Maximized; return;
                case "hide": Close(); return;
                case "cancel": backend.Cancel(); return;
                case "restart":
                    if (backend.Busy) { MessageBox.Show(this, "処理が終わってから再起動してください。", "DIVE"); return; }
                    restart = exiting = true;
                    Close();
                    return;
                case "exit": exiting = true; Close(); return;
                case "fonts":
                    var families = new List<string>();
                    using (var collection = new System.Drawing.Text.InstalledFontCollection())
                        foreach (var family in collection.Families)
                            using (family) families.Add(family.Name);
                    result = families;
                    break;
                case "pick": result = Pick((string)data["mode"]); break;
                case "logWindow":
                    var log = new Form { Text = "実行ログ - DIVE", Icon = Icon, Size = new Size(830, 530),
                        StartPosition = FormStartPosition.CenterParent };
                    bool dark = (bool)data["dark"];
                    log.Controls.Add(new TextBox { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true,
                        ScrollBars = ScrollBars.Both, WordWrap = false,
                        BackColor = dark ? Color.FromArgb(35, 38, 46) : SystemColors.Window,
                        ForeColor = dark ? Color.WhiteSmoke : SystemColors.WindowText,
                        Text = ((string)data["text"]).Replace("\n", Environment.NewLine) });
                    log.Show(this);
                    break;
                case "detach":
                    new DiffWindow(data, Icon).Show(this);
                    break;
                case "clipboard": Clipboard.SetText((string)data["text"]); break;
                case "folder":
                    string path = (string)data["path"];
                    if (!Directory.Exists(path)) throw new DirectoryNotFoundException(path);
                    Process.Start(new ProcessStartInfo(Path.GetFullPath(path)) { UseShellExecute = true });
                    break;
                default:
                    var response = await backend.Call(e.WebMessageAsJson, Send);
                    Send(response);
                    return;
            }
            Send(json.Serialize(new { id, result }));
        }
        catch (Exception error) { Send(json.Serialize(new { id, error = error.Message })); }
    }

    void Target(Dictionary<string,object> data)
    {
        handles.Write(16, view.Left + Convert.ToInt32(data["x"]));
        handles.Write(20, view.Top + Convert.ToInt32(data["y"]));
        handles.Write(24, Convert.ToInt32(data["size"]));
        handles.Write(28, ColorTranslator.FromHtml((string)data["color"]).ToArgb());
    }

    async Task LoadApp(string loader)
    {
        var doc = backend.Connect();
        CoreWebView2Environment.SetLoaderDllFolderPath(loader);
        var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "DIVE", "WebView2");
        var options = new CoreWebView2EnvironmentOptions();
        if (!OpeningAnimation.UseGpu) options.AdditionalBrowserArguments = "--disable-gpu";
        var env = await CoreWebView2Environment.CreateAsync(null, profile, options);
        await view.EnsureCoreWebView2Async(env);
        var core = view.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.AreHostObjectsAllowed = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        bool loaded = false;
        core.NavigationStarting += (s,e) => {
            e.Cancel = e.Uri != Origin || loaded;
            if (!e.Cancel) loaded = true;
        };
        core.NewWindowRequested += (s,e) => e.Handled = true;
        core.PermissionRequested += (s,e) => e.State = CoreWebView2PermissionState.Deny;
        core.DownloadStarting += (s,e) => e.Cancel = true;
        core.WebMessageReceived += Message;
        var reply = json.Deserialize<Dictionary<string,object>>(await doc);
        if (reply.ContainsKey("error")) throw new IOException((string)reply["error"]);
        byte[] page = System.Text.Encoding.UTF8.GetBytes((string)reply["result"]);
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (s,e) => {
            bool allow = e.Request.Uri == Origin && e.ResourceContext == CoreWebView2WebResourceContext.Document;
            e.Response = env.CreateWebResourceResponse(allow ? new MemoryStream(page) : null,
                allow ? 200 : 403, allow ? "OK" : "Forbidden",
                "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store");
        };
        core.Navigate(Origin);
    }

    RegisteredWaitHandle Listen(EventWaitHandle signal, Action action)
    {
        return ThreadPool.RegisterWaitForSingleObject(signal, delegate {
            try { if (IsHandleCreated) BeginInvoke(action); }
            catch (InvalidOperationException) { } // 終了と再起動が重なった場合。
        }, null, Timeout.Infinite, false);
    }

    internal static void Run(string path, bool animate)
    {
        string key = UserKey;
        if (!String.IsNullOrEmpty(Environment.GetEnvironmentVariable("DIVE_OPEN"))) key += Guid.NewGuid().ToString("N");
        bool first;
        using (var show = new EventWaitHandle(false, EventResetMode.AutoReset, key, out first))
        {
            if (!first) { show.Set(); return; }
            RunHost(path, animate, show);
        }
        if (restart) Process.Start(new ProcessStartInfo(Application.ExecutablePath) { UseShellExecute = false });
    }

    static void RunHost(string path, bool animate, EventWaitHandle show)
    {
        bool enabled;
        Color bg = OpeningAnimation.Background(out enabled);
        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "DIVE", "WebView2Loader", "1.0.4402.50");
        Directory.CreateDirectory(root);
        string loader = Path.Combine(root, "WebView2Loader.dll");
        var assembly = Assembly.GetExecutingAssembly();
        using (var source = assembly.GetManifestResourceStream("WebView2Loader.dll"))
        using (var reader = new BinaryReader(source))
        {
            var bytes = reader.ReadBytes((int)source.Length);
            if (!File.Exists(loader) || !System.Linq.Enumerable.SequenceEqual(bytes, File.ReadAllBytes(loader)))
            {
                var tmp = loader + Guid.NewGuid().ToString("N");
                File.WriteAllBytes(tmp, bytes);
                if (File.Exists(loader)) File.Replace(tmp, loader, null);
                else File.Move(tmp, loader);
            }
        }
        using (var backend = new Backend(path))
        using (var shared = MemoryMappedFile.CreateNew(null, 32))
        using (var handles = shared.CreateViewAccessor())
        using (var stream = assembly.GetManifestResourceStream("app.ico"))
        using (var icon = new Icon(stream))
        using (var host = new HostWindow(backend, icon, bg, handles))
        {
            host.Shown += async delegate {
                try
                {
                    if (animate && enabled) host.Animate();
                    await host.LoadApp(root);
                    await Task.Delay(20000);
                    if (!host.IsDisposed && !host.ready) throw new TimeoutException("画面を表示できませんでした。");
                }
                catch (Exception error)
                {
                    if (host.IsDisposed) return;
                    if (host.splash != null) host.splash.Close();
                    MessageBox.Show(host, error.Message, "DIVE の起動エラー");
                    host.exiting = true;
                    host.Close();
                }
            };
            using (var self = Process.GetCurrentProcess())
            using (var all = new EventWaitHandle(false, EventResetMode.AutoReset, UserKey + ".Reveal." + self.Id))
            {
                var single = host.Listen(show, host.Restore);
                var group = host.Listen(all, host.RevealWindows);
                try { Application.Run(host); }
                finally { single.Unregister(null); group.Unregister(null); }
            }
        }
    }
}
