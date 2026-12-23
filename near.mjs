// Finds the names that TVs, speakers and printers give themselves, the same way a phone
// finds a TV to cast to: it asks the whole network once, and listens for two seconds.
import dgram from 'node:dgram';
import dns from 'node:dns/promises';

const KINDS = { '_googlecast._tcp.local': 'TV or speaker', '_airplay._tcp.local': 'TV or speaker', '_raop._tcp.local': 'Speaker', '_spotify-connect._tcp.local': 'Speaker', '_sonos._tcp.local': 'Speaker', '_ipp._tcp.local': 'Printer', '_printer._tcp.local': 'Printer', '_pdl-datastream._tcp.local': 'Printer', '_scanner._tcp.local': 'Scanner', '_hap._tcp.local': 'Smart home device', '_matter._tcp.local': 'Smart home device', '_smb._tcp.local': 'Shared folders', '_workstation._tcp.local': 'Computer', '_androidtvremote2._tcp.local': 'TV' };
const clean = (s) => String(s ?? '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60);

export function question(names) {
  const h = Buffer.alloc(12); h.writeUInt16BE(names.length, 4);
  return Buffer.concat([h, ...names.map((n) => Buffer.concat([...n.split('.').map((p) => Buffer.concat([Buffer.from([p.length]), Buffer.from(p)])), Buffer.from([0, 0, 12, 0x80, 1])]))]);
}
// Reads the pointer answers out of a reply: [what was asked, the name that answered].
export function answers(b) {
  const out = []; let at = 12;
  const name = (from) => { const parts = []; let p = from, end = -1, hops = 0; while (p < b.length) { const n = b[p]; if (n === 0) { if (end < 0) end = p + 1; break; } if ((n & 0xc0) === 0xc0) { if (end < 0) end = p + 2; if (++hops > 20 || p + 1 >= b.length) break; p = ((n & 0x3f) << 8) | b[p + 1]; continue; } parts.push(b.toString('utf8', p + 1, p + 1 + n)); p += n + 1; } return [parts, end < 0 ? b.length : end]; };
  try {
    for (let i = b.readUInt16BE(4); i > 0; i--) at = name(at)[1] + 4;
    for (let i = b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10); i > 0 && at < b.length; i--) { const [who, next] = name(at), type = b.readUInt16BE(next), size = b.readUInt16BE(next + 8); if (type === 12) out.push([who.join('.').toLowerCase(), name(next + 10)[0][0]]); at = next + 10 + size; }
  } catch { } return out;
}
const inside = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip);

export async function names(mine, wait = 2200) {
  const found = new Map(), add = (ip, name, kind) => { name = clean(name); if (!name || !inside(ip)) return; const f = found.get(ip); if (!f || (!f.kind && kind)) found.set(ip, { name: f?.name ?? name, kind: kind ?? f?.kind ?? '' }); }, pages = new Set();
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  socket.on('error', () => { });
  socket.on('message', (b, from) => {
    if (b.toString('latin1', 0, 5) === 'HTTP/') { const at = /^location:\s*(\S+)/im.exec(b.toString('latin1'))?.[1]; try { const u = new URL(at); if (u.hostname === from.address && inside(u.hostname) && u.protocol === 'http:' && pages.size < 40) pages.add(u.href); } catch { } return; } // only the device's own page
    for (const [asked, name] of answers(b)) if (KINDS[asked]) add(from.address, name.replace(/^[0-9A-F]{12}@/i, ''), KINDS[asked]);
  });
  await new Promise((done) => { socket.on('error', done); socket.bind(0, mine, () => { try { socket.setMulticastInterface(mine); socket.setMulticastTTL(2); } catch { } done(); }); });
  const ask = question(Object.keys(KINDS)), hello = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: upnp:rootdevice\r\n\r\n');
  for (const later of [0, 500]) setTimeout(() => { try { socket.send(ask, 5353, '224.0.0.251', () => { }); socket.send(hello, 1900, '239.255.255.250', () => { }); } catch { } }, later);
  await new Promise((r) => setTimeout(r, wait)); try { socket.close(); } catch { }
  await Promise.all([...pages].map(async (page) => { try { const r = await fetch(page, { signal: AbortSignal.timeout(1500), redirect: 'error' }), t = (await r.text()).slice(0, 60_000), tag = (k) => new RegExp(`<${k}>([^<]*)</${k}>`, 'i').exec(t)?.[1]?.replace(/&amp;/g, '&').replace(/&apos;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>'), type = tag('deviceType') ?? ''; add(new URL(page).hostname, tag('friendlyName'), /InternetGateway/i.test(type) ? 'Router' : /Media(Renderer|Server)/i.test(type) ? 'TV or speaker' : /Printer/i.test(type) ? 'Printer' : undefined); } catch { } }));
  return found;
}
export const called = (ip) => dns.reverse(ip).then(([h]) => clean(h?.split('.')[0]), () => '');
