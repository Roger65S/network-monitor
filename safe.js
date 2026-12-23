// The Safeguard button and its window: what would change, one press, and Undo.
import { $, h, icon, ask, button } from './parts.js';

const box = $('#safe'), at = $('#guard'); let now = null, busy = false;
// What only you can do, because these things have their own settings.
export const OTHERS = [
  ['speaker', 'Soundbar or speaker', ['Turn on pairing only when you add a phone, then turn it off. That’s when a stranger could join.', 'Unplug it or switch it off when you’re away for long.', 'If its app has a Bluetooth PIN or “only my devices”, turn that on.']],
  ['phone', 'Phone or tablet', ['iPhone: Settings, General, AirDrop, Contacts Only.', 'Android: Settings, search for Quick Share, choose Your devices or Contacts.', 'Forget open Wi-Fi networks you don’t use any more, so it doesn’t join them by itself.']],
  ['ears', 'Headphones, watch or tracker', ['They call out so your phone can find them. Hearing them doesn’t let anyone in.', 'Keep them in the case or switched off when you’re not using them.', 'If you see a tracker you don’t know that stays with you, let it play a sound from your phone and look for it.']],
  ['tv', 'TV or streaming box', ['Install its updates. They close known holes.', 'Turn off guest casting, so visitors can’t play things on it.', 'Put it on your router’s guest Wi-Fi, away from your PC.']],
  ['router', 'Router', ['Change the password for its settings page, not just the Wi-Fi password.', 'Use WPA2 or WPA3, and turn off WPS, the push-button way to join.', 'Turn on automatic updates.']],
];
const others = (open) => h('section.others', {}, h('h3', { text: 'Your other devices' }), h('p.note', { text: 'This PC can’t change their settings, so here’s what to do on each.' }), OTHERS.map(([id, name, steps]) => h('details', { 'data-kind': id, open: id === open }, h('summary', {}, icon(id), h('span', { text: name }), icon('arrow', 'turn')), h('ul', {}, steps.map((t) => h('li', { text: t }))))));

function label() { const safe = !!now?.safe; at.toggleAttribute('data-safe', safe); at.replaceChildren(icon('safety'), safe ? 'Safeguarded' : 'Safeguard'); at.title = safe ? 'See what was done, or undo it' : 'Close the ways into this PC you don’t use'; }
export async function check() { const r = await ask('guard', {}, false); if (!r.error) { now = r; label(); } return r; }
export const setup = () => { label(); at.onclick = () => show(); box.addEventListener('click', (e) => { if (e.target === box && !busy) box.close(); }); box.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); }); check(); };

export async function show(kind) { box.replaceChildren(h('div.inner', {}, top(), h('p.note', { text: 'Looking at this PC’s settings…' }))); if (!box.open) box.showModal(); const r = await check(); draw(r.error ? r : {}, kind); }
const top = (title = 'Safeguard this PC', sub = 'Closes the ways in that most people don’t use. Undo puts your old settings back.') => h('div.top', {}, h('span.shield', { 'data-safe': now?.safe ? 'y' : null }, icon('safety')), h('div', {}, h('h2', { id: 'safe-title', tabindex: '-1', text: title }), h('p', { text: sub })), h('button.round', { type: 'button', 'aria-label': 'Close', onclick: () => box.close() }, icon('close')));

function draw(r = {}, kind) {
  if (!now) { box.replaceChildren(h('div.inner', {}, top(), h('p', { text: r.error ?? 'The settings couldn’t be read. Try again in a moment.' }), others(kind))); return; }
  const todo = now.items.filter((i) => !i.safe), done = now.items.filter((i) => i.safe), n = todo.filter((i) => !i.locked).length, ticks = new Map(), failed = r.failed ?? [];
  const list = todo.map((i) => { const c = h('input', { type: 'checkbox', disabled: !!i.locked, onchange: () => count() }); c.checked = !i.locked && !i.skipped; ticks.set(i.id, c); return h('li', {}, h('label', {}, c, h('span', {}, h('b', { text: i.title }), h('span', { text: i.what }), (i.locked || i.cost) && h('small', { text: i.locked || i.cost }), failed.includes(i.id) && h('small.bad', { text: 'Windows didn’t let this one change. Your workplace or another program may be in charge of it.' })))); });
  const go = button('', () => act('safeguard', { do: [...ticks].filter(([, c]) => c.checked).map(([id]) => id).join() }), 'main'), back = now.undo && button('Undo', () => act('undo')), count = () => { const k = [...ticks.values()].filter((c) => c.checked).length; go.hidden = asks.hidden = !k; go.textContent = k === 1 ? 'Make this change' : `Make these ${k} changes`; }, asks = h('p.note', { text: 'Windows will ask for permission once. If you don’t see the question, look for a flashing shield on the taskbar.' }); count();
  const said = r.error ?? (r.refused ? 'Windows didn’t get a yes, so nothing was changed.' : r.undone ? (failed.length ? 'Some settings couldn’t be put back. Press Undo to try again.' : 'Undone. Your old settings are back.') : failed.length ? 'Not everything could be changed.' : r.made ? 'Done. You can undo this at any time.' : '');
  const safe = !n || now.safe; box.replaceChildren(h('div.inner', {}, top(safe ? 'This PC is safeguarded' : undefined, safe ? (now.undo ? 'Undo puts your old settings back.' : n ? 'You chose to leave the rest as it is.' : 'Everything here was already safe. Nothing needed changing.') : undefined), said && h('p.said', { role: 'status', text: said }), list.length > 0 && h('ul.todo', {}, list),
    (n > 0 || back) && h('div.acts', {}, n > 0 && go, back), asks, done.length > 0 && h('ul.fine', {}, done.map((i) => h('li', {}, icon('good'), h('span', { text: i.done }), i.changed && h('small', { text: 'changed by Safeguard' })))), others(kind)));
  if (kind) $(`[data-kind="${kind}"]`, box)?.scrollIntoView({ block: 'center' }); else $('h2', box).focus({ preventScroll: true });
}
async function act(what, q = {}) { if (busy) return; busy = true; for (const b of box.querySelectorAll('button, input')) b.disabled = true; $('.acts', box).replaceChildren(h('p.waiting', { role: 'status' }, icon('safety'), 'Waiting for your yes in Windows…')); const r = await ask(what, q); busy = false; if (!r.error) { now = r; label(); } draw({ ...r, made: what === 'safeguard' && !r.refused && !r.error }); box.dispatchEvent(new CustomEvent('changed')); }
