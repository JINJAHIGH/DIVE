using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

// 1画面につき1本の専用パイプ。結果はディスクやローカルHTTPサーバーを経由しない。
internal sealed class Backend : IDisposable
{
    readonly NamedPipeServerStream pipe;
    readonly Process process;
    readonly EventWaitHandle cancel;
    internal void Cancel() { cancel.Set(); }
    readonly SemaphoreSlim gate = new SemaphoreSlim(1);
    StreamReader reader;
    StreamWriter writer;
    public bool Busy { get { return gate.CurrentCount == 0; } }

    internal Backend(string path)
    {
        var name = "DIVE-" + Guid.NewGuid().ToString("N");
        cancel = new EventWaitHandle(false, EventResetMode.ManualReset, name + "-Cancel");
        var acl = new PipeSecurity();
        acl.SetAccessRuleProtection(true, false);
        acl.AddAccessRule(new PipeAccessRule(WindowsIdentity.GetCurrent().User,
            PipeAccessRights.ReadWrite, AccessControlType.Allow));
        pipe = new NamedPipeServerStream(name, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
            PipeOptions.Asynchronous, 65536, 65536, acl);
        var start = new ProcessStartInfo(path, "--backend " + name) {
            UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetDirectoryName(path)
        };
        start.EnvironmentVariables["DIVE_LAUNCHER_PATH"] = System.Windows.Forms.Application.ExecutablePath;
        start.EnvironmentVariables["PYINSTALLER_RESET_ENVIRONMENT"] = "1";
        process = Process.Start(start);
    }

    internal async Task<string> Connect()
    {
        var connection = pipe.WaitForConnectionAsync();
        var exited = new TaskCompletionSource<bool>();
        process.Exited += delegate { exited.TrySetResult(true); };
        process.EnableRaisingEvents = true;
        if (await Task.WhenAny(connection, exited.Task, Task.Delay(60000)) != connection)
            throw new TimeoutException("本体に接続できません。配布先と本体の版を確認してください。");
        await connection;
        reader = new StreamReader(pipe, new UTF8Encoding(false), false, 65536, true);
        writer = new StreamWriter(pipe, new UTF8Encoding(false), 65536, true) { AutoFlush = true };
        return await Call("{\"op\":\"document\"}", null);
    }

    internal async Task<string> Call(string request, Action<string> progress)
    {
        await gate.WaitAsync();
        try
        {
            cancel.Reset();
            await writer.WriteLineAsync(request);
            while (true)
            {
                var line = await reader.ReadLineAsync();
                if (line == null) throw new IOException("処理プロセスとの接続が終了しました。");
                if (!line.StartsWith("+")) return line;
                if (progress != null) progress(line.Substring(1));
            }
        }
        finally { gate.Release(); }
    }

    public void Dispose()
    {
        pipe.Dispose();
        cancel.Dispose();
        process.Dispose();
    }
}
