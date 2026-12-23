// Turns raw timings into plain words. Used by the server and by the page.
// Each stretch is a list with one entry a second: the delay in ms, null when the answer
// never came, or undefined when nobody asked.
export function stretch(list) {
  const asked = list.filter((v) => v !== undefined), back = asked.filter((v) => v !== null).sort((a, b) => a - b);
  if (!asked.length) return { asked: 0, lost: 0, ms: null, shaky: null };
  const real = list.filter((v) => typeof v === 'number'); let moves = 0; for (let i = 1; i < real.length; i++) moves += Math.abs(real[i] - real[i - 1]);
  return { asked: asked.length, lost: (asked.length - back.length) / asked.length * 100, ms: back.length ? back[back.length >> 1] : null, shaky: real.length > 1 ? moves / (real.length - 1) : null };
}
// good, care or stop, from the lost share, the delay and how much the delay jumps about.
const LIMITS = { router: [12, 40], provider: [60, 150], far: [80, 200] };
export function level(who, s) {
  if (!s?.asked) return 'unknown'; if (s.ms === null || s.lost >= 5) return 'stop'; const [care, stop] = LIMITS[who];
  return s.ms > stop ? 'stop' : s.lost >= 1.5 || s.ms > care || s.shaky > Math.max(25, s.ms) ? 'care' : 'good';
}
// The first stretch that goes wrong is where the trouble is: everything after it has to pass through it.
export function verdict({ router, provider, far }, wifi) {
  const r = level('router', router), p = level('provider', provider), f = level('far', far), quiet = router?.asked && router.ms === null; // some routers never answer
  if (!far?.asked) return { level: 'unknown', where: null, title: 'Checking your connection', text: 'This takes a few seconds.' };
  if (far.ms === null && (quiet || r === 'stop')) return { level: 'stop', where: 'router', title: 'No internet', text: wifi ? 'Your PC can’t reach your router. Check that Wi-Fi is on, then restart the router.' : 'Your PC can’t reach your router. Check the network cable, then restart the router.' };
  if (far.ms === null) return { level: 'stop', where: 'provider', title: 'No internet', text: 'Your router answers, but nothing beyond it does. The trouble is with the router’s own connection or your provider.' };
  if (!quiet && r !== 'good' && f !== 'good') return { level: f, where: 'router', title: wifi ? 'Your Wi-Fi is slowing things down' : 'Your home network is slowing things down', text: wifi ? 'The delay starts between this PC and your router. Move closer, or use a cable.' : 'The delay starts between this PC and your router. Try another cable or port.' };
  if (f !== 'good' && provider?.ms != null && p !== 'good') return { level: f, where: 'provider', title: 'Your provider’s line is struggling', text: 'Your home network is fine. The delay starts after your router, on your provider’s side or because the line is full.' };
  if (f !== 'good') return { level: f, where: 'far', title: 'The wider internet is slow', text: 'Your home and your provider look fine. The trouble is further away, and usually passes.' };
  return { level: 'good', where: null, title: 'Your internet is healthy', text: '' };
}
