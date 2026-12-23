// Network Monitor: shows what this PC's network is doing on a page only this PC can open.
// Listens on 127.0.0.1 only. What it learns stays here; history.mjs says what is saved.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import dns from 'node:dns/promises';
import net from 'node:net';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as build from './build.mjs';
import { place, owner, lookUps } from './places.mjs';
import { ABOUT, kind, door, OPEN } from './known.mjs';
import { stretch, verdict } from './health.js';
import { History } from './history.mjs';
import { Downloads, usual } from './downloads.mjs';
import { safety, better } from './checks.mjs';
import * as near from './near.mjs';
import { Air } from './air.mjs';
import * as test from './speed.mjs';
import { Guard } from './guard.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), PORT = Number(process.argv[2]) || 5240;
const DATA = process.argv[3] || path.join(os.homedir(), '.network-monitor'); // outside OneDrive
const pretend = process.argv[4] ? await import(pathToFileURL(path.resolve(process.argv[4]))) : null; // made-up readings, for the tests and pictures
if (pretend) lookUps.on = false;
const KEEP = 300, HOME = 'Your local network'; // seconds kept in memory
fs.mkdirSync(DATA, { recursive: true });

const saved = new History(DATA), settingsFile = path.join(DATA, 'settings.json'); let recording = true;
try { recording = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).recording !== false; } catch { }

const clients = new Set(), say = (event, data) => { const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(line); };
const now = { net: null, provider: null, near: [], talk: [], open: [], facts: null, speed: saved.range('hour').speeds[0] ?? null, names: null, trouble: '' };
const apps = new Map(), usage = new Map(), ring = []; let minute = [], bucket = null, closing = false;

// ---- The reader (eyes.cs) ---------------------------------------------------------
let eyes = null, next = 0; const waiting = new Map();
const order = (what, rest = '', wait = 15_000, on = null) => new Promise((done, fail) => { if (!eyes?.stdin.writable) { fail(new Error('not ready')); return; } const id = 'o' + ++next; waiting.set(id, { on, done: (v) => { clearTimeout(t); waiting.delete(id); done(v); } }); const t = setTimeout(() => { waiting.delete(id); fail(new Error('too slow')); }, wait); eyes.stdin.write(`${what} ${id} ${String(rest).replace(/[\r\n]/g, '')}\n`); });
const tidy = (s) => s.replace(/\.exe$/i, '').replace(/[_-]+/g, ' ').trim();
const base = (p) => p.split('\\').pop(), ALIAS = { 'msmpeng.exe': 'Microsoft Defender', 'steamwebhelper.exe': 'Steam', 'steam.exe': 'Steam', 'onedrive.sync.service.exe': 'Microsoft OneDrive', 'filecoauth.exe': 'Microsoft OneDrive', 'ovrserver_x64.exe': 'Meta Quest Link', 'curl.exe': 'curl', 'node.exe': 'Node.js', 'olk.exe': 'Microsoft Outlook', 'msteams': 'Microsoft Teams', 'outlookforwindows': 'Microsoft Outlook', 'powershell': 'PowerShell', 'contentdeliverymanager': 'Windows', 'brokerplugin': 'Windows', 'desktopappinstaller': 'Windows', 'windowsstore': 'Microsoft Store', 'windowsterminal': 'Windows Terminal' };
function appFor(p) { // programs with the same name are shown as one
  const a = apps.get(p); if (a) return a; const file = base(p).toLowerCase(), twin = !p.includes('\\') && [...apps.values()].find((x) => base(x.path).toLowerCase() === file && x.icon); if (twin) return twin;
  const name = p === '' ? 'Just closed' : p === 'Windows' || file === 'svchost.exe' || /^(lsass|services|wininit|spoolsv)\.exe$/.test(file) ? 'Windows' : tidy(base(p)); return { key: name, path: p, name, company: '', signed: 'unknown', signer: '', icon: '' };
}
function learnApp(o) {
  if (!o.icon) { const twin = [...apps.values()].find((x) => x.icon && base(x.path).toLowerCase() === base(o.path).toLowerCase()); if (twin) { apps.set(o.path, { ...twin, path: o.path }); sayMap(); return; } } // an older copy of a program we know
  const file = base(o.path).toLowerCase(), windows = /\\windows\\(system32|syswow64|systemapps|explorer|uus)/i.test(o.path) || (/^c:\\windows\\/i.test(o.path) && o.signed !== 'no'), pkg = /\\WindowsApps\\([^_\\]+)_/i.exec(o.path)?.[1]?.split('.').pop();
  const name = windows ? 'Windows' : (o.name && !/^(electron|setup|application)$/i.test(o.name) ? o.name.replace(/\s*\((32|64)[- ]bit\)$/i, '') : pkg ? tidy(pkg.replace(/([a-z])([A-Z])/g, '$1 $2')) : tidy(base(o.path))) || file, alias = ALIAS[file] ?? name;
  apps.set(o.path, { key: alias, path: o.path, name: alias, company: o.company, signed: o.signed === 'windows' ? 'yes' : o.signed, signer: o.signer || (windows ? 'Microsoft Windows' : ''), icon: o.icon ? 'data:image/png;base64,' + o.icon : '' }); sayMap();
}
let mapSoon = null; const sayMap = () => { mapSoon ??= setTimeout(() => { mapSoon = null; say('map', theMap()); }, 250); };

const heard = {
  net(o) { now.net = o.up ? o : { up: false }; say('net', now.net); }, provider(o) { now.provider = o.stop ? o.ip : ''; if (now.provider) place(now.provider); },
  ping(o) { const last = ring.at(-1); if (last) last[o.who] = o.ms; }, near(o) { now.near = o.list; if (!now.near.names) nameNear(); say('near', nearList()); }, app: learnApp,
  traffic(o) {
    const at = Date.now(), done = ring.at(-3), r = { at, down: o.down, up: o.up, sent: o.sent, resent: o.resent }; ring.push(r); if (ring.length > KEEP) ring.shift(); if (done) say('tick', done); // two seconds old, so its answers are in
    const m = Math.floor(at / 60_000) * 60_000; if (bucket !== null && m !== bucket) { const from = bucket, l = minute; setTimeout(() => { if (recording && !closing) saved.minute(from, l); }, 1500); minute = []; } bucket = m; minute.push(r);
  },
  talk(o) { now.talk = o.talk; now.open = o.open; sayMap(); },
  usage(o) { // each program's amount today, and since the last look
    const at = Date.now(); for (const [id, name, down, up] of o.apps) { const was = usage.get(id), secs = was ? (at - was.at) / 1000 : 0; usage.set(id, { id, name, down, up, at, rate: was && down >= was.down && secs > 5 ? [(down - was.down) / secs, (up - was.up) / secs] : [0, 0] }); if (/^[a-z]:\\/i.test(id) && !apps.has(id)) lookUp(id); } for (const [id, u] of usage) if (u.at !== at) usage.delete(id); sayMap();
  },
  stop(o) { waiting.get(o.id)?.on?.(o); }, done(o) { waiting.get(o.id)?.done(o); }, facts(o) { waiting.get(o.id)?.done(o); }, file(o) { waiting.get(o.id)?.done(o); },
};
const looked = new Set(); function lookUp(p) { if (looked.has(p) || looked.size > 400) return; looked.add(p); order('file', p).then((o) => { if (!apps.has(p)) learnApp(o); }, () => { }); }
const nearNames = new Map(); let nearFound = new Map(); async function nameNear() { for (const [ip] of now.near) if (!nearNames.has(ip)) { nearNames.set(ip, ''); if (!pretend) near.called(ip).then((n) => { if (n) { nearNames.set(ip, n); say('near', nearList()); } }); } }
const nearList = () => now.near.map(([ip, mac, hidden, name, kind]) => { const called = nearFound.get(ip)?.name || name || nearNames.get(ip) || ''; return { ip, mac, hidden, name: /^amazon-[0-9a-f]{8,}$/i.test(called) ? 'Amazon device' : called, kind: ip === now.net?.router ? 'Router' : nearFound.get(ip)?.kind || kind || (/iphone|android|galaxy|pixel/i.test(called) ? 'Phone' : /ipad|tablet/i.test(called) ? 'Tablet' : /macbook|laptop|desktop|^pc-/i.test(called) ? 'Computer' : '') }; }).sort((a, b) => (b.ip === now.net?.router) - (a.ip === now.net?.router) || a.ip.split('.').at(-1) - b.ip.split('.').at(-1));

async function open() {
  let command, args; try { [command, args] = pretend ? pretend.eyes : [await build.eyes(DATA), []]; } catch (e) { now.trouble = 'The part that reads the network couldn’t be built.'; console.error(e.message); say('trouble', now.trouble); return; }
  const child = eyes = spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); let last = ''; child.stdin.on('error', () => { }); child.stderr.on('data', (d) => { last = (last + d).slice(-500); }); child.on('error', (e) => { last = e.message; });
  readline.createInterface({ input: child.stdout }).on('line', (l) => { let o; try { o = JSON.parse(l); } catch { return; } if (now.trouble) say('trouble', now.trouble = ''); try { heard[o.t]?.(o); } catch (e) { console.error(o.t, e.message); } });
  pace(); child.on('close', () => { if (closing) return; console.error('eyes stopped:', last.trim()); now.trouble = 'The readings stopped. Starting them again…'; say('trouble', now.trouble); setTimeout(open, 4000); });
}
const pace = () => { if (eyes?.stdin.writable) eyes.stdin.write(`pace ${clients.size ? 1 : 5}\n`); }; // gentler while nobody is looking

// ---- What the page is told --------------------------------------------------------
const used = (id) => { const a = apps.get(id); if (a?.icon) return a.key; if (/^[a-z]:\\|^\\/i.test(id)) return [...apps.values()].find((x) => x.icon && base(x.path).toLowerCase() === base(id).toLowerCase())?.key ?? a?.key ?? appFor(id).key; const last = id.split('_')[0].split('.').pop(); return !id ? 'Windows' : ALIAS[last.toLowerCase()] ?? tidy(last.replace(/([a-z])([A-Z])/g, '$1 $2')); };
function rows() { return now.talk.map(([p, ip, port, count]) => { const a = appFor(p), w = place(ip); return { app: a.key, name: a.name, ip, port, count, place: w.place, host: w.host }; }); }
function theMap() {
  const list = new Map(), get = (key, a) => { let x = list.get(key); if (!x) list.set(key, x = { key, name: key, icon: '', company: '', signer: '', signed: 'unknown', paths: [], count: 0, down: 0, up: 0, rate: [0, 0] }); if (a) { x.icon ||= a.icon; x.company ||= a.company; x.signer ||= a.signer; if (x.signed === 'unknown' || a.signed === 'changed' || (a.signed === 'no' && x.signed === 'yes')) x.signed = a.signed; if (a.path && !x.paths.includes(a.path)) x.paths.push(a.path); } return x; };
  const all = rows(); now.talk.forEach(([p, , , count]) => { const a = appFor(p); get(a.key, a).count += count; });
  for (const u of usage.values()) { const x = get(used(u.id), apps.get(u.id)); x.down += u.down; x.up += u.up; x.rate[0] += u.rate[0]; x.rate[1] += u.rate[1]; }
  const places = new Map(); for (const r of all) { let p = places.get(r.place); if (!p) { const about = ABOUT[r.place]; places.set(r.place, p = { name: r.place, kind: kind(r.place), about: about?.[1] ?? '', known: owner(r.ip) != null || !net.isIP(r.place), count: 0 }); } p.count += r.count; }
  const doors = {}; for (const r of all) doors[r.port] ??= door(r.port); return { apps: [...list.values()], places: [...places.values()], rows: all.map(({ name, ...r }) => r), doors };
}
const health = (n = 60) => { const l = ring.slice(-n - 2, -2), sent = ring.reduce((a, r) => a + (r.sent ?? 0), 0), resent = ring.reduce((a, r) => a + (r.resent ?? 0), 0), pick = (k) => stretch(l.map((r) => r[k])); const h = { router: pick('router'), provider: pick('provider'), far: pick('far') }; return { ...h, resent: sent > 500 ? resent / sent * 100 : null, verdict: verdict(h, now.net?.wifi) }; };
let factsAt = 0; async function facts(fresh) { if (!now.facts || fresh || Date.now() - factsAt > 60_000) { now.facts = await order('facts'); factsAt = Date.now(); } return now.facts; }
async function checks(fresh) { const f = await facts(fresh), byKey = new Map(); for (const a of apps.values()) { const k = byKey.get(a.key); if (!k || a.signed === 'changed' || (a.signed === 'no' && k.signed !== 'changed')) byKey.set(a.key, a); } return { safety: safety({ facts: f, net: now.net, talk: rows(), open: now.open, apps: byKey }), better: better({ facts: f, net: now.net, health: health(KEEP), speed: now.speed, names: now.names }), doors: [...new Map(now.open.map(([p, d]) => [d, { port: d, app: appFor(p).name, what: OPEN[d] ?? '' }])).values()].sort((a, b) => a.port - b.port) }; }

const downloads = new Downloads(pretend?.downloads ?? usual(), (list) => { say('downloads', list); checkNew(list); }, (what, file) => order(what, file).catch(() => null)); let seen = null;
// A file that arrives while this is running is looked at by itself. The virus scan waits for a click.
async function checkNew(l) { const fresh = l.list.filter((f) => !seen || !seen.has(f.id)), first = !seen; seen = new Set(l.list.map((f) => f.id)); if (first) return; for (const f of fresh.slice(0, 5)) if (f.size < 5e8 && Date.now() - f.at < 120_000) { const r = await downloads.inspect(f.id).catch(() => null); if (r) say('checked', r); } if (l.busy.length) setTimeout(() => downloads.look().then((x) => { say('downloads', x); if (x.busy.length) checkNew(x); }, () => { }), 1500); }
downloads.look().then(checkNew, () => { });

// Listens to the air only while the Nearby page is open, and keeps nothing.
const air = new Air(async () => pretend ? pretend.air : [await build.ears(DATA), []]);
let testing = false; async function once(name, job) { if (testing) return { error: 'Another test is still running.' }; testing = true; try { return await job(); } catch (e) { console.error(name + ':', e.message); return { error: 'The test couldn’t finish. Check your connection and try again.' }; } finally { testing = false; } }
const SETTINGS = /^(ms-settings:(privacy-location|bluetooth|network(-status|-wifi|-ethernet|-proxy|-vpn)?|remotedesktop|appsfeatures|delivery-optimization|windowsupdate-optionalupdates)|windowsdefender:\/\/(network|threat))$/;

const post = {
  inspect: (q) => downloads.inspect(q.get('id')), scan: (q) => downloads.scan(q.get('id')),
  show: (q) => { const f = downloads.path(q.get('id')); if (!f) return null; if (!pretend) spawn('explorer.exe', ['/select,', f], { detached: true, stdio: 'ignore' }).unref(); return { ok: true }; },
  open: (q) => { const what = q.get('what') ?? ''; if (!SETTINGS.test(what)) return null; if (!pretend) spawn('explorer.exe', [what], { detached: true, stdio: 'ignore' }).unref(); return { ok: true }; },
  speed: () => once('speed', async () => { const r = await test.speed({ tell: (s) => say('speed', s), delay: (n) => ring.slice(-n - 1, -1).map((x) => x.far), ...pretend?.speed }); now.speed = r; saved.speed(r); return r; }),
  names: () => once('names', async () => (now.names = pretend?.names ?? await test.names(now.net?.dns?.[0]))),
  look: () => once('look', async () => { const [found] = await Promise.all([pretend ? new Map() : near.names(now.net.ip), order('look')]); nearFound = found; const l = nearList(); say('near', l); return { list: l }; }),
  trace: (q) => { const to = q.get('to') ?? ''; if (!net.isIP(to) || !(to === '1.1.1.1' || now.talk.some((t) => t[1] === to))) return null; const stops = []; return once('trace', async () => { const r = await order('trace', to, 60_000, (s) => { const w = s.ip ? place(s.ip) : null, one = { n: s.n, ip: s.ip, ms: s.ms, here: s.here, place: w?.place ?? '', host: w?.host ?? '', home: w?.place === HOME }; stops.push(one); say('stop', { to, ...one }); }); await new Promise((d) => setTimeout(d, 700)); for (const s of stops) if (s.ip) { const w = place(s.ip); s.place = w.place; s.host = w.host; } return { to, reached: r.reached, stops }; }); },
  // Says hello to an address this PC already talks to, and reads the name on its certificate.
  who: async (q) => { const ip = q.get('ip') ?? '', port = Number(q.get('port')); if (!now.talk.some((t) => t[1] === ip && t[2] === port)) return null; if (pretend) return pretend.who(ip); return new Promise((done) => { const s = tls.connect({ host: ip, port, rejectUnauthorized: false, timeout: 4000 }, () => { const c = s.getPeerCertificate(), names = String(c.subjectaltname ?? '').split(', ').map((x) => x.replace(/^DNS:/, '')).filter((x) => x && !/^IP/.test(x)); done({ ok: true, name: c.subject?.CN ?? names[0] ?? '', company: c.subject?.O ?? '', names: names.slice(0, 6), by: c.issuer?.O ?? '', until: c.valid_to ?? '', version: s.getProtocol(), trusted: s.authorized || s.authorizationError === 'ERR_TLS_CERT_ALTNAME_INVALID' }); s.destroy(); }); const no = () => { s.destroy(); done({ ok: false }); }; s.on('error', no); s.on('timeout', no); }); },
  lookup: async (q) => { const name = (q.get('name') ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:?#].*$/, ''); if (!/^(?=.{3,120}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(name)) return { error: 'Type a site’s name, like wikipedia.org.' }; const t = performance.now(); try { const [ip] = pretend ? ['93.184.216.34'] : await dns.resolve4(name); return { name, ip, ms: performance.now() - t, place: place(ip).place }; } catch { return { error: `Nothing is called ${name}.` }; } },
  recording: (q) => { recording = q.get('on') === '1'; fs.writeFileSync(settingsFile, JSON.stringify({ recording })); return { recording }; }, forget: () => { saved.clear(); now.speed = null; return { ok: true }; },
};
const get = { checks: (q) => checks(q.has('fresh')), downloads: () => downloads.look(), report: (q) => downloads.reports.get(q.get('id')) ?? null, history: (q) => saved.range(q.get('range')) };

// Safeguard changes settings only when its button is pressed, and keeps the old ones for Undo.
const guard = new Guard(DATA, facts, pretend?.guard);
get.guard = () => guard.look(); post.safeguard = (q) => guard.on((q.get('do') ?? '').split(',')); post.undo = () => guard.undo();

// ---- The page ---------------------------------------------------------------------
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/icon.svg': ['icon.svg', 'image/svg+xml'], ...Object.fromEntries(['app.css'].map((f) => ['/' + f, [f, 'text/css; charset=utf-8']])), ...Object.fromEntries(['app.js', 'map.js', 'panel.js', 'pages.js', 'nearby.js', 'learn.js', 'parts.js', 'health.js', 'backdrop.js', 'safe.js'].map((f) => ['/' + f, [f, 'text/javascript; charset=utf-8']])) };
const made = Object.values(FILES).reduce((t, [f]) => Math.max(t, fs.statSync(path.join(here, f)).mtimeMs), 0); // an open window loads itself again after an update
const server = http.createServer(async (req, res) => {
  const host = req.headers.host; // only this PC's own address, so no website can reach in
  if ((host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) || (req.method === 'POST' ? req.headers.origin !== `http://${host}` : req.method !== 'GET') || (req.headers['sec-fetch-site'] && !/^(same-origin|none)$/.test(req.headers['sec-fetch-site']))) { res.writeHead(403).end(); return; }
  for (const [k, v] of Object.entries({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" })) res.setHeader(k, v);
  const { pathname, searchParams: q } = new URL(req.url, `http://${host}`), name = pathname.slice(1), json = (d, code = 200) => { if (!res.headersSent) res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(d)); };
  if (pathname === '/hello') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('network-monitor'); return; }
  if (pathname === '/stream' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' }); res.write(`event: all\ndata: ${JSON.stringify({ build: made, net: now.net, ring: ring.slice(0, -2), map: theMap(), near: nearList(), speed: now.speed, names: now.names, provider: now.provider, recording, trouble: now.trouble })}\n\n`);
    clients.add(res); pace(); req.on('close', () => { clients.delete(res); if (!clients.size) pace(); }); return;
  }
  if (pathname === '/air' && req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' }); res.flushHeaders(); air.listen(res); return; }
  const job = (req.method === 'POST' ? post : get); if (Object.hasOwn(job, name)) { try { const r = await job[name](q); json(r ?? { error: 'Not found.' }, r ? 200 : 404); } catch (e) { console.error(name + ':', e.message); json({ error: 'That didn’t work. Try again in a moment.' }, 500); } return; }
  if (pathname === '/wallpaper' && req.method === 'GET') { fs.readFile(pretend ? path.join(DATA, 'wallpaper') : path.join(process.env.APPDATA ?? '', 'Microsoft', 'Windows', 'Themes', 'TranscodedWallpaper'), (err, data) => { if (err) { res.writeHead(204).end(); return; } res.writeHead(200, { 'Content-Type': data[0] === 0x89 ? 'image/png' : 'image/jpeg' }).end(data); }); return; }
  if (req.method === 'GET' && Object.hasOwn(FILES, pathname)) { const [file, type] = FILES[pathname]; fs.readFile(path.join(here, file), (err, data) => { if (err) res.writeHead(500).end(); else res.writeHead(200, { 'Content-Type': type }).end(data); }); return; }
  res.writeHead(404).end();
});
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use.` : e.message); process.exit(1); });
server.listen(PORT, '127.0.0.1', () => { console.log(`Network Monitor on http://127.0.0.1:${PORT}`); open(); });
function shut() { if (closing) return; closing = true; air.close(); downloads.close(); eyes?.stdin.end(); eyes?.kill(); saved.close(); process.exit(0); }
process.on('SIGINT', shut); process.on('SIGTERM', shut);
