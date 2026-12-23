// Network Monitor's ears. Listens for the Wi-Fi networks and Bluetooth devices around this PC and
// writes what it hears as lines of JSON for server.mjs, every two seconds. It runs only while the
// Nearby page is open, connects to nothing, and saves nothing. Built by build.mjs.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Devices.Enumeration;
using Windows.Storage.Streams;

[assembly: AssemblyTitle("Network Monitor ears")]

static class Air
{
    static void Say(string json) { Console.Out.Write(json + "\n"); Console.Out.Flush(); }
    static string S(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < 32) b.Append("\\u").Append(((int)c).ToString("x4")); else b.Append(c); }
        return b.Append('"').ToString();
    }

    // ---- Wi-Fi -----------------------------------------------------------------------
    [DllImport("wlanapi.dll")] static extern int WlanOpenHandle(uint version, IntPtr reserved, out uint used, out IntPtr handle);
    [DllImport("wlanapi.dll")] static extern int WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern int WlanScan(IntPtr handle, ref Guid card, IntPtr ssid, IntPtr data, IntPtr reserved);
    [DllImport("wlanapi.dll")] static extern int WlanGetNetworkBssList(IntPtr handle, ref Guid card, IntPtr ssid, int type, bool secure, IntPtr reserved, out IntPtr list);
    [DllImport("wlanapi.dll")] static extern int WlanQueryInterface(IntPtr handle, ref Guid card, int what, IntPtr reserved, out int size, out IntPtr data, IntPtr kind);
    [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr p);

    static IntPtr wlan; static Guid card; static bool hasCard;
    static void OpenWifi()
    {
        uint used; if (WlanOpenHandle(2, IntPtr.Zero, out used, out wlan) != 0) return;
        IntPtr l; if (WlanEnumInterfaces(wlan, IntPtr.Zero, out l) != 0) return;
        if (Marshal.ReadInt32(l) > 0) { var b = new byte[16]; Marshal.Copy(IntPtr.Add(l, 8), b, 0, 16); card = new Guid(b); hasCard = true; }
        WlanFreeMemory(l);
    }
    static string Mac(byte[] b, int at) { return String.Join("-", b.Skip(at).Take(6).Select(x => x.ToString("X2"))); }
    static string Joined()
    {
        int size; IntPtr d; if (WlanQueryInterface(wlan, ref card, 7, IntPtr.Zero, out size, out d, IntPtr.Zero) != 0) return "";
        var b = new byte[size]; Marshal.Copy(d, b, 0, size); WlanFreeMemory(d); return size >= 566 && b[0] == 1 ? Mac(b, 560) : "";
    }
    // How a network is locked, and what its box says about itself, from the notes it sends out.
    static string Notes(byte[] e, int from, int size, bool locked)
    {
        string kind = locked ? "WEP" : "Open", maker = "", model = ""; int people = -1, busy = -1, gen = 0, width = 20, centre = 0; bool old = false;
        for (int i = from; i + 2 <= from + size && i + 2 + e[i + 1] <= e.Length; i += 2 + e[i + 1])
        {
            int n = e[i + 1], p = i + 2;
            if (e[i] == 48 && n >= 12)
            {
                int pairs = e[p + 6] | e[p + 7] << 8, q = p + 8 + pairs * 4; if (q + 2 > p + n) continue; int keys = e[q] | e[q + 1] << 8; q += 2; bool three = false, two = false, work = false, owe = false;
                for (int k = 0; k < keys && q + 4 <= p + n; k++, q += 4) { int t = e[q + 3]; if (t == 8 || t == 9 || t == 24 || t == 25) three = true; else if (t == 2 || t == 6 || t == 4) two = true; else if (t == 18) owe = true; else work = true; }
                kind = three && two ? "WPA2/WPA3" : three ? "WPA3" : owe ? "Private open" : work ? "Work sign-in" : "WPA2";
            }
            else if (e[i] == 45) gen = Math.Max(gen, 4);
            else if (e[i] == 191) gen = Math.Max(gen, 5);
            else if (e[i] == 61 && n >= 2) { int side = e[p + 1] & 3; if (width == 20 && (e[p + 1] & 4) != 0 && side != 0) { width = 40; centre = e[p] + (side == 1 ? 2 : -2); } }
            else if (e[i] == 192 && n >= 3 && e[p] > 0) { int a = e[p + 1], c = e[p + 2], gap = Math.Abs(a - c); bool wide = e[p] == 2 || (c != 0 && gap == 8); width = wide ? 160 : 80; centre = wide && c != 0 ? c : a; }
            else if (e[i] == 255 && n >= 1 && e[p] == 35) gen = Math.Max(gen, 6);
            else if (e[i] == 255 && n >= 1 && e[p] == 108) gen = 7;
            else if (e[i] == 255 && n >= 7 && e[p] == 36) { int bits = e[p + 1] | e[p + 2] << 8 | e[p + 3] << 16, q = p + 7 + ((bits & 0x4000) != 0 ? 3 : 0) + ((bits & 0x8000) != 0 ? 1 : 0); if ((bits & 0x20000) != 0 && q + 5 <= p + n && width < 320) { int w = e[q + 1] & 3; width = 20 << w; centre = w == 3 && e[q + 3] != 0 ? e[q + 3] : e[q + 2]; } }
            else if (e[i] == 255 && n >= 9 && e[p] == 106 && (e[p + 1] & 1) != 0) { int w = e[p + 6] & 7; if (w <= 4 && 20 << w > width) { width = 20 << w; centre = w >= 3 && e[p + 8] != 0 ? e[p + 8] : e[p + 7]; } }
            else if (e[i] == 11 && n >= 5) { people = e[p] | e[p + 1] << 8; busy = e[p + 2] * 100 / 255; }
            else if (e[i] == 221 && n >= 4 && e[p] == 0 && e[p + 1] == 0x50 && e[p + 2] == 0xF2)
            {
                if (e[p + 3] == 1) old = true;
                if (e[p + 3] == 4) for (int k = p + 4; k + 4 <= p + n; ) { int id = e[k] << 8 | e[k + 1], m = e[k + 2] << 8 | e[k + 3]; if (k + 4 + m > p + n) break; string v = Encoding.UTF8.GetString(e, k + 4, m).Trim('\0', ' '); if (id == 0x1021) maker = v; if (id == 0x1023) model = v; k += 4 + m; }
            }
        }
        if (old && kind == "WEP") kind = "WPA";
        return ",\"lock\":" + S(kind) + ",\"maker\":" + S(maker) + ",\"model\":" + S(model) + ",\"people\":" + people + ",\"busy\":" + busy + ",\"gen\":" + gen + ",\"width\":" + width + ",\"centre\":" + centre;
    }
    static string Wifi()
    {
        if (!hasCard) return "null"; IntPtr l; int why = WlanGetNetworkBssList(wlan, ref card, IntPtr.Zero, 3, false, IntPtr.Zero, out l); if (why != 0) return S(why == 5 ? "blocked" : "off");
        string mine = Joined(); var all = new List<string>(); int total = Marshal.ReadInt32(l), count = Marshal.ReadInt32(l, 4); var b = new byte[total]; Marshal.Copy(l, b, 0, total); WlanFreeMemory(l);
        for (int i = 0, at = 8; i < count && at + 360 <= b.Length; i++, at += 360)
        {
            int n = Math.Min(32, BitConverter.ToInt32(b, at)), khz = BitConverter.ToInt32(b, at + 92), off = BitConverter.ToInt32(b, at + 352), size = BitConverter.ToInt32(b, at + 356); string id = Mac(b, at + 40); bool locked = (BitConverter.ToUInt16(b, at + 88) & 16) != 0;
            string name = n > 0 && b.Skip(at + 4).Take(n).Any(x => x != 0) ? Encoding.UTF8.GetString(b, at + 4, n) : "";
            all.Add("{\"id\":" + S(id) + ",\"name\":" + S(name) + ",\"db\":" + BitConverter.ToInt32(b, at + 56) + ",\"mhz\":" + khz / 1000 + ",\"up\":" + (BitConverter.ToUInt64(b, at + 72) / 1000000) + ",\"mine\":" + (id == mine ? "true" : "false") + Notes(b, at + off, size, locked) + "}");
        }
        return "[" + String.Join(",", all) + "]";
    }

    // ---- Bluetooth -------------------------------------------------------------------
    class Heard { public string Name = "", Bytes = ""; public int Company = -1, Look = -1, Count; public double Db; public bool Steady, Connect; public DateTime At; public HashSet<string> Offers = new HashSet<string>(); }
    static readonly Dictionary<ulong, Heard> heard = new Dictionary<ulong, Heard>();
    static byte[] Bytes(IBuffer b) { var a = new byte[b.Length]; DataReader.FromBuffer(b).ReadBytes(a); return a; }
    static string Hex(byte[] b, int most) { return String.Concat(b.Take(most).Select(x => x.ToString("x2"))); }
    static string radio = "off";
    static void OpenBluetooth()
    {
        var w = new BluetoothLEAdvertisementWatcher { ScanningMode = BluetoothLEScanningMode.Active };
        w.Received += (s, e) =>
        {
            lock (heard)
            {
                Heard h; if (!heard.TryGetValue(e.BluetoothAddress, out h)) heard[e.BluetoothAddress] = h = new Heard { Db = e.RawSignalStrengthInDBm };
                if (e.RawSignalStrengthInDBm > -127) h.Db = h.Db * .7 + e.RawSignalStrengthInDBm * .3; h.At = DateTime.UtcNow; h.Count++; h.Steady = e.BluetoothAddressType == BluetoothAddressType.Public || (e.BluetoothAddress >> 46) == 3; if (e.IsConnectable) h.Connect = true;
                if (e.Advertisement.LocalName.Length > 0) h.Name = e.Advertisement.LocalName;
                foreach (Guid g in e.Advertisement.ServiceUuids) { string u = g.ToString(); if (u.StartsWith("0000", StringComparison.Ordinal) && u.EndsWith("-0000-1000-8000-00805f9b34fb", StringComparison.Ordinal)) h.Offers.Add(u.Substring(4, 4)); }
                foreach (var m in e.Advertisement.ManufacturerData) { h.Company = m.CompanyId; string x = Hex(Bytes(m.Data), 30); if (h.Bytes.IndexOf(x, StringComparison.Ordinal) < 0) h.Bytes = m.CompanyId == 0x4c && h.Bytes.Length < 200 ? h.Bytes + (h.Bytes == "" ? "" : ",") + x : x; }
                foreach (var d in e.Advertisement.DataSections) { if (d.DataType == 0x19) { var a = Bytes(d.Data); if (a.Length > 1) h.Look = a[0] | a[1] << 8; } if (d.DataType == 0x16) { var a = Bytes(d.Data); if (a.Length > 1) h.Offers.Add((a[0] | a[1] << 8).ToString("x4")); } }
            }
        };
        w.Stopped += (s, e) => { radio = "off"; };
        try { w.Start(); radio = "on"; } catch (Exception) { radio = "off"; }
    }
    // The ones already paired with this PC, by the names you know them by.
    static string paired = "[]";
    static void Paired()
    {
        try
        {
            var out_ = new Dictionary<string, string>(); var want = new[] { "System.Devices.Aep.DeviceAddress", "System.Devices.Aep.IsConnected" };
            foreach (string q in new[] { BluetoothDevice.GetDeviceSelectorFromPairingState(true), BluetoothLEDevice.GetDeviceSelectorFromPairingState(true) })
            {
                var o = DeviceInformation.FindAllAsync(q, want, DeviceInformationKind.AssociationEndpoint); for (int i = 0; i < 250 && o.Status == Windows.Foundation.AsyncStatus.Started; i++) Thread.Sleep(20); if (o.Status != Windows.Foundation.AsyncStatus.Completed) continue;
                foreach (DeviceInformation d in o.GetResults()) { object a, c; d.Properties.TryGetValue(want[0], out a); d.Properties.TryGetValue(want[1], out c); string id = Convert.ToString(a).Replace(":", "-").ToUpperInvariant(); bool on = c is bool && (bool)c; if (on || !out_.ContainsKey(id)) out_[id] = "{\"id\":" + S(id) + ",\"name\":" + S(d.Name) + ",\"on\":" + (on ? "true" : "false") + "}"; }
            }
            paired = "[" + String.Join(",", out_.Values) + "]";
        }
        catch (Exception) { }
    }
    static string Bluetooth()
    {
        lock (heard)
        {
            foreach (ulong k in heard.Where(x => (DateTime.UtcNow - x.Value.At).TotalSeconds > 40).Select(x => x.Key).ToList()) heard.Remove(k);
            return "[" + String.Join(",", heard.Where(x => x.Value.Count > 1).Select(x => "{\"id\":" + S(String.Join("-", Enumerable.Range(0, 6).Select(i => ((x.Key >> (40 - i * 8)) & 255).ToString("X2")))) + ",\"name\":" + S(x.Value.Name) + ",\"db\":" + x.Value.Db.ToString("0", CultureInfo.InvariantCulture) + ",\"company\":" + x.Value.Company + ",\"bytes\":" + S(x.Value.Bytes) + ",\"look\":" + x.Value.Look + ",\"steady\":" + (x.Value.Steady ? "true" : "false") + ",\"connect\":" + (x.Value.Connect ? "true" : "false") + ",\"offers\":[" + String.Join(",", x.Value.Offers.Select(S)) + "]}")) + "]";
        }
    }

    static void Main()
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        new Thread(() => { while (Console.In.Read() >= 0) { } Environment.Exit(0); }) { IsBackground = true }.Start(); // the page was closed
        try { OpenWifi(); } catch (Exception) { }
        try { OpenBluetooth(); } catch (Exception) { }
        for (int i = 0; ; i++)
        {
            if (i % 15 == 0 && hasCard) WlanScan(wlan, ref card, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero); // a scan every half minute: more would slow your own Wi-Fi
            if (i % 5 == 0) new Thread(Paired) { IsBackground = true }.Start();
            if (i > 0) Say("{\"wifi\":" + Wifi() + ",\"radio\":" + S(radio) + ",\"bluetooth\":" + Bluetooth() + ",\"paired\":" + paired + "}");
            Thread.Sleep(i < 3 ? 1000 : 2000);
        }
    }
}
