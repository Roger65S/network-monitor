// The tests that only run when someone presses a button: speed, and name lookups.
import dns from 'node:dns/promises';

const AT = 'https://speed.cloudflare.com', MB = 1e6;
// Fetches and sends plain filler for a few seconds, and watches how the delay holds up meanwhile.
export async function speed({ tell, delay, at = AT, seconds = 8, most = [300 * MB, 100 * MB] }) {
  const mid = (l) => { const s = l.filter((x) => typeof x === 'number').sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; }, started = Date.now(), idle = mid(delay(20));
  async function phase(name, one, limit) {
    const stop = new AbortController(), from = Date.now(), marks = [[0, 0]]; let bytes = 0, good = 0, bad = 0; const end = from + seconds * 1000, count = (n) => { bytes += n; if (bytes >= limit) stop.abort(); };
    const timer = setInterval(() => { marks.push([Date.now() - from, bytes]); const back = marks[Math.max(0, marks.length - 6)], now = marks.at(-1); tell({ phase: name, rate: (now[1] - back[1]) * 8 / Math.max(1, now[0] - back[0]) * 1000, done: Math.min(1, (Date.now() - from) / (seconds * 1000)) }); if (Date.now() > end) stop.abort(); }, 200);
    await Promise.all(Array.from({ length: 6 }, async () => { while (!stop.signal.aborted && bad < 6) try { await one(stop.signal, count); good++; } catch { if (!stop.signal.aborted) { bad++; await new Promise((r) => setTimeout(r, 200)); } } }));
    clearInterval(timer); const took = Date.now() - from; marks.push([took, bytes]); if (!bytes || (!good && bad >= 6)) throw new Error('No answer');
    const warm = marks.find((m) => m[0] >= Math.min(1500, took / 4)) ?? marks[0]; return { rate: (bytes - warm[1]) * 8 / Math.max(1, took - warm[0]) * 1000, busy: mid(delay(Math.max(2, Math.round(took / 1000) - 1))) };
  }
  const down = await phase('down', async (signal, count) => { const r = await fetch(`${at}/__down?bytes=25000000`, { signal, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); for await (const c of r.body) count(c.length); }, most[0]);
  const filler = Buffer.alloc(1_000_000, 'network monitor '), up = await phase('up', async (signal, count) => { const r = await fetch(`${at}/__up`, { method: 'POST', body: filler, signal }); if (!r.ok) throw new Error(r.status); await r.arrayBuffer(); count(filler.length); }, most[1]);
  return { at: started, down: down.rate, up: up.rate, idle, busy: Math.max(down.busy ?? 0, up.busy ?? 0) || null };
}

export const SERVICES = [['Cloudflare', '1.1.1.1'], ['Google', '8.8.8.8'], ['Quad9', '9.9.9.9']], ASK = ['wikipedia.org', 'example.com', 'bbc.co.uk', 'nasa.gov', 'mozilla.org', 'openstreetmap.org', 'python.org', 'weather.gov'];
export async function names(mine, services = SERVICES) {
  const all = [...(mine ? [['Yours', mine, true]] : []), ...services.filter(([, ip]) => ip !== mine)];
  return Promise.all(all.map(async ([name, ip, own]) => { const r = new dns.Resolver({ timeout: 1500, tries: 1 }), took = []; r.setServers([ip]); for (const n of ASK) { const t = performance.now(); try { await r.resolve4(n); took.push(performance.now() - t); } catch (e) { if (e.code !== 'ETIMEOUT' && e.code !== 'ECONNREFUSED') took.push(performance.now() - t); } if (!took.length && n === ASK[1]) break; } took.sort((a, b) => a - b); return { name: own ? 'Your current one' : name, ip, mine: !!own, ms: took.length ? took[took.length >> 1] : null }; }));
}
