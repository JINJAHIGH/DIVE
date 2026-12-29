using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("VBA2SRC.exe")]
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
            HostWindow.Run(name => StartApp(update, name), !HasOption(args, "--no-animation"));
            return 0;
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
        start.EnvironmentVariables["VBA2SRC_READY_EVENT"] = eventName;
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
