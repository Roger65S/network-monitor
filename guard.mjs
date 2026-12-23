// Safeguard: closes the ways into this PC that most people don't use, and can put every one of
// them back. It changes nothing by itself. The page lists the changes, the person ticks and
// presses, Windows asks for permission once, and the old settings are written down first.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const GUID = /^\{[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}$/i, NAME = { home: 'Private', public: 'Public', work: 'Domain' };
const NEAR = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CDP', LIST = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\NetworkList\\Profiles\\';
const defender = (f) => (f.antivirus ?? []).some((a) => /defender/i.test(a.displayName) && ((a.productState >> 12) & 0xf) === 1);

// Each one says what is set now (null when it can't be told, or doesn't apply here), whether that
// is safe, and the Windows commands that set a value. Values are checked before they get there.
export const ITEMS = [
  { id: 'firewall', title: 'Turn the firewall on everywhere', done: 'Firewall is on everywhere', what: 'It turns away visitors you didn’t invite.', cost: '',
    now: (f) => { const v = Object.fromEntries(Object.keys(NAME).map((k) => [k, f.firewall?.[k] === 0 ? 0 : 1])); return f.firewall ? v : null; }, safe: (v) => Object.values(v).every((x) => x === 1), want: () => ({ home: 1, public: 1, work: 1 }), check: (v) => Object.keys(NAME).every((k) => v[k] === 0 || v[k] === 1),
    set: (v) => [1, 0].map((on) => [on, Object.keys(NAME).filter((k) => v[k] === on).map((k) => NAME[k])]).filter(([, l]) => l.length).map(([on, l]) => `Set-NetFirewallProfile -Name ${l.join(',')} -Enabled ${on ? 'True' : 'False'}`) },
  { id: 'hide', title: 'Hide this PC from others on the network', done: 'This PC is hidden from others on the network', what: 'Others on the same network can’t look it up or knock on its doors.', cost: 'Sharing files or a printer from this PC, and playing videos to it, stops.',
    now: (f) => { const l = (f.profiles ?? []).filter((p) => GUID.test(p.InstanceID ?? '') && (p.NetworkCategory === 0 || p.NetworkCategory === 1)); return l.length ? Object.fromEntries(l.map((p) => [p.InstanceID.toLowerCase(), p.NetworkCategory])) : null; }, safe: (v) => Object.values(v).every((x) => x === 0), want: (v) => Object.fromEntries(Object.keys(v).map((k) => [k, 0])), check: (v) => Object.entries(v).every(([k, x]) => GUID.test(k) && (x === 0 || x === 1)), many: true,
    set: (v) => Object.entries(v).map(([k, x]) => `$n = @(Get-NetConnectionProfile | Where-Object { $_.InstanceID -eq '${k}' }); if ($n.Count) { $n | Set-NetConnectionProfile -NetworkCategory ${x ? 'Private' : 'Public'} } elseif (Test-Path '${LIST}${k}') { Set-ItemProperty '${LIST}${k}' Category ${x} }`) },
  { id: 'remote', title: 'Turn off remote control', done: 'Remote control is off', what: 'Nobody can see or control this PC from another one through Windows.', cost: 'If you connect to this PC from another one, untick this.',
    now: (f) => f.remoteDesktop == null ? null : { desktop: f.remoteDesktop ? 1 : 0, help: f.remoteHelp ? 1 : 0 }, safe: (v) => !v.desktop && !v.help, want: () => ({ desktop: 0, help: 0 }), check: (v) => ['desktop', 'help'].every((k) => v[k] === 0 || v[k] === 1), locked: (f) => f.remoteNow ? 'You’re using this PC from another one right now, so this would cut you off.' : '',
    set: (v) => [`Set-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server' fDenyTSConnections ${v.desktop ? 0 : 1}`, `Set-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Remote Assistance' fAllowToGetHelp ${v.help}`] },
  { id: 'block', title: 'Block known bad sites in every app', done: 'Known bad sites are blocked in every app', what: 'Windows stops any program from reaching addresses known for scams and viruses.', cost: 'It checks addresses against Microsoft’s list. A good site can be blocked by mistake.',
    now: (f) => /^core/i.test(f.edition ?? '') || !defender(f) ? null : f.defend?.[0]?.EnableNetworkProtection ?? null, // Windows Home doesn't have it
    safe: (v) => v === 1, want: () => 1, check: (v) => [0, 1, 2].includes(v), set: (v) => [`Set-MpPreference -EnableNetworkProtection ${['Disabled', 'Enabled', 'AuditMode'][v]}`], noTrial: true },
  { id: 'old', title: 'Turn off the old way of sharing files', done: 'The old way of sharing files is off', what: 'SMB 1 is over 30 years old, and viruses have spread through it.', cost: 'Very old network drives and printers may need it.',
    now: (f) => f.oldSharing == null ? null : f.oldSharing ? 1 : 0, safe: (v) => v === 0, want: () => 0, check: (v) => v === 0 || v === 1, set: (v) => [`Set-SmbServerConfiguration -EnableSMB1Protocol $${v ? 'true' : 'false'} -Force`] },
  { id: 'near', title: 'Take files only from your own devices', done: 'Nearby sharing is closed to strangers', what: 'Strangers nearby can’t send this PC files over Bluetooth.', cost: 'Friends can’t send you files that way.', mine: true,
    now: (f) => f.nearShare ?? null, safe: (v) => v !== 2, want: () => 1, check: (v) => [0, 1, 2].includes(v), set: (v) => [`Set-ItemProperty '${NEAR}' NearShareChannelUserAuthzPolicy ${v}`] },
];
const byId = new Map(ITEMS.map((i) => [i.id, i])), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One line of Windows commands. Each item runs on its own, so one that fails doesn't stop the
// rest. Only single quotes are used inside, because the whole line travels in double quotes.
export function script(steps, trial = false) {
  const parts = steps.map(({ id, value }, i) => { const item = byId.get(id); if (!item || !item.check(value)) throw new Error('not allowed: ' + id); return trial && item.noTrial ? '' : `try { ${item.set(value).join('; ')} } catch { $bad = $bad -bor ${1 << i} }`; }).filter(Boolean);
  const line = [`$ErrorActionPreference = 'Stop'`, trial && '$WhatIfPreference = $true', '$bad = 0', ...parts, 'exit $bad'].filter(Boolean).join('; '); if (/["\r\n]/.test(line)) throw new Error('not allowed'); return line;
}

// Runs it with Windows PowerShell. `ask` brings up Windows' own permission question; without it
// the commands run as the person who is signed in, which is all their own settings need.
export function run(line, ask) {
  const root = process.env.SystemRoot ?? 'C:\\Windows', shell = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), env = { ...process.env, NM_SHELL: shell, NM_DO: `"${line}"` }; for (const k of Object.keys(env)) if (/^psmodulepath$/i.test(k)) delete env[k];
  const outer = ask ? `try { $p = Start-Process -FilePath $env:NM_SHELL -ArgumentList @('-NoProfile', '-NonInteractive', '-Command', $env:NM_DO) ${ask === 'yes' ? '-Verb RunAs ' : ''}-WindowStyle Hidden -PassThru -Wait -ErrorAction Stop; exit $p.ExitCode } catch { exit 250 }` : line;
  return new Promise((done) => { const p = spawn(shell, ['-NoProfile', '-NonInteractive', '-Command', outer], { env, windowsHide: true, stdio: 'ignore' }); p.on('error', () => done(250)); p.on('close', (code) => done(code ?? 250)); });
}

export class Guard {
  constructor(folder, facts, runner = run) { this.file = path.join(folder, 'safeguard.json'); this.facts = facts; this.run = runner; this.busy = false; try { this.saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.saved = null; } }
  save(v) { this.saved = v; if (!v) { fs.rmSync(this.file, { force: true }); return; } fs.writeFileSync(this.file + '.new', JSON.stringify(v, null, 2)); fs.renameSync(this.file + '.new', this.file); }
  async look(fresh = true) {
    const f = await this.facts(fresh), was = this.saved?.was ?? {}, items = ITEMS.map((i) => { const v = i.now(f); return v == null ? null : { id: i.id, title: i.title, done: i.done, what: i.what, cost: i.cost, safe: i.safe(v), changed: Object.hasOwn(was, i.id), locked: i.locked?.(f) ?? '', skipped: !!this.saved?.skip?.includes(i.id) }; }).filter(Boolean), left = items.filter((i) => !i.safe);
    return { items, safe: left.every((i) => i.skipped || i.locked), undo: Object.keys(was).length > 0, at: this.saved?.at ?? null };
  }
  async #go(steps) { // the person's own settings first, then one question for the rest
    const mine = steps.filter((s) => byId.get(s.id).mine), rest = steps.filter((s) => !byId.get(s.id).mine); if (rest.length && await this.run(script(rest), 'yes') === 250) return false; if (mine.length) await this.run(script(mine), ''); return true;
  }
  async #alone(job) { if (this.busy) return { error: 'It’s still working on the last one.' }; this.busy = true; try { return await job(); } finally { this.busy = false; } }
  on(ids) {
    return this.#alone(async () => {
      const f = await this.facts(true), steps = [], was = { ...this.saved?.was }, left = []; for (const i of ITEMS) { const v = i.now(f); if (v == null || i.safe(v) || i.locked?.(f)) continue; if (!ids.includes(i.id)) { left.push(i.id); continue; } steps.push({ id: i.id, value: i.want(v) }); was[i.id] = i.many ? { ...v, ...was[i.id] } : was[i.id] ?? v; }
      const before = this.saved; if (!steps.length) { this.save(Object.keys(was).length || left.length ? { at: before?.at ?? Date.now(), was, skip: left } : null); return this.look(false); }
      this.save({ at: Date.now(), was, skip: left }); // written down before anything changes
      if (!await this.#go(steps)) { const f2 = await this.facts(true); if (!steps.some((s) => { const i = byId.get(s.id), v = i.now(f2); return v != null && i.safe(v); })) { this.save(before); return { ...await this.look(false), refused: true }; } } // no answer and nothing changed: a no
      const after = await this.facts(true), failed = steps.filter((s) => { const v = byId.get(s.id).now(after); return v == null || !byId.get(s.id).safe(v); }).map((s) => s.id); for (const id of failed) if (before?.was?.[id] === undefined) delete was[id]; this.save({ at: Date.now(), was, skip: left }); return { ...await this.look(false), failed };
    });
  }
  undo() {
    return this.#alone(async () => {
      const was = this.saved?.was; if (!was) return { error: 'There’s nothing to undo.' }; const f = await this.facts(true), steps = []; // what someone changed since then is left as they set it
      for (const [id, v] of Object.entries(was)) { const i = byId.get(id), now = i?.now(f); if (!i || !i.check(v) || (now != null && !i.many && !same(now, i.want(now))) || (now != null && same(now, v))) continue; const value = i.many ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== 0 && now?.[k] !== x)) : v; if (i.many && !Object.keys(value).length) continue; steps.push({ id, value }); }
      if (steps.length && !await this.#go(steps)) return { ...await this.look(true), refused: true };
      const after = await this.facts(true), failed = steps.filter((s) => { const i = byId.get(s.id), v = i.now(after); return v != null && (i.many ? Object.entries(s.value).some(([k, x]) => k in v && v[k] !== x) : !same(v, s.value)); }).map((s) => s.id); this.save(failed.length ? { ...this.saved, was: Object.fromEntries(failed.map((id) => [id, was[id]])) } : null); return { ...await this.look(false), undone: true, failed };
    });
  }
}
