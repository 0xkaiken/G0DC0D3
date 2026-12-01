using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace G0DM0D3;

/// <summary>
/// Native Windows desktop wrapper for G0DM0D3:
/// - Launches the bundled Node.js 22 runtime on an ephemeral 127.0.0.1 loopback port.
/// - Attaches the runtime child process to a Win32 JobObject with JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
///   so closing or terminating the window never leaves orphaned Node processes behind.
/// - Hosts the UI inside WebView2 locked strictly to the local loopback origin.
/// </summary>
internal static class Program
{
    [STAThread]
    private static void Main()
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
    }
}

internal sealed class MainForm : Form
{
    private readonly WebView2 _webView = new() { Dock = DockStyle.Fill };
    private readonly int _port = FindFreeLoopbackPort();
    private readonly IntPtr _jobHandle;
    private Process? _runtime;

    public MainForm()
    {
        Text = "G0DM0D3";
        Width = 1280;
        Height = 840;
        MinimumSize = new Size(860, 680);
        BackColor = Color.FromArgb(18, 19, 18);
        Controls.Add(_webView);

        _jobHandle = CreateKillOnCloseJob();
        Load += async (_, _) => await BootAsync();
        FormClosing += (_, _) => ShutdownRuntime();
    }

    private async Task BootAsync()
    {
        var baseDir = AppContext.BaseDirectory;
        var runtimeDir = Path.Combine(baseDir, "runtime");
        var nodeExe = File.Exists(Path.Combine(runtimeDir, "node.exe"))
            ? Path.Combine(runtimeDir, "node.exe")
            : "node.exe";
        var entry = Path.Combine(runtimeDir, "src", "server.mjs");
        var dataDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "G0DM0D3"
        );
        Directory.CreateDirectory(dataDir);

        var psi = new ProcessStartInfo
        {
            FileName = nodeExe,
            Arguments = $"\"{entry}\" --exit-on-stdin-eof",
            WorkingDirectory = runtimeDir,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        psi.Environment["G0D_HOST"] = "127.0.0.1";
        psi.Environment["G0D_PORT"] = _port.ToString();
        psi.Environment["G0D_DATA_DIR"] = dataDir;
        psi.Environment["DO_NOT_TRACK"] = "1";
        psi.Environment["OTEL_SDK_DISABLED"] = "true";
        psi.Environment["DISABLE_TELEMETRY"] = "1";

        _runtime = Process.Start(psi) ?? throw new InvalidOperationException("Failed to start G0DM0D3 runtime.");
        if (_jobHandle != IntPtr.Zero)
        {
            if (!AssignProcessToJobObject(_jobHandle, _runtime.Handle))
            {
                var err = Marshal.GetLastWin32Error();
                Console.Error.WriteLine($"[G0DM0D3] Warning: AssignProcessToJobObject failed (Win32 error {err}); falling back to explicit process tree shutdown.");
                CloseHandle(_jobHandle);
                _jobHandle = IntPtr.Zero;
            }
        }

        // Drain stderr in the background so the runtime process never blocks on a full pipe buffer.
        _ = Task.Run(async () =>
        {
            try
            {
                while (await _runtime.StandardError.ReadLineAsync() is not null) { }
            }
            catch { }
        });

        var origin = $"http://127.0.0.1:{_port}";
        // Consume the server-issued #session=<64-hex> access URL published on stdout.
        var accessUrl = await ReadAccessUrlAsync(_runtime, origin, TimeSpan.FromSeconds(15));
        await WaitForHealthAsync($"{origin}/api/health");

        var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(dataDir, "webview2"));
        await _webView.EnsureCoreWebView2Async(env);
        _webView.CoreWebView2.Settings.AreDevToolsEnabled = false;
        _webView.CoreWebView2.NavigationStarting += (_, e) =>
        {
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var uri) &&
                !uri.GetLeftPart(UriPartial.Authority).Equals(origin, StringComparison.OrdinalIgnoreCase))
            {
                e.Cancel = true;
                if (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)
                {
                    Process.Start(new ProcessStartInfo(e.Uri) { UseShellExecute = true });
                }
            }
        };
        _webView.CoreWebView2.Navigate(accessUrl);
    }

    private static async Task<string> ReadAccessUrlAsync(Process runtime, string expectedOrigin, TimeSpan timeout)
    {
        var tcs = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
        var pattern = new Regex(@"^http://127\.0\.0\.1:\d+/#session=[0-9a-f]{64}$", RegexOptions.Compiled);

        _ = Task.Run(async () =>
        {
            try
            {
                while (await runtime.StandardOutput.ReadLineAsync() is { } line)
                {
                    var trimmed = line.Trim();
                    if (!tcs.Task.IsCompleted &&
                        pattern.IsMatch(trimmed) &&
                        trimmed.StartsWith(expectedOrigin + "/#session=", StringComparison.OrdinalIgnoreCase))
                    {
                        tcs.TrySetResult(trimmed);
                    }
                }
                if (!tcs.Task.IsCompleted)
                {
                    tcs.TrySetException(new InvalidOperationException("G0DM0D3 runtime exited before publishing a session access URL."));
                }
            }
            catch (Exception ex)
            {
                tcs.TrySetException(ex);
            }
        });

        using var cts = new CancellationTokenSource(timeout);
        using var reg = cts.Token.Register(() =>
            tcs.TrySetException(new TimeoutException("Timed out waiting for G0DM0D3 runtime session access URL.")));
        return await tcs.Task;
    }

    private static async Task WaitForHealthAsync(string url)
    {
        using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(1) };
        var deadline = DateTime.UtcNow.AddSeconds(15);
        while (DateTime.UtcNow < deadline)
        {
            try
            {
                using var resp = await client.GetAsync(url);
                if (resp.IsSuccessStatusCode) return;
            }
            catch { }
            await Task.Delay(150);
        }
        throw new TimeoutException("Timed out waiting for G0DM0D3 local runtime.");
    }

    private void ShutdownRuntime()
    {
        try { _runtime?.StandardInput.Close(); } catch { }
        try
        {
            if (_runtime is { HasExited: false })
            {
                if (!_runtime.WaitForExit(1500)) _runtime.Kill(entireProcessTree: true);
            }
        }
        catch { }
        if (_jobHandle != IntPtr.Zero) CloseHandle(_jobHandle);
    }

    private static int FindFreeLoopbackPort()
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private static IntPtr CreateKillOnCloseJob()
    {
        var job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero)
        {
            Console.Error.WriteLine($"[G0DM0D3] Warning: CreateJobObject failed (Win32 error {Marshal.GetLastWin32Error()}).");
            return IntPtr.Zero;
        }
        var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION
        {
            BasicLimitInformation = new JOBOBJECT_BASIC_LIMIT_INFORMATION
            {
                LimitFlags = 0x2000 // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            }
        };
        var len = Marshal.SizeOf<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>();
        var ptr = Marshal.AllocHGlobal(len);
        try
        {
            Marshal.StructureToPtr(info, ptr, false);
            if (!SetInformationJobObject(job, 9, ptr, (uint)len))
            {
                Console.Error.WriteLine($"[G0DM0D3] Warning: SetInformationJobObject failed (Win32 error {Marshal.GetLastWin32Error()}).");
                CloseHandle(job);
                return IntPtr.Zero;
            }
        }
        finally
        {
            Marshal.FreeHGlobal(ptr);
        }
        return job;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr lpJobAttributes, string? lpName);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [StructLayout(LayoutKind.Sequential)]
    private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IO_COUNTERS
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }
}
