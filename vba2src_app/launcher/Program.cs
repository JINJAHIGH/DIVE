using System;
using System.Diagnostics;
using System.IO;
using System.IO.MemoryMappedFiles;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("VBA2SRC Launcher")]
[assembly: AssemblyProduct("VBA2SRC")]
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        try
        {
            if (HasOption(args, "--preview"))
            {
                OpeningAnimation.Play(null);
                return 0;
            }

            bool update = HasOption(args, "--after-update");
            if (HasOption(args, "--no-animation"))
            {
                using (StartApp(update, null)) return 0;
            }
            return Launch(update);
        }
        catch (Exception error)
        {
            MessageBox.Show("VBA2SRCを起動できませんでした。\n" + error.Message,
                "VBA2SRC", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static bool HasOption(string[] args, string option)
    {
        return Array.Exists(args, arg => string.Equals(arg, option, StringComparison.OrdinalIgnoreCase));
    }

    static int Launch(bool update)
    {
        string name = @"Local\VBA2SRC-Ready-" + Guid.NewGuid().ToString("N");
        using (var ready = new EventWaitHandle(false, EventResetMode.ManualReset, name))
        {
            // 共有先の検索やウイルス対策ソフトの検査で起動が遅れても描画を止めない。
            var launch = Task.Run(() => StartApp(update, name));
            try
            {
                using (var shared = MemoryMappedFile.CreateNew(name + "-Window", 16))
                using (var handles = shared.CreateViewAccessor())
                    OpeningAnimation.Play(() => ready.WaitOne(0) ||
                        (launch.IsCompleted && (launch.IsFaulted || launch.Result.HasExited)), handles);
            }
            catch (Exception error)
            {
                // 演出だけが失敗しても、起動をやり直して二重起動しない。
                Debug.WriteLine(error);
            }

            // Escで先に閉じた場合も起動要求を完了させる。常駐中の本体の終了は待たない。
            using (var app = launch.GetAwaiter().GetResult())
            {
                if (!ready.WaitOne(0) && app.HasExited && app.ExitCode != 0)
                    throw new InvalidOperationException("本体が起動中に終了しました。終了コード " + app.ExitCode);
            }
        }
        return 0;
    }

    static Process StartApp(bool update, string eventName)
    {
        string folder;
        using (var reader = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("release.txt")))
            folder = reader.ReadToEnd();
        string path;
        if (folder.Length == 0)
        {
            var directory = new DirectoryInfo(AppDomain.CurrentDomain.BaseDirectory);
            if (directory.Parent == null || !directory.Name.Equals("launcher", StringComparison.OrdinalIgnoreCase))
                throw new DirectoryNotFoundException("開発用ランチャーは本体のあるフォルダ内の launcher に置いてください。");
            path = Path.Combine(directory.Parent.FullName, "VBA2SRC.exe");
            if (!File.Exists(path))
                throw new FileNotFoundException("親フォルダに本体 VBA2SRC.exe が必要です。\n" + path);
        }
        else path = LatestRelease(folder);
        var start = new ProcessStartInfo(path, update ? "--after-update" : "") {
            WorkingDirectory = Path.GetDirectoryName(path),
            UseShellExecute = false
        };
        // 再起動やスタートアップ登録で同じ場所を使う。
        start.EnvironmentVariables["VBA2SRC_LAUNCHER_PATH"] = Application.ExecutablePath;
        if (eventName != null) start.EnvironmentVariables["VBA2SRC_READY_EVENT"] = eventName;
        return Process.Start(start);
    }

    static string LatestRelease(string folder)
    {
        var pattern = new Regex(@"\AVBA2SRC_v([0-9]+\.[0-9]+\.[0-9]+)\.exe\z",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        Version highest = null;
        string latest = null;
        foreach (var file in new DirectoryInfo(folder).EnumerateFiles("VBA2SRC_v*.exe"))
        {
            if ((file.Attributes & FileAttributes.ReparsePoint) != 0) continue;
            var match = pattern.Match(file.Name);
            Version version;
            if (!match.Success || !Version.TryParse(match.Groups[1].Value, out version)) continue;
            if (highest != null && version <= highest) continue;
            highest = version;
            latest = file.FullName;
        }
        if (latest == null)
            throw new FileNotFoundException("リリース先に VBA2SRC_vX.Y.Z.exe が見つかりません。\n" + folder);
        return latest;
    }
}
