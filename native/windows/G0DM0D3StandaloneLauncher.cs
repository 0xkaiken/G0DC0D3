// G0DM0D3 Zero-SDK Native Windows Desktop Launcher (C# 5 / .NET Framework 4.x stock csc.exe)
// Built automatically when .NET 8 SDK is not installed so `npm run desktop:build:win` produces
// a real native Windows GUI executable (G0DM0D3.exe) on any stock Windows 10/11 machine:
//  - Handles `--provider-keychain <read|write|delete> <account>` via Windows DPAPI (ProtectedData).
//  - Spawns Node.js 22.13+ bound to a Win32 JobObject (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE).
//  - Opens the authenticated loopback session in a dedicated native Edge/Chrome --app window
//    with a Windows system tray NotifyIcon for lifecycle control.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace G0DM0D3Standalone
{
    internal static class Program
    {
        private static readonly Regex ValidAccountRe = new Regex(@"^[0-9a-f]{64}\.[a-z0-9_-]{1,64}$", RegexOptions.Compiled);
        private static readonly Regex AccessUrlRe = new Regex(@"^http://127\.0\.0\.1:\d+/#session=[0-9a-f]{64}$", RegexOptions.Compiled);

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

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateJobObjectW(IntPtr lpJobAttributes, string lpName);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool SetInformationJobObject(IntPtr hJob, int infoType, IntPtr lpJobObjectInfo, uint cbJobObjectInfoLength);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool AssignProcessToJobObject(IntPtr hJob, IntPtr hProcess);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool TerminateJobObject(IntPtr hJob, uint uExitCode);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        [STAThread]
        private static int Main(string[] args)
        {
            if (args.Length >= 3 && args[0] == "--provider-keychain")
            {
                return RunDpapiKeychain(args[1], args[2]);
            }
            if (args.Length >= 1 && (args[0] == "--check" || args[0] == "--version"))
            {
                string runtimeDir = ResolveRuntimeDir();
                string entry = Path.Combine(runtimeDir, "src", "server.mjs");
                if (!File.Exists(entry)) return 2;
                return 0;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var ctx = new LauncherContext())
            {
                if (!ctx.Start()) return 1;
                Application.Run(ctx);
            }
            return 0;
        }

        private static string ResolveDataDir()
        {
            string envDir = Environment.GetEnvironmentVariable("G0D_DATA_DIR");
            if (!string.IsNullOrEmpty(envDir)) return Path.GetFullPath(envDir);
            return Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "G0DM0D3");
        }

        private static string ResolveRuntimeDir()
        {
            string envDir = Environment.GetEnvironmentVariable("G0D_PROJECT_DIR");
            if (!string.IsNullOrEmpty(envDir) && File.Exists(Path.Combine(envDir, "src", "server.mjs")))
                return Path.GetFullPath(envDir);

            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string bundled = Path.Combine(baseDir, "runtime");
            if (File.Exists(Path.Combine(bundled, "src", "server.mjs"))) return bundled;

            var dir = new DirectoryInfo(baseDir);
            for (int i = 0; i < 4 && dir != null; i++)
            {
                if (File.Exists(Path.Combine(dir.FullName, "src", "server.mjs"))) return dir.FullName;
                dir = dir.Parent;
            }
            return bundled;
        }

        private static string ResolveNodeExe(string runtimeDir)
        {
            string envNode = Environment.GetEnvironmentVariable("G0D_NODE_BINARY");
            if (!string.IsNullOrEmpty(envNode) && File.Exists(envNode)) return envNode;
            string bundled = Path.Combine(runtimeDir, "node.exe");
            if (File.Exists(bundled)) return bundled;
            string pf = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
            if (File.Exists(pf)) return pf;
            return "node.exe";
        }

        private static string FindAppBrowser()
        {
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new[]
            {
                Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
                Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(local, "Google", "Chrome", "Application", "chrome.exe"),
                Path.Combine(pf, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
            };
            foreach (string c in candidates)
            {
                if (!string.IsNullOrEmpty(c) && File.Exists(c)) return c;
            }
            return null;
        }

        private static int FindFreeLoopbackPort()
        {
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            int port = ((IPEndPoint)listener.LocalEndpoint).Port;
            listener.Stop();
            return port;
        }

        private static IntPtr CreateKillOnCloseJob()
        {
            IntPtr job = CreateJobObjectW(IntPtr.Zero, null);
            if (job == IntPtr.Zero) return IntPtr.Zero;
            var info = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.BasicLimitInformation.LimitFlags = 0x2000 | 0x1000; // KILL_ON_JOB_CLOSE | SILENT_BREAKAWAY_OK
            int len = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            IntPtr ptr = Marshal.AllocHGlobal(len);
            try
            {
                Marshal.StructureToPtr(info, ptr, false);
                if (!SetInformationJobObject(job, 9, ptr, (uint)len))
                {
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

        private static bool IsReparsePoint(string path)
        {
            try { return (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0; }
            catch { return false; }
        }

        private static void HardenOwnerOnlyDirectory(string dirPath)
        {
            try
            {
                var me = WindowsIdentity.GetCurrent().User;
                var sys = new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
                var ds = Directory.GetAccessControl(dirPath);
                ds.SetAccessRuleProtection(true, false);
                foreach (FileSystemAccessRule r in ds.GetAccessRules(true, false, typeof(SecurityIdentifier)))
                    ds.RemoveAccessRuleSpecific(r);
                ds.AddAccessRule(new FileSystemAccessRule(me, FileSystemRights.FullControl,
                    InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
                ds.AddAccessRule(new FileSystemAccessRule(sys, FileSystemRights.FullControl,
                    InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
                Directory.SetAccessControl(dirPath, ds);
            }
            catch { }
        }

        private static void HardenOwnerOnlyFile(string filePath)
        {
            try
            {
                var me = WindowsIdentity.GetCurrent().User;
                var sys = new SecurityIdentifier(WellKnownSidType.LocalSystemSid, null);
                var fs = File.GetAccessControl(filePath);
                fs.SetAccessRuleProtection(true, false);
                foreach (FileSystemAccessRule r in fs.GetAccessRules(true, false, typeof(SecurityIdentifier)))
                    fs.RemoveAccessRuleSpecific(r);
                fs.AddAccessRule(new FileSystemAccessRule(me, FileSystemRights.FullControl, AccessControlType.Allow));
                fs.AddAccessRule(new FileSystemAccessRule(sys, FileSystemRights.FullControl, AccessControlType.Allow));
                File.SetAccessControl(filePath, fs);
            }
            catch { }
        }

        private static int RunDpapiKeychain(string operation, string account)
        {
            try
            {
                if (!ValidAccountRe.IsMatch(account)) return 2;
                string vaultDir = Path.Combine(ResolveDataDir(), ".vault");
                if (Directory.Exists(vaultDir) && IsReparsePoint(vaultDir)) return 1;
                if (!Directory.Exists(vaultDir)) Directory.CreateDirectory(vaultDir);
                HardenOwnerOnlyDirectory(vaultDir);

                string recordPath = Path.Combine(vaultDir, account + ".dpapi");
                if (File.Exists(recordPath) && IsReparsePoint(recordPath)) return 1;
                byte[] entropy = Encoding.UTF8.GetBytes("local.g0dc0d3.dpapi.v1:" + account);

                if (operation == "read")
                {
                    if (!File.Exists(recordPath)) return 0;
                    byte[] encrypted = File.ReadAllBytes(recordPath);
                    if (encrypted.Length == 0 || encrypted.Length > 65536) return 1;
                    byte[] plain = ProtectedData.Unprotect(encrypted, entropy, DataProtectionScope.CurrentUser);
                    if (plain.Length > 16384) return 1;
                    using (var stdout = Console.OpenStandardOutput())
                    {
                        stdout.Write(plain, 0, plain.Length);
                        stdout.Flush();
                    }
                    return 0;
                }
                if (operation == "write")
                {
                    var ms = new MemoryStream();
                    using (var stdin = Console.OpenStandardInput())
                    {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = stdin.Read(buf, 0, buf.Length)) > 0)
                        {
                            ms.Write(buf, 0, n);
                            if (ms.Length > 16384) return 2;
                        }
                    }
                    byte[] plain = ms.ToArray();
                    if (plain.Length == 0 || plain.Length > 16384) return 2;
                    byte[] encrypted = ProtectedData.Protect(plain, entropy, DataProtectionScope.CurrentUser);
                    string tmpPath = Path.Combine(vaultDir, ".tmp-" + Guid.NewGuid().ToString("N"));
                    try
                    {
                        using (var fs = new FileStream(tmpPath, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                        {
                            fs.Write(encrypted, 0, encrypted.Length);
                            fs.Flush(true);
                        }
                        HardenOwnerOnlyFile(tmpPath);
                        if (File.Exists(recordPath))
                        {
                            if (IsReparsePoint(recordPath)) return 1;
                            File.Replace(tmpPath, recordPath, null, true);
                        }
                        else
                        {
                            File.Move(tmpPath, recordPath);
                        }
                        return 0;
                    }
                    finally
                    {
                        try { if (File.Exists(tmpPath)) File.Delete(tmpPath); } catch { }
                    }
                }
                if (operation == "delete")
                {
                    if (File.Exists(recordPath))
                    {
                        if (IsReparsePoint(recordPath)) return 1;
                        File.Delete(recordPath);
                    }
                    return 0;
                }
                return 2;
            }
            catch
            {
                return 1;
            }
        }

        private sealed class LauncherContext : ApplicationContext
        {
            private readonly NotifyIcon _tray = new NotifyIcon();
            private IntPtr _job = IntPtr.Zero;
            private Process _runtime;
            private Process _browser;
            private string _accessUrl;
            private string _origin;
            private string _dataDir;
            private bool _shuttingDown;

            public bool Start()
            {
                _dataDir = ResolveDataDir();
                Directory.CreateDirectory(_dataDir);

                string runtimeDir = ResolveRuntimeDir();
                string entry = Path.Combine(runtimeDir, "src", "server.mjs");
                if (!File.Exists(entry))
                {
                    ReportError("Could not find G0DM0D3 runtime entry: " + entry);
                    return false;
                }
                string nodeExe = ResolveNodeExe(runtimeDir);
                string selfExe = Process.GetCurrentProcess().MainModule.FileName;

                int port;
                string envPort = Environment.GetEnvironmentVariable("G0D_PORT");
                if (!int.TryParse(envPort, out port) || port < 1 || port > 65535)
                {
                    port = FindFreeLoopbackPort();
                }
                _origin = "http://127.0.0.1:" + port;

                var psi = new ProcessStartInfo
                {
                    FileName = nodeExe,
                    Arguments = "\"" + entry + "\" --exit-on-stdin-eof --native-keychain \"" + selfExe + "\"",
                    WorkingDirectory = runtimeDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardInput = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                };
                psi.EnvironmentVariables.Remove("NODE_OPTIONS");
                psi.EnvironmentVariables.Remove("NODE_PATH");
                psi.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
                psi.EnvironmentVariables["G0D_HOST"] = "127.0.0.1";
                psi.EnvironmentVariables["G0D_PORT"] = port.ToString();
                psi.EnvironmentVariables["G0D_DATA_DIR"] = _dataDir;
                psi.EnvironmentVariables["G0D_NATIVE_PID"] = Process.GetCurrentProcess().Id.ToString();
                psi.EnvironmentVariables["G0D_APP_BUNDLE"] = Path.GetDirectoryName(selfExe) ?? AppDomain.CurrentDomain.BaseDirectory;
                psi.EnvironmentVariables["DO_NOT_TRACK"] = "1";
                psi.EnvironmentVariables["OTEL_SDK_DISABLED"] = "true";
                psi.EnvironmentVariables["DISABLE_TELEMETRY"] = "1";

                _job = CreateKillOnCloseJob();
                _runtime = Process.Start(psi);
                if (_runtime == null)
                {
                    ReportError("Failed to launch Node.js runtime.");
                    return false;
                }
                if (_job != IntPtr.Zero && !AssignProcessToJobObject(_job, _runtime.Handle))
                {
                    CloseHandle(_job);
                    _job = IntPtr.Zero;
                }

                // Drain stderr in background so pipe never blocks
                var errThread = new Thread(() =>
                {
                    try { while (_runtime.StandardError.ReadLine() != null) { } } catch { }
                }) { IsBackground = true };
                errThread.Start();

                _accessUrl = ReadAccessUrl(_runtime, _origin, 20000);
                if (string.IsNullOrEmpty(_accessUrl) || !WaitForHealth(_origin + "/api/health", 15000))
                {
                    Shutdown();
                    ReportError("Timed out waiting for G0DM0D3 local runtime at " + _origin + ".");
                    return false;
                }

                string smokeReport = Environment.GetEnvironmentVariable("G0D_NATIVE_SMOKE_REPORT");
                if (!string.IsNullOrEmpty(smokeReport))
                {
                    File.WriteAllText(smokeReport, "{\"connected\":true,\"platform\":\"win32\",\"launcher\":\"standalone\",\"origin\":\"" + _origin + "\"}");
                    Shutdown();
                    return false;
                }

                SetupTray();
                LaunchAppWindow();

                // Monitor runtime exit so tray never hangs if server quits
                var watchRuntime = new Thread(() =>
                {
                    try { _runtime.WaitForExit(); } catch { }
                    if (!_shuttingDown)
                    {
                        try { _tray.Visible = false; } catch { }
                        Application.Exit();
                    }
                }) { IsBackground = true };
                watchRuntime.Start();

                return true;
            }

            private void SetupTray()
            {
                var menu = new ContextMenuStrip();
                menu.Items.Add("Open G0DM0D3 Workspace", null, (s, e) => LaunchAppWindow());
                menu.Items.Add("Open in Default Browser", null, (s, e) =>
                {
                    try { Process.Start(new ProcessStartInfo(_accessUrl) { UseShellExecute = true }); } catch { }
                });
                menu.Items.Add("Open Data Folder", null, (s, e) =>
                {
                    try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + _dataDir + "\"") { UseShellExecute = true }); } catch { }
                });
                menu.Items.Add(new ToolStripSeparator());
                menu.Items.Add("Quit G0DM0D3", null, (s, e) =>
                {
                    Shutdown();
                    ExitThread();
                });

                _tray.Icon = SystemIcons.Application;
                _tray.Text = "G0DM0D3 (" + _origin + ")";
                _tray.ContextMenuStrip = menu;
                _tray.DoubleClick += (s, e) => LaunchAppWindow();
                _tray.Visible = true;
            }

            private void LaunchAppWindow()
            {
                string browser = FindAppBrowser();
                if (!string.IsNullOrEmpty(browser))
                {
                    string profileDir = Path.Combine(_dataDir, "desktop-profile");
                    Directory.CreateDirectory(profileDir);
                    var bPsi = new ProcessStartInfo
                    {
                        FileName = browser,
                        Arguments = "--app=\"" + _accessUrl + "\" --user-data-dir=\"" + profileDir + "\" --window-size=1360,880 --no-first-run --disable-sync",
                        UseShellExecute = false,
                    };
                    _browser = Process.Start(bPsi);
                    if (_browser != null)
                    {
                        var watchBrowser = new Thread(() =>
                        {
                            try { _browser.WaitForExit(); } catch { }
                        }) { IsBackground = true };
                        watchBrowser.Start();
                        return;
                    }
                }
                try { Process.Start(new ProcessStartInfo(_accessUrl) { UseShellExecute = true }); } catch { }
            }

            private static string ReadAccessUrl(Process runtime, string expectedOrigin, int timeoutMs)
            {
                string found = null;
                var done = new ManualResetEvent(false);
                var t = new Thread(() =>
                {
                    try
                    {
                        string line;
                        while ((line = runtime.StandardOutput.ReadLine()) != null)
                        {
                            string trimmed = line.Trim();
                            if (found == null && AccessUrlRe.IsMatch(trimmed) &&
                                trimmed.StartsWith(expectedOrigin + "/#session=", StringComparison.OrdinalIgnoreCase))
                            {
                                found = trimmed;
                                done.Set();
                            }
                        }
                    }
                    catch { }
                    finally { try { done.Set(); } catch { } }
                }) { IsBackground = true };
                t.Start();
                done.WaitOne(timeoutMs);
                return found;
            }

            private static bool WaitForHealth(string url, int timeoutMs)
            {
                var sw = Stopwatch.StartNew();
                while (sw.ElapsedMilliseconds < timeoutMs)
                {
                    try
                    {
                        var req = (HttpWebRequest)WebRequest.Create(url);
                        req.Timeout = 1000;
                        req.ReadWriteTimeout = 1000;
                        using (var resp = (HttpWebResponse)req.GetResponse())
                        {
                            if ((int)resp.StatusCode == 200) return true;
                        }
                    }
                    catch { }
                    Thread.Sleep(150);
                }
                return false;
            }

            private static void ReportError(string message)
            {
                string smokeReport = Environment.GetEnvironmentVariable("G0D_NATIVE_SMOKE_REPORT");
                if (!string.IsNullOrEmpty(smokeReport))
                {
                    try { File.WriteAllText(smokeReport, "{\"connected\":false,\"platform\":\"win32\",\"error\":\"" + message.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"}"); } catch { }
                    return;
                }
                MessageBox.Show(message, "G0DM0D3", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }

            private void Shutdown()
            {
                if (_shuttingDown) return;
                _shuttingDown = true;
                try { _tray.Visible = false; } catch { }
                try { if (_runtime != null) _runtime.StandardInput.Close(); } catch { }
                try
                {
                    if (_runtime != null && !_runtime.HasExited)
                    {
                        if (!_runtime.WaitForExit(1500)) _runtime.Kill();
                    }
                }
                catch { }
                if (_job != IntPtr.Zero)
                {
                    try { TerminateJobObject(_job, 0); } catch { }
                    CloseHandle(_job);
                    _job = IntPtr.Zero;
                }
            }

            protected override void Dispose(bool disposing)
            {
                if (disposing)
                {
                    Shutdown();
                    try { _tray.Dispose(); } catch { }
                }
                base.Dispose(disposing);
            }
        }
    }
}
