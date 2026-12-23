// Network Monitor's eyes. Reads what this PC's network is doing and writes it out as lines
// of JSON for server.mjs. It needs no special permission, changes nothing, and can't see
// inside your traffic. Built by build.mjs with the compiler that comes with Windows.
//
// It also answers a few orders on its input:
//   trace <id> <address>   the stops between here and an address
//   file <id> <path>       who made a program, and whether its signature is intact
//   facts <id>             settings that matter for safety and speed
//   look <id>              asks every address on this network to answer once
//   pace <seconds>         how often to read; slower while no window is open
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Management;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using Windows.Networking.Connectivity;

[assembly: AssemblyTitle("Network Monitor eyes")]

static class Eyes
{
    const string FAR = "1.1.1.1"; // Cloudflare's public address: it answers everywhere, quickly
    static readonly object gate = new object();
    static void Say(string json) { lock (gate) { Console.Out.Write(json + "\n"); Console.Out.Flush(); } }
    static string S(string s)
    {
        if (s == null) return "null";
        var b = new StringBuilder("\"");
        foreach (char c in s) { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); }
        return b.Append('"').ToString();
    }
    static string N(double v) { return v.ToString("0.##", CultureInfo.InvariantCulture); }
    static string B(bool v) { return v ? "true" : "false"; }
    static string List(IEnumerable<string> l) { return "[" + String.Join(",", l) + "]"; }

    // ---- The connection this PC uses -------------------------------------------------
    static NetworkInterface card;
    static IPAddress router;
    static long lastIn = -1, lastOut, lastSent, lastResent;
    static Stopwatch since = Stopwatch.StartNew();

    static void PickCard()
    {
        NetworkInterface best = null; IPAddress gate = null;
        foreach (var n in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
            var g = n.GetIPProperties().GatewayAddresses.Select(x => x.Address).FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !a.Equals(IPAddress.Any));
            if (g == null) continue;
            if (best == null || (n.NetworkInterfaceType == NetworkInterfaceType.Ethernet && best.NetworkInterfaceType != NetworkInterfaceType.Ethernet)) { best = n; gate = g; }
        }
        if (best == null || card == null || best.Id != card.Id) lastIn = -1;
        card = best; router = gate;
    }

    static void SayCard()
    {
        PickCard();
        if (card == null) { Say("{\"t\":\"net\",\"up\":false}"); return; }
        var p = card.GetIPProperties();
        var mine = p.UnicastAddresses.FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork);
        int bars = -1; string lockKind = "";
        try
        {
            var profile = NetworkInformation.GetInternetConnectionProfile();
            if (profile != null) { if (profile.IsWlanConnectionProfile) { byte? b = profile.GetSignalBars(); if (b.HasValue) bars = b.Value; } lockKind = profile.NetworkSecuritySettings.NetworkAuthenticationType.ToString(); }
        }
        catch (Exception) { }
        Say("{\"t\":\"net\",\"up\":true,\"wifi\":" + B(card.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) + ",\"device\":" + S(card.Description) + ",\"speed\":" + card.Speed +
            ",\"ip\":" + S(mine == null ? "" : mine.Address.ToString()) + ",\"mask\":" + S(mine == null ? "" : mine.IPv4Mask.ToString()) + ",\"router\":" + S(router.ToString()) +
            ",\"dns\":" + List(p.DnsAddresses.Where(a => a.AddressFamily == AddressFamily.InterNetwork || !a.IsIPv6SiteLocal).Select(a => S(a.ToString()))) +
            ",\"ipv6\":" + B(p.UnicastAddresses.Any(a => a.Address.AddressFamily == AddressFamily.InterNetworkV6 && !a.Address.IsIPv6LinkLocal) && p.GatewayAddresses.Any(g => g.Address.AddressFamily == AddressFamily.InterNetworkV6)) +
            ",\"bars\":" + bars + ",\"lock\":" + S(lockKind) + ",\"vpn\":" + B(NetworkInterface.GetAllNetworkInterfaces().Any(n => n.OperationalStatus == OperationalStatus.Up && (n.NetworkInterfaceType == NetworkInterfaceType.Ppp || n.NetworkInterfaceType == NetworkInterfaceType.Tunnel) && n.GetIPProperties().UnicastAddresses.Any(a => a.Address.AddressFamily == AddressFamily.InterNetwork))) + "}");
    }

    static void SayTraffic()
    {
        if (card == null) return;
        var s = card.GetIPStatistics(); var all = IPGlobalProperties.GetIPGlobalProperties(); var a = all.GetTcpIPv4Statistics(); var b = all.GetTcpIPv6Statistics();
        long sent = a.SegmentsSent + b.SegmentsSent, resent = a.SegmentsResent + b.SegmentsResent; double secs = Math.Max(.2, since.Elapsed.TotalSeconds); since.Restart();
        if (lastIn >= 0) Say("{\"t\":\"traffic\",\"down\":" + N(Math.Max(0, s.BytesReceived - lastIn) / secs) + ",\"up\":" + N(Math.Max(0, s.BytesSent - lastOut) / secs) + ",\"sent\":" + Math.Max(0, sent - lastSent) + ",\"resent\":" + Math.Max(0, resent - lastResent) + ",\"bad\":" + (s.IncomingPacketsWithErrors + s.OutgoingPacketsWithErrors) + ",\"dropped\":" + (s.IncomingPacketsDiscarded + s.OutgoingPacketsDiscarded) + "}");
        lastIn = s.BytesReceived; lastOut = s.BytesSent; lastSent = sent; lastResent = resent;
    }

    // ---- Delay and lost packets ------------------------------------------------------
    // Three stretches are timed once a second: to the router, to the provider's first stop,
    // and to a well-known address on the internet. Where the trouble starts is where it is.
    static int providerStop;
    static volatile int pace = 1;
    static readonly byte[] load = Encoding.ASCII.GetBytes("Network Monitor: is anybody there");

    static async Task<Tuple<IPStatus, IPAddress, double>> Ask(string to, int stops, int wait)
    {
        using (var p = new Ping())
        {
            var w = Stopwatch.StartNew();
            try { var r = await p.SendPingAsync(to, wait, load, new PingOptions(stops, true)); return Tuple.Create(r.Status, r.Status == IPStatus.TimedOut ? null : r.Address, w.Elapsed.TotalMilliseconds); }
            catch (Exception) { return Tuple.Create(IPStatus.Unknown, (IPAddress)null, 0.0); }
        }
    }
    static async void Time(string who, string to, int stops)
    {
        var r = await Ask(to, stops, 950);
        bool ok = r.Item1 == IPStatus.Success || (stops < 64 && r.Item1 == IPStatus.TtlExpired);
        Say("{\"t\":\"ping\",\"who\":\"" + who + "\",\"ms\":" + (ok ? N(r.Item3) : "null") + "}");
    }
    static bool Private(IPAddress a)
    {
        var b = a.GetAddressBytes(); if (b.Length != 4) return a.IsIPv6LinkLocal || a.IsIPv6SiteLocal || (b[0] & 0xFE) == 0xFC;
        return b[0] == 10 || b[0] == 127 || (b[0] == 172 && b[1] >= 16 && b[1] < 32) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254);
    }
    static async Task FindProvider()
    {
        for (int stop = 2; stop <= 6; stop++) for (int go = 0; go < 2; go++)
        {
            var r = await Ask(FAR, stop, 900);
            if (r.Item1 == IPStatus.TtlExpired && r.Item2 != null && !Private(r.Item2)) { providerStop = stop; Say("{\"t\":\"provider\",\"stop\":" + stop + ",\"ip\":" + S(r.Item2.ToString()) + "}"); return; }
        }
        providerStop = 0; Say("{\"t\":\"provider\",\"stop\":0,\"ip\":\"\"}");
    }
    static async void Trace(string id, string to)
    {
        IPAddress a; if (!IPAddress.TryParse(to, out a)) { Say("{\"t\":\"done\",\"id\":" + S(id) + "}"); return; }
        int last = 30;
        for (int from = 1; from <= 30 && last == 30; from += 6)
        {
            var asks = Enumerable.Range(from, 6).Select(async stop =>
            {
                Tuple<IPStatus, IPAddress, double> best = null;
                for (int go = 0; go < 3; go++) { var r = await Ask(to, stop, 900); if (r.Item2 != null && (best == null || best.Item2 == null || r.Item3 < best.Item3)) best = r; else if (best == null) best = r; if (r.Item2 == null && go == 1) break; }
                return Tuple.Create(stop, best);
            }).ToArray();
            foreach (var one in asks)
            {
                var r = await one; if (r.Item1 > last) continue; bool here = r.Item2.Item1 == IPStatus.Success; if (here) last = r.Item1;
                Say("{\"t\":\"stop\",\"id\":" + S(id) + ",\"n\":" + r.Item1 + ",\"ip\":" + S(r.Item2.Item2 == null ? "" : r.Item2.Item2.ToString()) + ",\"ms\":" + (r.Item2.Item2 == null ? "null" : N(r.Item2.Item3)) + ",\"here\":" + B(here) + "}");
            }
        }
        Say("{\"t\":\"done\",\"id\":" + S(id) + ",\"reached\":" + B(last < 30) + "}");
    }

    // ---- Who is talking to whom ------------------------------------------------------
    [DllImport("iphlpapi.dll")] static extern uint GetExtendedTcpTable(IntPtr table, ref int size, bool sort, int family, int tableClass, uint reserved);
    // Asks Windows for a program's path by its number. Works for other people's and Windows' own programs too.
    [StructLayout(LayoutKind.Sequential)] struct ImageName { public IntPtr pid; public ushort length, most; public IntPtr text; }
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int what, ref ImageName data, int size, IntPtr got);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int QueryDosDeviceW(string drive, StringBuilder target, int size);
    static readonly List<KeyValuePair<string, string>> drives = Enumerable.Range('A', 26).Select(c => { var b = new StringBuilder(300); return new KeyValuePair<string, string>(((char)c) + ":", QueryDosDeviceW(((char)c) + ":", b, 300) == 0 ? "" : b.ToString() + "\\"); }).Where(d => d.Value.StartsWith("\\Device\\")).ToList();
    static string Drive(string path) { foreach (var d in drives) if (path.StartsWith(d.Value, StringComparison.OrdinalIgnoreCase)) return d.Key + "\\" + path.Substring(d.Value.Length); return path; }
    static string Image(int pid)
    {
        var i = new ImageName { pid = new IntPtr(pid), most = 2048, text = Marshal.AllocHGlobal(2048) };
        try { return NtQuerySystemInformation(88, ref i, Marshal.SizeOf(typeof(ImageName)), IntPtr.Zero) == 0 && i.length > 0 ? Drive(Marshal.PtrToStringUni(i.text, i.length / 2)) : ""; } finally { Marshal.FreeHGlobal(i.text); }
    }
    static readonly Dictionary<int, KeyValuePair<string, DateTime>> names = new Dictionary<int, KeyValuePair<string, DateTime>>();
    static readonly HashSet<string> told = new HashSet<string>();
    static string lastTalk = "";

    static string PathOf(int pid)
    {
        KeyValuePair<string, DateTime> known; if (names.TryGetValue(pid, out known) && (DateTime.UtcNow - known.Value).TotalSeconds < 20) return known.Key;
        string path = pid == 0 ? "" : pid == 4 ? "Windows" : "";
        if (pid > 4)
        {
            path = Image(pid);
            if (path == "") try { path = Process.GetProcessById(pid).ProcessName + ".exe"; } catch (Exception) { }
        }
        names[pid] = new KeyValuePair<string, DateTime>(path, DateTime.UtcNow); return path;
    }
    static ushort Port(IntPtr p, int at) { return (ushort)((Marshal.ReadByte(p, at) << 8) | Marshal.ReadByte(p, at + 1)); }
    static void Table(int family, Action<int, IPAddress, int, IPAddress, int, int> each)
    {
        int size = 0; GetExtendedTcpTable(IntPtr.Zero, ref size, false, family, 5, 0); size += 4096; IntPtr t = Marshal.AllocHGlobal(size);
        try
        {
            if (GetExtendedTcpTable(t, ref size, false, family, 5, 0) != 0) return;
            int rows = Marshal.ReadInt32(t); byte[] a = new byte[family == 2 ? 4 : 16], b = new byte[a.Length];
            for (int i = 0; i < rows; i++)
            {
                if (family == 2) { IntPtr r = t + 4 + i * 24; Marshal.Copy(r + 4, a, 0, 4); Marshal.Copy(r + 12, b, 0, 4); each(Marshal.ReadInt32(r), new IPAddress(a), Port(r, 8), new IPAddress(b), Port(r, 16), Marshal.ReadInt32(r, 20)); }
                else { IntPtr r = t + 4 + i * 56; Marshal.Copy(r, a, 0, 16); Marshal.Copy(r + 24, b, 0, 16); each(Marshal.ReadInt32(r, 48), new IPAddress(a), Port(r, 20), new IPAddress(b), Port(r, 44), Marshal.ReadInt32(r, 52)); }
            }
        }
        finally { Marshal.FreeHGlobal(t); }
    }
    static void SayTalk()
    {
        var talk = new Dictionary<string, int>(); var open = new HashSet<string>(); var paths = new HashSet<string>();
        Action<int, IPAddress, int, IPAddress, int, int> each = (state, a, ap, b, bp, pid) =>
        {
            if (state == 2) { if (!IPAddress.IsLoopback(a)) { var p = PathOf(pid); paths.Add(p); open.Add("[" + S(p) + "," + ap + "]"); } return; }
            if (state != 5 || IPAddress.IsLoopback(b)) return;
            if (b.IsIPv4MappedToIPv6) b = b.MapToIPv4(); if (IPAddress.IsLoopback(b)) return; if (b.AddressFamily == AddressFamily.InterNetworkV6) b.ScopeId = 0;
            var path = PathOf(pid); paths.Add(path); string k = S(path) + "," + S(b.ToString()) + "," + bp; int n; talk.TryGetValue(k, out n); talk[k] = n + 1;
        };
        Table(2, each); Table(23, each);
        foreach (var p in paths) if (p.Length > 0 && told.Add(p)) SayApp(p);
        string now = "\"talk\":" + List(talk.OrderBy(x => x.Key, StringComparer.Ordinal).Select(x => "[" + x.Key + "," + x.Value + "]")) + ",\"open\":" + List(open.OrderBy(x => x, StringComparer.Ordinal));
        if (now != lastTalk) { lastTalk = now; Say("{\"t\":\"talk\"," + now + "}"); }
    }

    // ---- About one program -----------------------------------------------------------
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct TrustFile { public int size; [MarshalAs(UnmanagedType.LPWStr)] public string path; public IntPtr handle, subject; }
    [StructLayout(LayoutKind.Sequential)] struct Trust { public int size; public IntPtr policy, sip; public int ui, revoke, choice; public IntPtr file; public int action; public IntPtr state, url; public int flags, context; public IntPtr settings; }
    [DllImport("wintrust.dll")] static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref Trust data);
    static int Check(string path) // 0 when signed and unchanged since
    {
        var f = new TrustFile { size = Marshal.SizeOf(typeof(TrustFile)), path = path }; IntPtr pf = Marshal.AllocHGlobal(f.size);
        try
        {
            Marshal.StructureToPtr(f, pf, false); var action = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
            var d = new Trust { size = Marshal.SizeOf(typeof(Trust)), ui = 2, revoke = 0, choice = 1, file = pf, action = 1, flags = 0x1010 }; int r = WinVerifyTrust(new IntPtr(-1), ref action, ref d);
            d.action = 2; WinVerifyTrust(new IntPtr(-1), ref action, ref d); return r;
        }
        finally { Marshal.DestroyStructure(pf, typeof(TrustFile)); Marshal.FreeHGlobal(pf); }
    }
    static string About(string path)
    {
        string name = "", company = "", signer = "", icon = "", signed = "unknown"; bool windows = path.StartsWith(Environment.GetFolderPath(Environment.SpecialFolder.Windows) + "\\", StringComparison.OrdinalIgnoreCase);
        if (File.Exists(path))
        {
            try { var v = FileVersionInfo.GetVersionInfo(path); name = (v.FileDescription ?? "").Trim(); company = (v.CompanyName ?? "").Trim(); } catch (Exception) { }
            try { int r = Check(path); signed = r == 0 ? "yes" : r == unchecked((int)0x800B0100) || r == unchecked((int)0x800B0003) || r == unchecked((int)0x800B0001) ? (windows ? "windows" : "no") : r == unchecked((int)0x80096010) ? "changed" : "bad"; } catch (Exception) { }
            if (signed != "no" && signed != "windows") try { signer = new X509Certificate2(X509Certificate.CreateFromSignedFile(path)).GetNameInfo(X509NameType.SimpleName, false); } catch (Exception) { }
            try { using (var i = Icon.ExtractAssociatedIcon(path)) using (var b = i.ToBitmap()) using (var m = new MemoryStream()) { b.Save(m, ImageFormat.Png); icon = Convert.ToBase64String(m.ToArray()); } } catch (Exception) { }
        }
        return "\"path\":" + S(path) + ",\"name\":" + S(name) + ",\"company\":" + S(company) + ",\"signed\":" + S(signed) + ",\"signer\":" + S(signer) + ",\"icon\":" + S(icon);
    }
    static void SayApp(string path) { Task.Run(() => Say("{\"t\":\"app\"," + About(path) + "}")); }

    // How much each program used today. Windows counts this by itself, about once a minute.
    static void SayUsage()
    {
        try
        {
            var p = NetworkInformation.GetInternetConnectionProfile(); if (p == null) return;
            var o = p.GetAttributedNetworkUsageAsync(new DateTimeOffset(DateTime.Today), DateTimeOffset.Now, new NetworkUsageStates());
            for (int i = 0; i < 400 && o.Status == Windows.Foundation.AsyncStatus.Started; i++) Thread.Sleep(20);
            if (o.Status != Windows.Foundation.AsyncStatus.Completed) return;
            Say("{\"t\":\"usage\",\"apps\":" + List(o.GetResults().Where(x => x.BytesReceived + x.BytesSent > 20000).Select(x => "[" + S(Drive(x.AttributionId)) + "," + S(x.AttributionName) + "," + x.BytesReceived + "," + x.BytesSent + "]")) + "}");
        }
        catch (Exception) { }
    }

    // ---- Other things on this network ------------------------------------------------
    [DllImport("iphlpapi.dll")] static extern int GetIpNetTable(IntPtr table, ref int size, bool sort);
    static void SayNear()
    {
        if (card == null) return; int size = 0; GetIpNetTable(IntPtr.Zero, ref size, false); if (size == 0) return; IntPtr t = Marshal.AllocHGlobal(size); var l = new List<string>();
        try
        {
            if (GetIpNetTable(t, ref size, true) != 0) return; int index = card.GetIPProperties().GetIPv4Properties().Index;
            for (int i = 0, n = Marshal.ReadInt32(t); i < n; i++)
            {
                IntPtr r = t + 4 + i * 24; int kind = Marshal.ReadInt32(r, 20); if (Marshal.ReadInt32(r) != index || (kind != 3 && kind != 4) || Marshal.ReadInt32(r, 4) != 6) continue;
                var mac = new byte[6]; Marshal.Copy(r + 8, mac, 0, 6); var ip = new byte[4]; Marshal.Copy(r + 16, ip, 0, 4); if ((mac[0] & 1) == 1 || mac.All(x => x == 0) || ip[0] >= 224 || ip[3] == 255) continue;
                l.Add("[" + S(new IPAddress(ip).ToString()) + "," + S(BitConverter.ToString(mac)) + "," + B((mac[0] & 2) == 2) + "]");
            }
        }
        finally { Marshal.FreeHGlobal(t); }
        Say("{\"t\":\"near\",\"list\":" + List(l) + "}");
    }
    static async void Look(string id)
    {
        try
        {
            var p = card.GetIPProperties().UnicastAddresses.First(a => a.Address.AddressFamily == AddressFamily.InterNetwork); var me = p.Address.GetAddressBytes();
            // Never more than the 254 nearest addresses, and only this PC's own private network.
            if (Private(p.Address)) await Task.WhenAll(Enumerable.Range(1, 254).Select(async n => { await Task.Delay(n * 8); await Ask(me[0] + "." + me[1] + "." + me[2] + "." + n, 64, 800); }));
        }
        catch (Exception) { }
        SayNear(); Say("{\"t\":\"done\",\"id\":" + S(id) + "}");
    }

    // ---- Settings that matter --------------------------------------------------------
    static object Reg(RegistryKey root, string key, string value) { try { using (var k = root.OpenSubKey(key)) return k == null ? null : k.GetValue(value); } catch (Exception) { return null; } }
    static string R(object v) { return v == null ? "null" : v is int ? ((int)v).ToString() : S(v.ToString()); }
    static List<string> Wmi(string space, string query, params string[] fields)
    {
        var l = new List<string>();
        try
        {
            using (var s = new ManagementObjectSearcher(space, query)) foreach (ManagementObject o in s.Get())
                l.Add("{" + String.Join(",", fields.Select(f => { object v = null; try { v = o[f]; } catch (Exception) { } var many = v as string[]; return S(f) + ":" + (v == null ? "null" : many != null ? List(many.Select(S)) : v is bool ? B((bool)v) : v is string ? S((string)v) : Convert.ToString(v, CultureInfo.InvariantCulture)); })) + "}");
        }
        catch (Exception) { }
        return l;
    }
    static async Task<int> PacketSize()
    {
        foreach (int size in new[] { 1500, 1492, 1480, 1472, 1460, 1440, 1420, 1400, 1380, 1300 })
        {
            for (int go = 0; go < 2; go++) using (var p = new Ping()) { try { var r = await p.SendPingAsync(FAR, 900, new byte[size - 28], new PingOptions(64, true)); if (r.Status == IPStatus.Success) return size; if (r.Status == IPStatus.PacketTooBig) break; } catch (Exception) { } }
        }
        return 0;
    }
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int what); // 0x1000 says if this is a remote session
    static async void Facts(string id)
    {
        var hklm = Registry.LocalMachine; var hkcu = Registry.CurrentUser; const string fw = @"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\", inet = @"Software\Microsoft\Windows\CurrentVersion\Internet Settings"; var size = PacketSize(); int hosts = 0;
        try { hosts = File.ReadAllLines(Path.Combine(Environment.SystemDirectory, @"drivers\etc\hosts")).Select(l => l.Split('#')[0].Trim()).Count(l => l.Length > 0 && !l.EndsWith("localhost")); } catch (Exception) { }
        string cim = @"root\StandardCimv2", outText = "";
        var adapters = Task.Run(() => Wmi(cim, "SELECT * FROM MSFT_NetAdapter WHERE HardwareInterface = TRUE", "Name", "InterfaceDescription", "MediaConnectState", "Speed", "NdisPhysicalMedium", "DriverDate", "FullDuplex"));
        var tcp = Task.Run(() => Wmi(cim, "SELECT * FROM MSFT_NetTCPSetting WHERE SettingName = 'Internet'", "AutoTuningLevelLocal", "AutoTuningLevelGroupPolicy", "CongestionProvider"));
        var profile = Task.Run(() => Wmi(cim, "SELECT * FROM MSFT_NetConnectionProfile", "InterfaceAlias", "NetworkCategory", "InstanceID"));
        var bad = Task.Run(() => Wmi(@"root\Microsoft\Windows\Defender", "SELECT * FROM MSFT_MpPreference", "EnableNetworkProtection"));
        var guard = Task.Run(() => Wmi(@"root\SecurityCenter2", "SELECT * FROM AntiVirusProduct", "displayName", "productState"));
        var air = Task.Run(() => { try { var p = Process.Start(new ProcessStartInfo("netsh.exe", "wlan show interfaces") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true, StandardOutputEncoding = Encoding.UTF8 }); string s = p.StandardOutput.ReadToEnd(); p.WaitForExit(3000); return s; } catch (Exception) { return ""; } });
        await Task.WhenAll(adapters, tcp, profile, guard, air, size, bad);
        foreach (var line in air.Result.Split('\n')) { int c = line.IndexOf(" : "); if (c < 0) continue; string k = line.Substring(0, c).Trim(), v = line.Substring(c + 3).Trim(); if (k == "Band" || k == "Channel" || k == "Signal" || k == "Radio type" || k == "Authentication") outText += (outText == "" ? "" : ",") + S(k) + ":" + S(v); }
        Say("{\"t\":\"facts\",\"id\":" + S(id) + ",\"firewall\":{\"home\":" + R(Reg(hklm, fw + "StandardProfile", "EnableFirewall")) + ",\"public\":" + R(Reg(hklm, fw + "PublicProfile", "EnableFirewall")) + ",\"work\":" + R(Reg(hklm, fw + "DomainProfile", "EnableFirewall")) + "}" +
            ",\"remoteDesktop\":" + B(Equals(Reg(hklm, @"SYSTEM\CurrentControlSet\Control\Terminal Server", "fDenyTSConnections"), 0)) + ",\"oldSharing\":" + B(Equals(Reg(hklm, @"SYSTEM\CurrentControlSet\Services\LanmanServer\Parameters", "SMB1"), 1)) +
            ",\"proxy\":" + (Equals(Reg(hkcu, inet, "ProxyEnable"), 1) ? R(Reg(hkcu, inet, "ProxyServer")) : "null") + ",\"proxyScript\":" + R(Reg(hkcu, inet, "AutoConfigURL")) + ",\"hosts\":" + hosts +
            ",\"sharing\":" + R(Reg(hklm, @"SOFTWARE\Microsoft\Windows\CurrentVersion\DeliveryOptimization\Config", "DODownloadMode")) + ",\"packet\":" + size.Result + ",\"wifi\":{" + outText + "}" +
            ",\"adapters\":" + List(adapters.Result) + ",\"tcp\":" + List(tcp.Result) + ",\"profiles\":" + List(profile.Result) + ",\"antivirus\":" + List(guard.Result) +
            ",\"remoteHelp\":" + B(Equals(Reg(hklm, @"SYSTEM\CurrentControlSet\Control\Remote Assistance", "fAllowToGetHelp"), 1)) + ",\"remoteNow\":" + B(GetSystemMetrics(0x1000) != 0) + ",\"nearShare\":" + R(Reg(hkcu, @"Software\Microsoft\Windows\CurrentVersion\CDP", "NearShareChannelUserAuthzPolicy")) +
            ",\"edition\":" + R(Reg(hklm, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "EditionID")) + ",\"defend\":" + List(bad.Result) + "}");
    }

    // ---------------------------------------------------------------------------------
    static void Quietly(Action f) { try { f(); } catch (Exception e) { Console.Error.WriteLine(e.Message); } }
    static void Main()
    {
        Console.OutputEncoding = new UTF8Encoding(false); var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        ThreadPool.SetMinThreads(64, 64);
        Quietly(SayCard); FindProvider(); Task.Run(() => Quietly(SayUsage)); Task.Run(() => Quietly(SayNear));
        var clock = new Thread(() =>
        {
            for (int n = 0; ; n++)
            {
                var w = Stopwatch.StartNew(); Quietly(SayTraffic); if (n % 2 == 0) Quietly(SayTalk);
                if (card != null) { Time("router", router.ToString(), 64); if (providerStop > 0) Time("provider", FAR, providerStop); Time("far", FAR, 64); }
                if (n % 10 == 9) { string was = card == null ? "" : card.Id + router; Quietly(SayCard); if (was != (card == null ? "" : card.Id + router)) FindProvider(); }
                if (n % 30 == 29) { Task.Run(() => Quietly(SayUsage)); Task.Run(() => Quietly(SayNear)); } if (n % 600 == 599) FindProvider();
                Thread.Sleep((int)Math.Max(50, 1000 - w.ElapsedMilliseconds)); for (int i = 1; i < pace; i++) Thread.Sleep(1000);
            }
        }) { IsBackground = true }; clock.Start();
        for (string line; (line = input.ReadLine()) != null; ) // ends with server.mjs
        {
            var p = line.Split(new[] { ' ' }, 3); string id = p.Length > 1 ? p[1] : "", rest = p.Length > 2 ? p[2] : "";
            if (p[0] == "trace") Trace(id, rest); else if (p[0] == "look") Look(id); else if (p[0] == "facts") Facts(id); else if (p[0] == "pace") { int s; pace = Int32.TryParse(id, out s) ? Math.Max(1, Math.Min(10, s)) : 1; } else if (p[0] == "file") Task.Run(() => Say("{\"t\":\"file\",\"id\":" + S(id) + "," + About(rest) + "}"));
        }
    }
}
