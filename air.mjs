// Makes sense of what air.cs hears: what a Bluetooth device probably is, roughly how near it is,
// and which Wi-Fi networks share the same air. Everything stays in memory while the Nearby page
// is open, and is forgotten when it closes.
import { spawn } from 'node:child_process';
import readline from 'node:readline';

// Company and service numbers from the Bluetooth SIG's public lists.
const MAKERS = { 0x4c: 'Apple', 0x06: 'Microsoft', 0x75: 'Samsung', 0xe0: 'Google', 0x18e: 'Google', 0x171: 'Amazon', 0x58e: 'Meta', 0x1ab: 'Meta', 0x87: 'Garmin', 0x9e: 'Bose', 0x12d: 'Sony', 0x57: 'Harman (JBL)', 0xc4: 'LG', 0x1da: 'Logitech', 0x67c: 'Tile', 0x5a7: 'Sonos', 0x60f: 'Philips Hue', 0x7a2: 'Roku', 0x65: 'HP', 0x1a9: 'Canon', 0x40: 'Epson', 0x7d0: 'Tuya', 0x38f: 'Xiaomi', 0x27d: 'Huawei', 0x553: 'Nintendo', 0x67: 'Jabra', 0x89: 'GN Hearing', 0xcc: 'Beats', 0x1d1: 'August', 0x13b: 'Allegion (Schlage)', 0xbde: 'Yale', 0x22b: 'Tesla', 0xa12: 'Dyson', 0x768: 'Peloton', 0x2b2: 'Oura', 0x304: 'Oura', 0x494: 'Sennheiser', 0x7c9: 'Skullcandy', 0x58: 'Vizio', 0xbc6: 'TCL', 0x7d6: 'ecobee', 0xcc2: 'Anker', 0x08: 'Motorola', 0x72f: 'OnePlus', 0x55d: 'Valve', 0x68e: 'Razer', 0x3ff: 'Withings', 0x20e: 'Omron', 0x600: 'iRobot', 0xc4f: 'Shark Ninja', 0x1dd: 'Philips', 0x4de: 'Lutron', 0x2c5: 'Lenovo', 0x41e: 'Dell', 0x157: 'Amazfit', 0x6b: 'Polar', 0xd1: 'Polar', 0x2f2: 'GoPro', 0x1b5: 'Nest', 0x78: 'Nike', 0x969: 'SwitchBot' };
const PARTS = { 0x59: 'Nordic Semiconductor', 0x2e5: 'Espressif', 0x0d: 'Texas Instruments', 0x02: 'Intel', 0x0f: 'Broadcom', 0x1d: 'Qualcomm', 0x131: 'Cypress', 0x2ff: 'Silicon Labs', 0x2b0: 'Bestechnic' }; // they make the radio inside, not the device
const BY_SERVICE = { feb8: 'Meta', feed: 'Tile', feec: 'Tile', fd5a: 'Samsung', fd59: 'Samsung', fd69: 'Samsung', feaf: 'Nest', fe95: 'Xiaomi', fe0f: 'Philips Hue', fe07: 'Sonos', febe: 'Bose', fe03: 'Amazon', fe78: 'HP', fdf7: 'HP', fe61: 'Logitech', fe65: 'Chipolo', fe24: 'August', fcb2: 'Apple', fcf1: 'Google', fef3: 'Google' };
const OFFERS = { '180f': 'How full its battery is', '180a': 'Its model and version', '1812': 'Typing, pointing or game controls', '180d': 'Health readings', '1808': 'Health readings', '1810': 'Health readings', '1822': 'Health readings', '1816': 'Exercise readings', '1814': 'Exercise readings', '1826': 'Exercise readings', '181a': 'Temperature or air readings', '1805': 'The time', '184e': 'Sound', '1844': 'Volume', '1853': 'Sound', '1854': 'Hearing aid sound', fe2c: 'One-tap pairing with Android phones', feaa: 'A beacon for phone apps', fef3: 'Sharing with nearby Android devices', fcf6: 'Setting up a smart home device', fd6f: 'Exposure notices' };
const APPLE = { '02': ['Beacon', 'A small sender that tells phone apps where they are, often in shops.'], '05': ['Phone, tablet or computer', 'Its owner is sending something with AirDrop.'], '06': ['Smart home device', 'Works with Apple Home.'], '07': ['Earbuds or headphones', 'AirPods or Beats.'], '09': ['TV or speaker', 'Shows or plays what Apple devices send it.'], '0b': ['Watch', 'An Apple Watch.'], '0c': ['Phone, tablet or computer', 'It lets its owner carry on on another device.'], '0d': ['Phone, tablet or computer', 'It’s looking for a hotspot.'], '0e': ['Phone or tablet', 'It’s offering its hotspot.'], '0f': ['Phone, tablet or computer', ''], '10': ['Phone, tablet, watch or computer', 'Apple devices say this much to each other, and no more.'], '12': ['Something in Find My', 'An AirTag, or an Apple device that’s asleep. It calls out so its owner can find it.'] };
const HOMEKIT = { 2: 'Smart home hub', 3: 'Fan', 4: 'Garage door', 5: 'Light', 6: 'Door lock', 7: 'Smart plug', 8: 'Switch', 9: 'Thermostat', 10: 'Sensor', 11: 'Alarm', 17: 'Camera', 18: 'Doorbell' };
const WINDOWS = { 1: 'Game console', 6: 'Phone', 7: 'Tablet', 8: 'Phone or tablet', 9: 'Computer', 12: 'Computer', 14: 'Big screen', 15: 'Laptop', 16: 'Tablet' };
const LOOKS = { 1: 'Phone', 2: 'Computer', 3: 'Watch', 4: 'Clock', 5: 'Screen', 6: 'Remote control', 7: 'Smart glasses', 8: 'Tracker tag', 9: 'Tracker tag', 10: 'Media player', 12: 'Thermometer', 13: 'Health device', 14: 'Health device', 16: 'Health device', 17: 'Exercise sensor', 18: 'Exercise sensor', 20: 'Network device', 21: 'Sensor', 22: 'Light', 23: 'Fan', 24: 'Heating or cooling', 28: 'Door lock', 33: 'Speaker', 37: 'Earbuds or headphones', 49: 'Health device', 50: 'Health device', 51: 'Exercise sensor', 52: 'Health device' }, HANDS = { 961: 'Keyboard', 962: 'Mouse', 963: 'Game controller', 964: 'Game controller', 969: 'Touchpad' };
const WORDS = [[/\b(tv|bravia|roku|chromecast|fire ?stick|webos)\b/i, 'TV'], [/watch|\bband\b|fitbit|forerunner|fenix/i, 'Watch'], [/buds|pods|head(phone|set)|earphone|\bw[hf]-|quietcomfort|\bqc ?\d/i, 'Earbuds or headphones'], [/speaker|soundbar|soundlink|\bflip \d|\bcharge \d|boombox|sonos/i, 'Speaker'], [/print|envy|deskjet|officejet|laserjet|epson|pixma|\bet-\d/i, 'Printer'], [/quest|\bvr\b/i, 'VR headset'], [/keyboard|\bkeys\b/i, 'Keyboard'], [/mouse|\bmx \w+/i, 'Mouse'], [/controller|joy-?con|gamepad/i, 'Game controller'], [/lock|schlage/i, 'Door lock'], [/bulb|light|\bhue\b|lamp|\bled\b/i, 'Light'], [/iphone|galaxy s|pixel \d|phone/i, 'Phone'], [/ipad|\btab\b|tablet/i, 'Tablet'], [/laptop|macbook|desktop|\bpc\b|thinkpad/i, 'Computer'], [/\b(tag|tile)\b/i, 'Tracker tag'], [/car|tesla|toyota|honda|ford/i, 'Car'], [/thermostat|ecobee|\bnest\b/i, 'Thermostat'], [/scale|pressure|glucose|oxi/i, 'Health device'], [/cam(era)?\b|doorbell/i, 'Camera']];

const USUAL = { Nest: 'Smart home device', Tuya: 'Smart home device', SwitchBot: 'Smart home device', ecobee: 'Thermostat', Lutron: 'Switch', 'Philips Hue': 'Light', Sonos: 'Speaker', Roku: 'TV', Vizio: 'TV', TCL: 'TV', Garmin: 'Watch', Amazfit: 'Watch', Nintendo: 'Game console', Tesla: 'Car', Bose: 'Earbuds, headphones or speaker', 'Harman (JBL)': 'Earbuds, headphones or speaker', Jabra: 'Earbuds or headphones', Beats: 'Earbuds or headphones', Skullcandy: 'Earbuds or headphones', Sennheiser: 'Earbuds or headphones', Oura: 'Ring', iRobot: 'Robot vacuum', Tile: 'Tracker tag', Chipolo: 'Tracker tag', August: 'Door lock', Yale: 'Door lock', 'Allegion (Schlage)': 'Door lock', HP: 'Printer', Canon: 'Printer', Epson: 'Printer', Logitech: 'Keyboard, mouse or controller', GoPro: 'Camera', Withings: 'Health device', Omron: 'Health device', Peloton: 'Exercise sensor', Polar: 'Exercise sensor', Meta: 'VR headset or smart glasses' }; // when the maker is all it says
const clean = (s) => String(s ?? '').replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 60);
// What a device probably is, from the little it says: [kind, a few more words, its maker].
export function guess(d) {
  const name = clean(d.name), bytes = d.bytes ?? '', offers = d.offers ?? [], maker = MAKERS[d.company] ?? offers.map((o) => BY_SERVICE[o]).find(Boolean) ?? '', has = (...l) => l.some((o) => offers.includes(o)); let kind = '', more = '';
  if (d.company === 0x4c) { const said = bytes.split(',').map((x) => [x.slice(0, 2), x]), best = ['07', '0b', '06', '09', '02', '0e', '05', '0c', '0d', '10', '0f', '12'].map((t) => said.find(([x]) => x === t)).find(Boolean); if (best) { [kind, more] = APPLE[best[0]]; if (best[0] === '06') kind = HOMEKIT[parseInt(best[1].slice(18, 20), 16)] ?? kind; } }
  if (d.company === 6 && bytes.startsWith('01')) { kind = WINDOWS[parseInt(bytes.slice(2, 4), 16) & 31] ?? 'Computer'; more = 'Ready to share with other Windows PCs.'; } if (d.company === 6 && bytes.startsWith('03')) { kind = 'Something to pair'; more = 'It’s asking to be connected, like a new mouse or earbuds.'; }
  if (!kind || kind === 'Something to pair') kind = HANDS[d.look] || LOOKS[d.look >> 6] || WORDS.find(([w]) => w.test(name))?.[1] || kind;
  if (!kind) kind = has('feed', 'feec', 'fd5a', 'fe65') ? 'Tracker tag' : has('180d', '1808', '1810', '1822') ? 'Health device' : has('1816', '1814', '1826') ? 'Exercise sensor' : has('1812') ? 'Keyboard, mouse or controller' : has('fe2c', '184e', '1853') ? 'Earbuds, headphones or speaker' : has('feaa') ? 'Beacon' : has('fef3') ? 'Phone or tablet' : '';
  if (!kind) kind = USUAL[maker] ?? '';
  return { kind, more, maker, part: maker ? '' : PARTS[d.company] ?? '' };
}

// Signal to nearness. Walls, pockets and bodies weaken radio, so these are bands, not distances.
const BANDS = { bluetooth: [-55, -68, -82], wifi: [-45, -60, -75] };
export function near(db, what, was) { const l = BANDS[what], at = l.findIndex((edge) => db >= edge), n = at < 0 ? 3 : at; if (was == null || n === was) return n; const edge = l[Math.min(n, was)]; return Math.abs(db - edge) < 3 ? was : n; } // it has to mean it before it moves
export const strength = (db) => Math.round(Math.max(0, Math.min(100, (db + 100) * 2)));

export const channel = (mhz) => mhz >= 5945 ? ['6 GHz', Math.round((mhz - 5950) / 5)] : mhz >= 5000 ? ['5 GHz', Math.round((mhz - 5000) / 5)] : ['2.4 GHz', mhz === 2484 ? 14 : Math.round((mhz - 2407) / 5)];
const middle = (band, ch) => (band === '6 GHz' ? 5950 : band === '5 GHz' ? 5000 : 2407) + ch * 5, box = (id) => id.slice(3, 14); // one router's networks have nearly the same number
export function networks(list) {
  const radios = list.map((w) => { const [band, ch] = channel(w.mhz), width = w.width || 20, mid = w.centre ? middle(band, w.centre) : w.mhz; return { ...w, name: clean(w.name), maker: clean(w.maker), model: clean(w.model), band, channel: ch, width, from: mid - width / 2, to: mid + width / 2 }; }), all = new Map();
  for (const r of radios) { const key = r.name ? 'n:' + r.name : 'h:' + r.id; if (!all.has(key)) all.set(key, []); all.get(key).push(r); }
  return [...all].map(([id, l]) => {
    l.sort((a, b) => b.mine - a.mine || b.db - a.db); const r = l[0], boxes = new Set(radios.filter((x) => !l.includes(x) && box(x.id) !== box(r.id) && x.band === r.band && x.db > -86 && x.from < r.to && x.to > r.from).map((x) => box(x.id))), others = boxes.size;
    const crowd = r.busy > 60 || others > 6 ? 'crowded' : r.busy > 30 || others > 2 ? 'some' : 'quiet';
    return { id, name: r.name, mine: r.mine, db: r.db, lock: r.lock, maker: r.maker, model: r.model, others, crowd, radios: l.map(({ id, mine, db, band, channel, width, from, to, gen, people, busy, up }) => ({ id, mine, db, band, channel, width, from, to, gen, people, busy, up })) };
  });
}

export class Air {
  #child = null; #clients = new Set(); #last = null; #known = new Map(); #stop = null; #at = 0;
  constructor(command) { this.command = command; }
  listen(res) {
    clearTimeout(this.#stop); this.#clients.add(res); if (this.#last) this.#tell(res, this.#last); if (!this.#child) this.#start();
    res.on('close', () => { this.#clients.delete(res); if (!this.#clients.size) this.#stop = setTimeout(() => this.close(), 1500); });
  }
  #tell(res, d) { res.write(`data: ${JSON.stringify(d)}\n\n`); }
  #all(d) { this.#last = d; for (const c of this.#clients) this.#tell(c, d); }
  async #start() {
    const at = ++this.#at; let command, args; try { [command, args] = await this.command(); } catch (e) { console.error(e.message); this.#all({ trouble: 'The part that listens couldn’t be built.' }); return; }
    if (at !== this.#at || !this.#clients.size) return; const child = this.#child = spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); child.stdin.on('error', () => { }); child.on('error', () => { });
    readline.createInterface({ input: child.stdout }).on('line', (l) => { if (child !== this.#child) return; let o; try { o = JSON.parse(l); } catch { return; } this.#all(this.read(o)); });
    child.on('close', () => { if (child !== this.#child) return; this.#child = null; if (this.#clients.size) { this.#all({ trouble: 'It stopped listening. Starting again…' }); setTimeout(() => { if (this.#clients.size && !this.#child) this.#start(); }, 3000); } });
  }
  #follow(id, db, what, at) { // when it was first heard, and how strong it has been
    let k = this.#known.get(id); if (!k) this.#known.set(id, k = { first: at, trail: [], near: null }); k.last = at; k.near = near(db, what, k.near); k.trail.push([at, strength(db)]); if (k.trail.length > 90) k.trail.shift(); return { near: k.near, strength: strength(db), first: k.first, trail: k.trail };
  }
  read(o, at = Date.now()) {
    const wifi = Array.isArray(o.wifi) ? networks(o.wifi).map((n) => ({ ...n, ...this.#follow('w' + n.id, n.db, 'wifi', at) })) : [], paired = new Map((o.paired ?? []).map((p) => [p.id, p]));
    const bluetooth = (o.bluetooth ?? []).map((d) => { const p = paired.get(d.id); if (p) paired.delete(d.id); const name = clean(p?.name || d.name), g = guess({ ...d, name }); return { id: d.id, name, ...g, db: d.db, steady: d.steady, connect: d.connect, mine: !!p, on: p?.on ?? false, offers: [...new Set((d.offers ?? []).map((x) => OFFERS[x]).filter(Boolean))], code: d.company, look: d.look, ...this.#follow('b' + d.id, d.db, 'bluetooth', at) }; });
    for (const [id, k] of this.#known) if (at - k.last > 120_000) this.#known.delete(id);
    const quiet = [...paired.values()].map((p) => ({ id: p.id, name: clean(p.name), ...guess({ name: p.name }), mine: true, on: p.on }));
    return { wifi: { state: o.wifi === null ? 'none' : Array.isArray(o.wifi) ? 'on' : o.wifi, list: wifi }, bluetooth: { state: o.radio, list: bluetooth, quiet } };
  }
  close() { this.#at++; clearTimeout(this.#stop); const c = this.#child; this.#child = null; this.#last = null; this.#known.clear(); c?.stdin.end(); c?.kill(); }
}
