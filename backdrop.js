// The colours behind everything: your own desktop picture, blurred until only its light is left.
// Without one it paints first light on the edge of the Earth. Drawn once, so it costs nothing after.
import { $ } from './parts.js';

const desk = $('#desk'), W = 1440, H = 900; desk.width = W; desk.height = H;
let photo = null;
export function paint() {
  const c = desk.getContext('2d'), dark = document.documentElement.dataset.theme === 'dark'; c.globalCompositeOperation = 'source-over'; c.filter = 'none';
  if (photo) { const k = Math.max(W / photo.naturalWidth, H / photo.naturalHeight) * 1.25, w = photo.naturalWidth * k, h = photo.naturalHeight * k; c.filter = `blur(64px) saturate(${dark ? 1.9 : 1.6})`; c.drawImage(photo, (W - w) / 2, (H - h) / 2, w, h); c.filter = 'none'; c.fillStyle = dark ? 'rgb(9 13 25 / .7)' : 'rgb(250 251 254 / .76)'; c.fillRect(0, 0, W, H); }
  else {
    const sky = c.createLinearGradient(0, 0, W * .7, H); for (const [at, v] of dark ? [[0, '#0a0f1c'], [.5, '#14203a'], [1, '#231f3f']] : [[0, '#dde4ee'], [.55, '#e4e8ef'], [1, '#ebe7e4']]) sky.addColorStop(at, v); c.fillStyle = sky; c.fillRect(0, 0, W, H);
    for (const [x, y, r, v] of dark ? [[W * .92, H * .82, W * .5, 'rgb(214 122 92 / .5)'], [W * .7, H * .2, W * .42, 'rgb(58 104 196 / .5)'], [W * .08, H * .95, W * .4, 'rgb(48 74 150 / .55)']] : [[W * .97, H * .9, W * .42, 'rgb(246 206 176 / .55)'], [W * .55, H * .35, W * .5, 'rgb(250 252 255 / .9)'], [W * .02, H, W * .4, 'rgb(190 206 230 / .6)']]) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, v); g.addColorStop(1, v.replace(/\/ [\d.]+/, '/ 0')); c.fillStyle = g; c.fillRect(0, 0, W, H); }
  }
  // Holds back bright parts (or lifts dark ones), so words stay readable over any picture.
  const cap = dark ? 80 : 200; c.globalCompositeOperation = dark ? 'darken' : 'lighten'; c.fillStyle = `rgb(${cap} ${cap + (dark ? 4 : 2)} ${cap + (dark ? 10 : 6)})`; c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'source-over'; const v = c.createRadialGradient(W * .5, H * .45, H * .2, W * .5, H * .5, W * .72); v.addColorStop(0, 'rgb(8 11 20 / 0)'); v.addColorStop(1, dark ? 'rgb(8 11 20 / .55)' : 'rgb(255 255 255 / .35)'); c.fillStyle = v; c.fillRect(0, 0, W, H);
  const p = c.getImageData(0, 0, W, H), d = p.data; for (let i = 0; i < d.length; i += 4) { const n = Math.random() * 3 - 1.5; d[i] += n; d[i + 1] += n; d[i + 2] += n; } c.putImageData(p, 0, 0); // a trace of grain, so soft colours don't show steps
}
let looked = 0; export function look() { if (Date.now() - looked < 3600_000) return; looked = Date.now(); const p = new Image(); p.onload = () => { photo = p; paint(); }; p.src = '/wallpaper?' + looked; }
document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); }); // it may have changed since
