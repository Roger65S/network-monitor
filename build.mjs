// Builds the small Windows programs (the reader, the listener and the window) with the compiler
// that comes with Windows, when they are missing or out of date.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), windows = process.env.SystemRoot || 'C:\\Windows';
const net = path.join(windows, 'Microsoft.NET', 'Framework64', 'v4.0.30319'), meta = path.join(windows, 'System32', 'WinMetadata');

function build(exe, source, references, target) {
  const from = path.join(here, source);
  try { if (fs.statSync(from).mtimeMs < fs.statSync(exe).mtimeMs) return Promise.resolve(exe); } catch { }
  const next = exe + '.new'; // built beside the old one and swapped in, so a running copy is not in the way
  return new Promise((done, fail) => execFile(path.join(net, 'csc.exe'), ['/nologo', '/nowarn:4014', '/target:' + target, '/platform:x64', '/optimize+', '/codepage:65001', '/out:' + next, '/win32icon:' + path.join(here, 'icon.ico'), ...references.map((r) => '/r:' + r), from], { windowsHide: true, timeout: 60_000 }, (err, out) => {
    if (err) { fail(new Error(out || err.message)); return; }
    try {
      const old = exe + '.old'; fs.rmSync(old, { force: true }); if (fs.existsSync(exe)) fs.renameSync(exe, old); fs.renameSync(next, exe);
      try { fs.rmSync(old, { force: true }); } catch { } // still running: removed next time
      done(exe);
    } catch (e) { fail(e); }
  }));
}
export const eyes = (folder) => build(path.join(folder, 'Network Monitor eyes.exe'), 'eyes.cs', [...['Windows.Networking.winmd', 'Windows.Foundation.winmd'].map((f) => path.join(meta, f)), ...['System.Runtime.WindowsRuntime.dll', 'System.Runtime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll'].map((f) => path.join(net, f)), 'System.Management.dll', 'System.Drawing.dll', 'System.Core.dll'], 'exe');

export const ears = (folder) => build(path.join(folder, 'Network Monitor ears.exe'), 'air.cs', [...['Windows.Devices.winmd', 'Windows.Foundation.winmd', 'Windows.Storage.winmd'].map((f) => path.join(meta, f)), ...['System.Runtime.WindowsRuntime.dll', 'System.Runtime.dll', 'System.Runtime.InteropServices.WindowsRuntime.dll'].map((f) => path.join(net, f)), 'System.Core.dll'], 'exe');

// The window shows its page with WebView2, which is part of Windows 11. The two small
// Microsoft files that connect to it are copied from programs already on this PC.
// Without them the page opens in an Edge window instead.
const TOOLS = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Visual Studio', '2022', 'BuildTools', 'Common7', 'IDE');
const PARTS = { 'Microsoft.Web.WebView2.Core.dll': path.join(TOOLS, 'PrivateAssemblies', 'Microsoft.Web.WebView2.Core.dll'), 'WebView2Loader.dll': path.join(TOOLS, 'CommonExtensions', 'Microsoft', 'Markdown', 'runtimes', 'win-x64', 'native', 'WebView2Loader.dll') };
export async function window(folder) {
  for (const [name, from] of Object.entries(PARTS)) if (!fs.existsSync(path.join(folder, name))) fs.copyFileSync(from, path.join(folder, name));
  return build(path.join(folder, 'Network Monitor.exe'), 'window.cs', ['System.Windows.Forms.dll', 'System.Drawing.dll', 'System.Core.dll', path.join(folder, 'Microsoft.Web.WebView2.Core.dll')], 'winexe');
}
