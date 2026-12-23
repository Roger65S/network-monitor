// The real listener (air.cs) on this PC for a few seconds. It prints shapes, never what it heard.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { check, finish } from './check.mjs';
import { ears } from '../build.mjs';
import { Air } from '../air.mjs';

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'nm-listener-')), exe = await ears(folder), child = spawn(exe, [], { stdio: ['pipe', 'pipe', 'pipe'] }), heard = []; let bad = 0, trouble = ''; child.stderr.on('data', (d) => { trouble += d; }); readline.createInterface({ input: child.stdout }).on('line', (l) => { try { heard.push(JSON.parse(l)); } catch { bad++; } });
const wait = (t) => new Promise((r) => setTimeout(r, t)), until = async (f, t = 9000) => { const end = Date.now() + t; while (!f() && Date.now() < end) await wait(100); return f(); };
check('it reports', await until(() => heard.length >= 4)); const o = heard.at(-1), id = /^([0-9A-F]{2}-){5}[0-9A-F]{2}$/; check('says how Wi-Fi is', o.wifi === null || ['off', 'blocked'].includes(o.wifi) || (Array.isArray(o.wifi) && o.wifi.every((w) => id.test(w.id) && w.db < 0 && w.db > -120 && w.mhz > 2400 && w.mhz < 7200 && [20, 40, 80, 160, 320].includes(w.width)))); check('says how Bluetooth is', ['on', 'off'].includes(o.radio) && o.bluetooth.every((b) => id.test(b.id) && b.db < 20 && b.db > -120 && b.offers.every((x) => /^[0-9a-f]{4}$/.test(x)))); const l = new Air().read(o); check('the rules can use it', Array.isArray(l.wifi.list) && Array.isArray(l.bluetooth.list));
const gone = new Promise((r) => child.on('close', () => r(true))); child.stdin.end(); check('it stops when asked', await Promise.race([gone, wait(3000).then(() => false)])); check('no trouble along the way', !bad && !trouble, trouble.slice(0, 200)); child.kill(); await wait(300); fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); finish();
