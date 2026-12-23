// What the network was like, minute by minute, kept for 30 days on this PC. Only numbers are
// saved: delay, lost packets and amounts. Never which sites or apps you used.
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const KEEP_DAYS = 30;
const MIN = 60_000, RANGES = { hour: [60 * MIN, MIN], day: [1440 * MIN, 15 * MIN], week: [7 * 1440 * MIN, 120 * MIN], month: [30 * 1440 * MIN, 480 * MIN] };
export class History {
  constructor(folder) {
    const db = this.db = new DatabaseSync(path.join(folder, 'history.db')); db.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS minutes (at INTEGER PRIMARY KEY, router REAL, routerLost INTEGER, provider REAL, providerLost INTEGER, far REAL, farLost INTEGER, asked INTEGER, down REAL, up REAL, sent INTEGER, resent INTEGER) STRICT;
      CREATE TABLE IF NOT EXISTS speeds (at INTEGER PRIMARY KEY, down REAL, up REAL, idle REAL, busy REAL) STRICT;`);
    this.add = db.prepare('INSERT OR REPLACE INTO minutes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'); this.tidy();
  }
  tidy() { this.db.prepare('DELETE FROM minutes WHERE at < ?').run(Date.now() - KEEP_DAYS * 1440 * MIN); }
  // One minute of readings, one entry a second.
  minute(at, l) {
    const mean = (k) => { const v = l.map((x) => x[k]).filter((x) => typeof x === 'number'); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; }, lost = (k) => l.filter((x) => x[k] === null).length, sum = (k) => l.reduce((a, x) => a + (x[k] ?? 0), 0);
    this.add.run(at, mean('router'), lost('router'), mean('provider'), lost('provider'), mean('far'), lost('far'), l.length, sum('down'), sum('up'), sum('sent'), sum('resent')); if (Math.floor(at / MIN) % 720 === 0) this.tidy();
  }
  range(name) {
    const [span, step] = RANGES[name] ?? RANGES.hour, from = Math.floor((Date.now() - span) / step) * step;
    const rows = this.db.prepare(`SELECT at / ${step} * ${step} AS at, avg(router) AS router, sum(routerLost) AS routerLost, avg(provider) AS provider, sum(providerLost) AS providerLost, avg(far) AS far, sum(farLost) AS farLost, sum(asked) AS asked, sum(down) AS down, sum(up) AS up, sum(sent) AS sent, sum(resent) AS resent FROM minutes WHERE at >= ? GROUP BY 1 ORDER BY 1`).all(from);
    return { from, step, to: Date.now(), rows, speeds: this.db.prepare('SELECT * FROM speeds ORDER BY at DESC LIMIT 20').all() };
  }
  speed(r) { this.db.prepare('INSERT OR REPLACE INTO speeds VALUES (?, ?, ?, ?, ?)').run(r.at, r.down, r.up, r.idle, r.busy); }
  clear() { this.db.exec('DELETE FROM minutes; DELETE FROM speeds;'); }
  close() { this.db.close(); }
}
