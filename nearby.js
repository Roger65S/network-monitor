// The Nearby page: what this PC can pick up through the air. Bluetooth devices sit on a floor
// seen from above, nearer the middle when their signal is stronger. Wi-Fi networks are drawn on
// the channels they use, so sharing shows as overlap.
import { h, s, icon, chart, button, ask, ago } from './parts.js';

let state, learn, guard; export const setup = (st, go, lesson, safe) => { state = st; learn = lesson; guard = safe; };
const CARE = { speaker: 'speaker', phone: 'phone', ears: 'ears', watch: 'ears', tag: 'ears', tv: 'tv' };
const FAR = { bluetooth: ['Within reach', 'Same room', 'A room or two away', 'Farther off'], wifi: ['Same room', 'A room away', 'Across the home, or next door', 'Farther off'] }, FEET = { bluetooth: ['3 feet or less', '3 to 15 feet', '15 to 50 feet', 'more than 50 feet, or behind walls'], wifi: ['15 feet or less', '15 to 40 feet', '40 to 100 feet', 'more than 100 feet, or behind walls'] };
const WORD = ['Very strong', 'Strong', 'Fair', 'Weak'], named = () => JSON.parse(localStorage.getItem('named') ?? '{}'), short = (t) => t.length > 22 ? t.slice(0, 21) + '…' : t;
const PIC = [[/^TV|screen/i, 'tv'], [/Watch|Ring/, 'watch'], [/Earbuds|headphones/i, 'ears'], [/Speaker/, 'speaker'], [/Printer/, 'printer'], [/Phone|Tablet/, 'phone'], [/Computer|Laptop/, 'pc'], [/VR|glasses/, 'headset'], [/lock/i, 'lock'], [/Light/, 'bulb'], [/Tracker|Find My|Beacon/, 'tag'], [/Keyboard|Mouse|ontrol|Touchpad|Game/, 'pad'], [/Smart|Therm|plug|Switch|Sensor|Camera|Doorbell|Fan|vacuum|Heating/, 'home']], picture = (d) => PIC.find(([w]) => w.test(d.kind))?.[1] ?? 'radio';
const label = (d) => d.called || d.name || (d.maker ? `${d.maker} device` : d.kind || 'Unknown device'), what = (d) => [d.kind, d.maker && !label(d).includes(d.maker) ? `by ${d.maker}` : ''].filter(Boolean).join(' ') || 'Doesn’t say what it is', netName = (n) => n.name || 'Hidden network';
const bars = (n) => h('span.bars', { 'data-n': 4 - n, role: 'img', 'aria-label': WORD[n] + ' signal' }, h('i'), h('i'), h('i'), h('i'));

const LOCKS = {
  'WPA3': ['good', 'The newest lock. Guessing the password from outside doesn’t work.'], 'WPA2/WPA3': ['good', 'Newer devices get the newest lock. Older ones still get a good one.'], 'WPA2': ['good', 'A good lock, as long as the password is long and not a common word.'], 'Work sign-in': ['good', 'Everyone signs in with their own name, like at an office or school.'], 'Private open': ['info', 'No password, but each device’s traffic is still scrambled.'],
  'WPA': ['care', 'An old lock with known holes. The router should be set to WPA2 or WPA3.'], 'WEP': ['stop', 'This lock was broken 20 years ago. Anyone can open it in minutes.'], 'Open': ['care', 'No lock. Anyone near can read whatever isn’t locked by the website or app itself.'],
};
const BAND = { '2.4 GHz': 'Slower, but it reaches farthest and through walls. Microwaves and Bluetooth use it too.', '5 GHz': 'Fast, with much more space. Walls weaken it sooner.', '6 GHz': 'The newest and emptiest. Fastest up close, and walls stop it soonest.' }, SPAN = { '2.4 GHz': [2400, 2484, [1, 6, 11]], '5 GHz': [5160, 5895, [36, 52, 100, 124, 149, 165]], '6 GHz': [5945, 7125, [1, 37, 69, 101, 133, 165, 197, 229]] }, mid = (b, c) => (b === '6 GHz' ? 5950 : b === '5 GHz' ? 5000 : 2407) + c * 5;
const CROWD = { quiet: ['good', 'Quiet'], some: ['info', 'Some company'], crowded: ['care', 'Crowded'] }, GEN = { 4: '2009', 5: '2014', 6: '2019', 7: '2024' }, many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`, days = (sec) => sec < 7200 ? 'under two hours' : sec < 172800 ? `${Math.round(sec / 3600)} hours` : `${Math.round(sec / 86400)} days`, lasted = (t) => { const m = Math.floor((Date.now() - t) / 60_000); return m < 1 ? 'Under a minute' : many(m, 'minute'); };

export function nearby(box) {
  let kind = localStorage.getItem('air') === 'wifi' ? 'wifi' : 'bluetooth', data = null, chosen = null, stream = null, gone = false; const rows = new Map(), dots = new Map(), turn = new Map(); let order = 0;
  const tabs = h('div.tabs', { role: 'group', 'aria-label': 'What to show' }, [['bluetooth', 'Bluetooth devices'], ['wifi', 'Wi-Fi networks']].map(([k, t]) => h('button', { type: 'button', text: t, 'aria-pressed': String(k === kind), onclick: (e) => { if (k === kind) return; kind = k; localStorage.setItem('air', k); chosen = null; for (const b of tabs.children) b.setAttribute('aria-pressed', String(b === e.target)); rows.clear(); list.replaceChildren(); aside(); draw(); } })));
  const sum = h('p.note', { role: 'status', text: 'Listening…' }), scene = h('div.scene'), list = h('ul.files.air'), side = h('aside.beside'), more = h('p.note.after', { text: 'Phones on mobile data, walkie-talkies, garage remotes and car keys use other radio waves. This PC can only hear those with a separate USB radio receiver.' });
  box.append(h('div.ptitle', {}, h('div', {}, h('h2', { text: 'Nearby' }), h('p', { text: 'What your PC can pick up through the air. It only listens while this page is open, and doesn’t keep a list of who was here.' })), tabs), h('div.split', {}, h('div', {}, sum, scene, list, more), h('div.stack', {}, side)));

  const items = () => { const d = data?.[kind]; if (!d) return []; if (kind === 'wifi') return d.list; const mine = named(); return d.list.map((x) => ({ ...x, called: mine[x.id] ?? '' })); };
  const pick = (id) => { chosen = id; aside(); draw(); if (innerWidth <= 1120) side.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); side.querySelector('h2')?.focus({ preventScroll: true }); };

  // ---- The floor: how near each Bluetooth device seems --------------------------------
  const W = 720, H = 400, RINGS = [.3, .55, .79, 1], ring = (r, cls) => s('ellipse', { cx: W / 2, cy: H / 2, rx: r * 330, ry: r * 178, class: cls }), out = (db) => { const at = [[-35, .15], [-55, .3], [-68, .55], [-82, .79], [-98, .98]]; if (db >= -35) return .15; for (let i = 1; i < at.length; i++) if (db >= at[i][0]) { const [a, x] = at[i - 1], [b, y] = at[i]; return x + (a - db) / (a - b) * (y - x); } return .98; };
  const floor = h('div.floor'), wave = s('g'), names = h('div'); floor.append(s('svg', { viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, ...[3, 2, 1, 0].map((i) => ring(RINGS[i], 'ring r' + i)), wave, ...RINGS.map((r, i) => { const t = s('text', { x: W / 2, y: H / 2 + r * 178 - 7, class: 'ringname' }); t.textContent = FAR.bluetooth[i]; return t; })), h('span.me', { title: 'This PC' }, icon('pc')), names);
  function drawFloor(l) {
    const show = [...l].sort((a, b) => !!b.mine - !!a.mine || b.db - a.db).slice(0, 36), w = floor.clientWidth || W, k = w / W, at = [], words = RINGS.map((r) => (H / 2 + r * 178 - 11) * k);
    for (const d of show) { if (!turn.has(d.id)) turn.set(d.id, order++ * 2.39996 + .5); let a = turn.get(d.id); const r = out(d.db); let x, y; for (let i = 0; i < 40; i++) { x = (W / 2 + Math.cos(a) * r * 330) * k; y = (H / 2 + Math.sin(a) * r * 178) * k; if (!at.some((p) => Math.hypot(p.x - x, p.y - y) < 40) && !words.some((t) => Math.abs(t - y) < 24 && Math.abs(x - w / 2) < 72)) break; a += .16; } turn.set(d.id, a); at.push({ d, x, y }); }
    const live = new Set(show.map((d) => d.id)); for (const [id, e] of dots) if (!live.has(id)) { e.remove(); dots.delete(id); }
    const taken = at.map((p) => [p.x - 18, p.y - 18, p.x + 18, p.y + 18]); taken.push([w / 2 - 22, H * k / 2 - 22, w / 2 + 22, H * k / 2 + 22], ...words.map((t) => [w / 2 - 54, t - 7, w / 2 + 54, t + 7]));
    for (const { d, x, y } of at) {
      let e = dots.get(d.id); if (!e) { e = h('button.blip', { type: 'button', tabindex: '-1', 'aria-hidden': 'true', onclick: () => pick(d.id) }, h('span')); dots.set(d.id, e); names.append(e); }
      const t = label(d), pic = picture(d); if (e.dataset.pic !== pic) { e.dataset.pic = pic; e.querySelector('.icon')?.remove(); e.prepend(icon(pic)); } e.style.left = x / w * 100 + '%'; e.style.top = y / (H * k) * 100 + '%'; e.title = `${t}. ${what(d)}`; e.toggleAttribute('data-mine', !!(d.mine || d.called)); e.toggleAttribute('data-on', d.id === chosen);
      const half = Math.min(short(t).length * 3.3, 78) + 4, spot = [x - half, y + 18, x + half, y + 36], fits = (d.name || d.called || d.id === chosen) && spot[0] > 0 && spot[2] < w && !taken.some((q) => q[0] < spot[2] && q[2] > spot[0] && q[1] < spot[3] && q[3] > spot[1]); e.lastChild.textContent = fits ? short(t) : ''; if (fits) taken.push(spot);
    }
    wave.replaceChildren(ring(1, 'wave')); // one ripple each time it hears an update
  }

  // ---- The channels: who shares the air ------------------------------------------------
  function drawAir(l) {
    const w = Math.max(320, scene.clientWidth - 40), all = l.flatMap((n) => n.radios.map((r) => ({ n, r }))); return Object.entries(SPAN).filter(([b]) => all.some((x) => x.r.band === b)).map(([b, [from, to, marks]]) => {
      const here = all.filter((x) => x.r.band === b).sort((p, q) => (p.n.id === chosen) - (q.n.id === chosen) || p.n.mine - q.n.mine || q.r.db - p.r.db), T = 112, X = (f) => (f - from) / (to - from) * w, Y = (db) => T - 8 - Math.max(6, Math.min(1, (db + 97) / 60) * (T - 32)), svg = s('svg', { viewBox: `0 0 ${w} ${T + 18}`, 'aria-hidden': 'true' }), put = []; svg.append(s('path', { d: `M0 ${T - 7.5}H${w}`, class: 'rule' }));
      for (const c of marks) { const t = s('text', { x: X(mid(b, c)), y: T + 10, class: 'chan' }); t.textContent = c; svg.append(t); }
      for (const { n, r } of here) { const a = X(r.from), z = X(r.to), y = Y(r.db), soft = Math.min(9, (z - a) / 3), hump = s('path', { d: `M${a} ${T - 8}C${a + soft} ${T - 8} ${a + soft * .4} ${y} ${a + soft * 1.6} ${y}H${z - soft * 1.6}C${z - soft * .4} ${y} ${z - soft} ${T - 8} ${z} ${T - 8}Z`, class: 'hump' + (n.id === chosen ? ' on' : n.mine ? ' mine' : '') }), t = s('title'); t.textContent = `${netName(n)}, channel ${r.channel}, ${WORD[wordFor(r.db)].toLowerCase()} signal`; hump.append(t); hump.addEventListener('click', () => pick(n.id)); svg.append(hump); }
      for (const { n, r } of [...here].reverse()) { const text = short(netName(n)), half = text.length * 3.1 + 3, x = Math.max(half, Math.min(w - half, X((r.from + r.to) / 2))), y = Y(r.db) - 5; if (put.some((q) => Math.abs(q[0] - x) < q[2] + half && Math.abs(q[1] - y) < 13) || (!n.name && n.id !== chosen)) continue; put.push([x, y, half]); const t = s('text', { x, y, class: 'who' + (n.id === chosen || n.mine ? ' strong' : '') }); t.textContent = text; svg.append(t); }
      return h('section.band', {}, h('h3', {}, b, h('small', { text: BAND[b].split('. ')[0] + '.' })), svg);
    });
  }
  const wordFor = (db) => db >= -55 ? 0 : db >= -67 ? 1 : db >= -78 ? 2 : 3;

  // ---- The list -----------------------------------------------------------------------
  function drawList(l) {
    const wifi = kind === 'wifi', sorted = [...l].sort((a, b) => !!(b.mine || b.called) - !!(a.mine || a.called) || a.near - b.near || (rows.get(a.id)?.n ?? 1e9) - (rows.get(b.id)?.n ?? 1e9)), live = new Set(l.map((x) => x.id)); for (const [id, r] of rows) if (!live.has(id)) { r.e.remove(); rows.delete(id); }
    sorted.forEach((x, i) => {
      let r = rows.get(x.id); if (!r) { const e = h('li', {}, h('button', { type: 'button', onclick: () => pick(x.id) }, h('span.pic'), h('span.what', {}, h('b'), h('small')), h('span.from'), h('span.sig'))); rows.set(x.id, r = { e, n: rows.size, was: '' }); }
      const d = wifi ? { pic: 'wifi', a: netName(x), b: `${x.lock === 'Open' ? 'No lock' : x.lock}, ${[...new Set(x.radios.map((q) => q.band))].sort().join(' and ')}`, tag: x.mine ? 'You’re on this' : '' } : { pic: picture(x), a: label(x), b: what(x), tag: x.mine ? 'Yours' : x.called ? 'You named it' : '' }, now = JSON.stringify([d, x.near, x.id === chosen]);
      if (now !== r.was) { r.was = now; const [pic, about, from, sig] = r.e.firstChild.children; pic.replaceChildren(icon(d.pic)); about.children[0].textContent = d.a; about.children[1].textContent = d.b; from.replaceChildren(...[d.tag && h('span.pill', { text: d.tag }), h('span', { text: FAR[kind][x.near] })].filter(Boolean)); sig.replaceChildren(bars(x.near)); r.e.firstChild.setAttribute('aria-pressed', String(x.id === chosen)); }
      if (list.children[i] !== r.e) { const had = r.e.contains(document.activeElement); list.insertBefore(r.e, list.children[i] ?? null); if (had) r.e.firstChild.focus({ preventScroll: true }); }
    });
    list.hidden = !l.length;
  }

  // ---- The details --------------------------------------------------------------------
  const tell = (k, v, why, level) => h('li', {}, h('div', {}, h('span', { text: k }), h('b', level ? { 'data-level': level } : {}, v)), why && h('p', { text: why }));
  const graph = (x) => chart({ label: 'Signal strength', series: [{ name: 'Signal', color: 'down', values: x.trail }], from: Math.min(x.trail[0][0], Date.now() - 60_000), to: x.trail.at(-1)[0], format: (v) => `${Math.round(v)}%`, height: 74, floor: 60 });
  function whose(d) {
    if (d.mine) return `Yours. It’s paired with this PC${d.on ? ' and connected' : ''}.`; if (d.called) return `You named it “${d.called}”.`; if (d.name) return `It calls itself “${d.name}”. The owner or the maker picked that name.`;
    return d.steady === false ? 'It won’t say, on purpose. It keeps changing its ID so nobody can follow it around.' : `It doesn’t say. ${d.maker ? `If you own something by ${d.maker}, turn` : 'Turn'} yours off and see if this one disappears.`;
  }
  function deviceFacts(d) {
    return [d.kind && tell('Probably', d.kind, d.more), (d.maker || d.part) && tell(d.maker ? 'Maker' : 'Radio inside by', d.maker || d.part), tell('How near', FAR.bluetooth[d.near], `Roughly ${FEET.bluetooth[d.near]}. It’s a guess from the signal: a wall, a pocket or a hand makes things seem farther. The direction can’t be known.`), tell('Signal', WORD[d.near], d.trail.length > 5 && 'Walk around with the device. If this line moves with you, you’ve found it.'),
      tell('Around for', lasted(d.first), 'Since you opened this page.'), tell('Its ID', d.steady ? 'Stays the same' : 'Keeps changing', d.steady ? 'Most things that stay put, like speakers and locks, do this.' : 'Phones, watches and earbuds do this for privacy. After it changes, the same device shows up here as a new one.'), tell('Can be connected to', d.connect ? 'Yes' : 'No, it only calls out'), d.offers.length > 0 && tell('It offers', d.offers.map((o, i) => i ? o[0].toLowerCase() + o.slice(1) : o).join(', ')),
      state.detail && tell('For experts', h('span.mono', { text: `${d.id}, ${d.db} dBm` }), `Maker code ${d.code < 0 ? 'not given' : '0x' + d.code.toString(16).padStart(4, '0')}. −40 dBm is very strong, −90 is barely there.`)];
  }
  function netFacts(n) {
    const r = n.radios[0], [lv, about] = LOCKS[n.lock] ?? ['unknown', ''], [cl, ct] = CROWD[n.crowd];
    return [tell('Lock', n.lock === 'Open' ? 'None' : n.lock, about, lv), tell('Band', r.band, BAND[r.band]), tell('Channel', `${r.channel}, ${r.width} MHz wide`, r.width > 20 ? 'A wider channel carries more at once, and overlaps more neighbors.' : 'Narrow. It carries less, and stays out of the neighbors’ way.'), tell('How crowded', ct, `${n.others ? `${many(n.others, 'other router')} ${n.others === 1 ? 'uses' : 'use'} some of the same air` : 'Nobody else near uses this air'}${r.busy >= 0 ? `, and it’s busy ${r.busy}% of the time` : ''}.${n.crowd === 'crowded' ? ' They take turns, so everyone gets less.' : ''}`, cl),
      tell('How near', FAR.wifi[n.near], `Roughly ${FEET.wifi[n.near]}, guessed from the signal.`), r.people >= 0 && tell('Devices on it', String(r.people), 'The router announces this number to everyone. It doesn’t say who they are.'), r.gen > 0 && tell('Generation', `Wi-Fi ${r.gen}`, `Around since ${GEN[r.gen]}.${r.gen < 7 ? ' Newer ones share the air better.' : ' The newest there is.'}`), (n.maker || n.model) && tell('Router', [n.maker, n.model].filter(Boolean).join(' ')), r.up > 60 && tell('Running for', days(r.up), 'Since the router last restarted.'),
      n.radios.length > 1 && h('li', {}, h('div', {}, h('span', { text: 'All its radios' })), h('table.radios', {}, h('tbody', {}, n.radios.map((q) => h('tr', {}, h('td', { text: q.band }), h('td', { text: `Channel ${q.channel}` }), h('td', { text: WORD[wordFor(q.db)] + (q.mine ? ', yours' : '') }), state.detail && h('td.mono', { text: `${q.db} dBm` })))))), state.detail && tell('For experts', h('span.mono', { text: `${r.id}, ${r.db} dBm` }), 'The router’s radio number, and its exact signal. −40 dBm is very strong, −90 is barely there.')];
  }
  const facts = h('ul.tells'), trail = h('div'), who = h('p'); let head = null;
  function aside() {
    head = null; if (!chosen) { side.replaceChildren(h('div.empty', {}, icon(kind === 'wifi' ? 'wifi' : 'radio'), h('b', { text: kind === 'wifi' ? 'Click a network' : 'Click a device' }), h('p', { text: kind === 'wifi' ? 'See how it’s locked, how crowded its channel is, and how near it is.' : 'See what it probably is, how near it is, and what it says about itself.' })), h('div.acts.mid', {}, button('How radio works', () => learn('air'), 'link'))); return; }
    const x = items().find((d) => d.id === chosen); if (!x) return; head = h('h2', { tabindex: '-1' }); const parts = [head]; if (kind === 'bluetooth') parts.push(h('div.whose', {}, h('h3', { text: 'Whose is it?' }), who)); parts.push(h('h3', { text: 'Signal, last few minutes' }), trail);
    if (kind === 'bluetooth' && x.steady && !x.mine) { const field = h('input', { type: 'text', maxlength: '40', value: x.called, placeholder: 'Like “Kitchen speaker”', 'aria-label': 'Your name for this device' }), save = (e) => { e.preventDefault(); const all = named(), v = field.value.trim(); if (v) all[chosen] = v; else delete all[chosen]; localStorage.setItem('named', JSON.stringify(all)); draw(); said.textContent = v ? 'Saved on this PC.' : 'Name removed.'; }, said = h('small', { role: 'status' }); parts.push(h('form.naming', { onsubmit: save }, h('b', { text: 'Know this one? Give it a name' }), h('div.inline', {}, field, h('button', { type: 'submit', text: 'Save' })), said)); }
    side.replaceChildren(...parts, facts, ...(kind === 'bluetooth' || x.mine ? [h('div.acts.protect', {}, button('How to protect it', () => guard(kind === 'wifi' ? 'router' : CARE[picture(items().find((d) => d.id === chosen) ?? x)] ?? 'speaker')))] : [])); details(x);
  }
  function details(x) { if (!head) return; const t = kind === 'wifi' ? netName(x) : label(x); if (head.textContent !== t) head.textContent = t; if (kind === 'bluetooth') { const y = whose(x); if (who.textContent !== y) who.textContent = y; } if (!trail.matches(':hover')) trail.replaceChildren(graph(x)); facts.replaceChildren(...(kind === 'wifi' ? netFacts(x) : deviceFacts(x)).filter(Boolean)); }

  function stuck(pic, t, sub, setting) { scene.replaceChildren(h('div.empty', {}, icon(pic), h('b', { text: t }), h('p', { text: sub }), setting && button('Open the setting', () => ask('open', { what: setting })))); sum.textContent = ''; list.hidden = true; }
  function draw() {
    if (gone) return; if (!data) { sum.textContent = 'Listening…'; return; } if (data.trouble) { sum.textContent = data.trouble; return; } const d = data[kind], l = items();
    if (kind === 'wifi' && d.state === 'none') return stuck('wifi', 'This PC has no Wi-Fi', 'It can’t pick up wireless networks.'); if (kind === 'wifi' && d.state === 'blocked') return stuck('wifi', 'Windows is hiding the networks', 'Wi-Fi names can show where you are, so Windows only shares them when Location is on.', 'ms-settings:privacy-location'); if (d.state === 'off') return stuck(kind === 'wifi' ? 'wifi' : 'radio', kind === 'wifi' ? 'Wi-Fi is off' : 'Bluetooth is off', 'Turn it on to see what’s nearby.', kind === 'wifi' ? 'ms-settings:network-wifi' : 'ms-settings:bluetooth');
    if (!l.length) return stuck(kind === 'wifi' ? 'wifi' : 'radio', 'Nothing heard yet', 'It can take half a minute. Many devices only call out now and then.');
    const close = l.filter((x) => x.near < 2).length, text = kind === 'wifi' ? `${many(l.length, 'network')} here. Taller means stronger. Where they overlap, they share the air.` : `${many(l.length, 'device')} heard, ${close} of them close by. Nearer the middle means a stronger signal.`; if (sum.textContent !== text) sum.textContent = text;
    if (kind === 'wifi') { if (!scene.matches(':hover') || !scene.querySelector('.band') || scene.dataset.on !== String(chosen)) { scene.dataset.on = String(chosen); scene.replaceChildren(...drawAir(l)); } } else { if (floor.parentNode !== scene) scene.replaceChildren(floor); drawFloor(l); }
    drawList(l); const x = l.find((q) => q.id === chosen); if (x) { if (!head) aside(); details(x); } else if (chosen && head) { head = null; side.replaceChildren(h('div.empty', {}, icon('radio'), h('b', { text: 'It went quiet' }), h('p', { text: 'It left, was turned off, or changed its ID.' }))); chosen = null; }
  }
  const listen = () => { if (stream || gone) return; stream = new EventSource('/air'); stream.onmessage = (e) => { data = JSON.parse(e.data); draw(); }; }, hush = () => { stream?.close(); stream = null; }, seen = () => { if (document.hidden) hush(); else listen(); };
  document.addEventListener('visibilitychange', seen); const fit = new ResizeObserver(() => { if (data) { scene.dataset.on = ''; draw(); } }); fit.observe(scene); aside(); listen();
  return { leave() { gone = true; hush(); fit.disconnect(); document.removeEventListener('visibilitychange', seen); } };
}
