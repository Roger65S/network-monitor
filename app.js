// Ties the page together: the live stream from server.mjs, the menu, the header and the panel.
import { $, h, icon, mark, rate, ms, ask } from './parts.js';
import { Map_ } from './map.js';
import { verdict, stretch, level } from './health.js';
import * as panel from './panel.js';
import * as pages from './pages.js';
import * as air from './nearby.js';
import * as school from './learn.js';
import { paint as light, look } from './backdrop.js';
import * as safe from './safe.js';

const state = { net: null, ring: [], map: { apps: [], places: [], rows: [], doors: {} }, near: [], speed: null, provider: '', recording: true, downloads: null, more: { apps: [], places: [] }, detail: localStorage.getItem('detail') === 'y', onStop: null, onReport: null };
const PAGES = [['map', 'Map'], ['downloads', 'Downloads'], ['safety', 'Safety'], ['improve', 'Improve'], ['devices', 'Devices'], ['nearby', 'Nearby'], ['history', 'History'], ['learn', 'Learn']];
let page = 'map', live = null, chosen = null, from = null;
const stage = $('#page'), side = $('#panel'), home = $('#home');

for (const [id, name] of PAGES) $('#menu').append(h('button', { type: 'button', 'data-page': id, onclick: () => go({ page: id }) }, icon(id), h('span', { text: name })));
function go(to) {
  if (to.page && to.page !== page) { page = to.page; show(to); } if (to.kind) { if (page !== 'map') { page = 'map'; show(to); } from = document.activeElement; open(to); } else if (to.page === 'map') open(null);
}
function show(to) { live?.leave?.(); for (const b of $('#menu').children) b.toggleAttribute('data-on', b.dataset.page === page), b.dataset.page === page ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); if (page !== 'map' && chosen) open(null); home.hidden = page !== 'map'; stage.hidden = page === 'map'; stage.replaceChildren(); stage.scrollTop = 0; state.onReport = null; live = page === 'map' ? null : page === 'learn' ? school.learn(stage, to?.lesson) : page === 'nearby' ? air.nearby(stage) : pages[page](stage); if (page === 'map') requestAnimationFrame(() => map.update()); if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page); }
const lesson = (id) => { if (page === 'learn') live.lesson(id); else { page = 'learn'; show({ lesson: id }); } };
function open(what) { chosen = what; if (what) tip.remove(); map.select(what); side.hidden = !what; if (what) { $('#inside').replaceChildren(...panel.show(what)); $('#inside').scrollTop = 0; $('#inside h2')?.focus({ preventScroll: true }); } else if (from?.isConnected) { from.focus({ preventScroll: true }); from = null; } }
$('#shut').onclick = () => open(null); addEventListener('keydown', (e) => { if (e.key === 'Escape' && !side.hidden) open(null); });
for (const m of [panel, pages, air]) m.setup(state, go, lesson, safe.show); school.setup(state, go);
const tip = h('p.hint', {}, 'Click anything to see what it is.'); if (!localStorage.getItem('clicked')) $('#map').append(tip);
const map = new Map_($('#map'), state, (what) => { localStorage.setItem('clicked', 'y'); tip.remove(); state.more = map.more; go(chosen && chosen.kind === what.kind && chosen.key === what.key ? { page: 'map' } : what); });

// ---- The header, the big numbers and the two charts --------------------------------
const strip = { charts: $('#charts') }, amount = (who, b) => { const [n, unit] = rate(b).split(' '), at = $('#' + who); if (at.textContent !== n) at.textContent = n; if ($(`#${who}-unit`).textContent !== unit) $(`#${who}-unit`).textContent = unit; }; let drawn = 0;
function header() {
  const l = state.ring.slice(-60), pick = (k) => stretch(l.map((r) => r[k])), v = state.trouble ? { level: 'stop', title: state.trouble, text: '' } : verdict({ router: pick('router'), provider: pick('provider'), far: pick('far') }, state.net?.wifi); const box = $('#health'); if (box.dataset.level !== v.level) { box.dataset.level = v.level; $('#light').replaceChildren(icon(v.level === 'unknown' ? 'info' : v.level)); } if ($('#verdict').textContent !== v.title) $('#verdict').textContent = v.title; const far = pick('far'); const text = v.text || `${ms(far.ms)} to the internet, ${far.lost ? 'a few packets lost' : 'nothing lost'}`; if ($('#why').textContent !== text) $('#why').textContent = text; const r = state.ring.at(-1); if (r) { amount('down', r.down); amount('up', r.up); }
}
function ribbon() { // five minutes at a glance
  if (home.hidden || Date.now() - drawn < 1900 || strip.charts.matches(':hover')) return; drawn = Date.now(); const l = state.ring; if (!l.length) return; strip.charts.replaceChildren(h('section', {}, h('h3', {}, 'Data moving', h('span.keys', {}, h('i.c-down'), 'In', h('i.c-up'), 'Out')), panel.traffic(l, 76)), h('section', {}, h('h3', {}, 'Delay to the internet'), panel.delay(l, 'far', 76)));
}

// ---- The live stream ----------------------------------------------------------------
const stream = new EventSource('/stream'), on = (name, f) => stream.addEventListener(name, (e) => f(JSON.parse(e.data)));
on('all', (d) => { if (state.build && d.build !== state.build) { location.reload(); return; } Object.assign(state, d); map.update(); map.health(); map.labels(); header(); ribbon(); live?.near?.(); live?.downloads?.(); }); on('net', (d) => { const moved = state.net?.router !== d.router || state.net?.ip !== d.ip; state.net = d; map.labels(); if (moved) safe.check(); }); on('trouble', (d) => { state.trouble = d; header(); });
on('tick', (r) => { state.ring.push(r); if (state.ring.length > 300) state.ring.shift(); map.tick(r); map.health(); header(); ribbon(); }); on('map', (d) => { state.map = d; map.update(); live?.downloads?.(); }); on('near', (d) => { state.near = d; map.labels(); live?.near?.(); });
on('downloads', (d) => { state.downloads = d; live?.downloads?.(); }); on('checked', (r) => { live?.checked?.(r); toast(r); }); on('speed', (d) => live?.speed?.(d)); on('stop', (d) => state.onStop?.(d));
stream.onerror = () => { state.trouble = 'The monitor stopped. Starting it again…'; header(); window.chrome?.webview?.postMessage('lost'); }; stream.onopen = () => { state.trouble = ''; };
function toast(r) { const t = h('button.toast', { type: 'button', onclick: () => { t.remove(); go({ page: 'downloads' }); setTimeout(() => live?.pick?.(r.id), 400); } }, mark(r.level), h('span', {}, h('b', { text: r.name }), h('small', { text: r.level === 'good' ? 'Just arrived. Nothing worrying found.' : `Just arrived. ${r.title}.` }))); $('#toasts').append(t); setTimeout(() => t.remove(), 9000); }

// ---- Simple or detailed, light or dark, and the window's own buttons ------------------
const detail = $('#detail'), theme = $('#theme'), root = document.documentElement; const setDetail = () => { root.classList.toggle('detail', state.detail); detail.setAttribute('aria-pressed', String(state.detail)); map.labels(); if (chosen) { const keep = $('#inside').scrollTop; $('#inside').replaceChildren(...panel.show(chosen)); $('#inside').scrollTop = keep; } live?.near?.(); };
detail.onclick = () => { state.detail = !state.detail; localStorage.setItem('detail', state.detail ? 'y' : 'n'); setDetail(); };
const dark = matchMedia('(prefers-color-scheme: dark)'), paint = () => { const t = localStorage.getItem('theme') ?? (dark.matches ? 'dark' : 'light'); root.dataset.theme = t; theme.replaceChildren(icon(t === 'dark' ? 'sun' : 'moon')); theme.setAttribute('aria-label', t === 'dark' ? 'Use light colors' : 'Use dark colors'); theme.title = theme.getAttribute('aria-label'); light(); }; theme.onclick = () => { localStorage.setItem('theme', root.dataset.theme === 'dark' ? 'light' : 'dark'); paint(); }; dark.onchange = paint; paint(); look();
const shell = window.chrome?.webview; if (shell) { root.classList.add('app'); $('#window').hidden = false; $('#window').onclick = (e) => { const b = e.target.closest('button'); if (b) shell.postMessage(b.dataset.window); }; shell.addEventListener('message', (e) => root.classList.toggle('maximized', e.data === 'maximized')); shell.postMessage('ready'); }
safe.setup(); $('#safe').addEventListener('changed', () => live?.again?.()); setDetail(); page = PAGES.some(([p]) => p === location.hash.slice(1)) ? location.hash.slice(1) : 'map'; show(); window.nm = { state, map, go }; // for the tests
