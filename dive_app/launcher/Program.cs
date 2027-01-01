using System;
using System.IO;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Windows.Forms;

[assembly: AssemblyTitle("DIVE.exe")]
[assembly: AssemblyProduct("DIVE")]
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
                OpeningAnimation.Play(null, once: HasOption(args, "--once"));
                return 0;
            }

            AppDomain.CurrentDomain.AssemblyResolve += ResolveWebView;
            OpeningAnimation.Initialize();
            HostWindow.Run(BackendPath(), !HasOption(args, "--no-animation"));
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show("DIVEを起動できませんでした。\n" + error.Message,
                "DIVE", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    static bool HasOption(string[] args, string option)
    {
        return Array.Exists(args, arg => string.Equals(arg, option, StringComparison.OrdinalIgnoreCase));
    }

    static Assembly ResolveWebView(object sender, ResolveEventArgs args)
    {
        string name = new AssemblyName(args.Name).Name;
        if (name != "Microsoft.Web.WebView2.Core" && name != "Microsoft.Web.WebView2.WinForms") return null;
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name + ".dll"))
        using (var reader = new BinaryReader(stream))
            return Assembly.Load(reader.ReadBytes((int)stream.Length));
    }

    static string BackendPath()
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
            path = Path.Combine(directory.Parent.FullName, "DIVE.exe");
            if (!File.Exists(path))
                throw new FileNotFoundException("親フォルダに本体 DIVE.exe が必要です。\n" + path);
        }
        else path = LatestRelease(folder);
        return path;
    }

    static string LatestRelease(string folder)
    {
        var pattern = new Regex(@"\ADIVE_v([0-9]+\.[0-9]+\.[0-9]+)\.exe\z",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        Version highest = null;
        string latest = null;
        foreach (var file in new DirectoryInfo(folder).EnumerateFiles("DIVE_v*.exe"))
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
            throw new FileNotFoundException("リリース先に DIVE_vX.Y.Z.exe が見つかりません。\n" + folder);
        return latest;
    }
}
