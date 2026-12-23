// What was downloaded, where it came from, and whether it is what it says it is.
// Windows itself writes down the address of most downloads; this reads that note.
// Everything here only reads. A file is never opened, run, moved or sent anywhere.
import fs from 'node:fs/promises';
import { existsSync, watch, createReadStream, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';

const PROGRAM = ['exe', 'msi', 'com', 'scr', 'pif', 'dll', 'msix', 'appx', 'msixbundle', 'appxbundle'], SCRIPT = ['bat', 'cmd', 'ps1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'hta', 'reg', 'lnk', 'jar', 'scf', 'url'], DISK = ['iso', 'img', 'vhd', 'vhdx'], MACRO = ['docm', 'xlsm', 'pptm', 'dotm', 'xlam'];
const NAMES = { pdf: 'PDF', docx: 'Word document', doc: 'Word document', xlsx: 'Excel workbook', xls: 'Excel workbook', csv: 'Table of data', pptx: 'PowerPoint deck', txt: 'Text file', md: 'Text file', zip: 'Zipped folder', '7z': 'Zipped folder', rar: 'Zipped folder', gz: 'Zipped folder', png: 'Picture', jpg: 'Picture', jpeg: 'Picture', webp: 'Picture', gif: 'Picture', svg: 'Picture', heic: 'Picture', mp4: 'Video', mov: 'Video', mkv: 'Video', webm: 'Video', mp3: 'Sound', wav: 'Sound', m4a: 'Sound', html: 'Web page', htm: 'Web page', gguf: 'AI model', safetensors: 'AI model', json: 'Data file' };
export const HALF = /\.(crdownload|part|partial|download|opdownload)$/i;
const ext = (n) => path.extname(n).slice(1).toLowerCase();
export const typeOf = (name) => { const e = ext(name); return PROGRAM.includes(e) ? 'program' : SCRIPT.includes(e) ? 'script' : DISK.includes(e) ? 'disk' : MACRO.includes(e) ? 'macro' : /^(zip|7z|rar|gz|tar)$/.test(e) ? 'zip' : 'file'; };
export const called = (name) => { const t = typeOf(name), e = ext(name); return t === 'program' ? 'Program' : t === 'script' ? (e === 'lnk' || e === 'url' ? 'Shortcut' : 'Script') : t === 'disk' ? 'Disk image' : t === 'macro' ? 'Office file with macros' : NAMES[e] ?? (e ? `${e.toUpperCase()} file` : 'File'); };

// The first bytes of a file give away what it really is, whatever its name says.
export function really(b) {
  const h = b.toString('latin1', 0, 16), is = (s, at = 0) => b.toString('latin1', at, at + s.length) === s;
  if (is('MZ')) return 'program'; if (is('%PDF')) return 'pdf'; if (is('PK\x03\x04') || is('PK\x05\x06')) return 'zip'; if (is('\xd0\xcf\x11\xe0')) return 'office'; if (is('\x89PNG') || is('\xff\xd8\xff') || is('GIF8') || (is('RIFF') && is('WEBP', 8)) || is('BM')) return 'picture';
  if (is('Rar!') || is('7z\xbc\xaf') || is('\x1f\x8b')) return 'zip'; if (is('ftyp', 4)) return 'video'; if (is('ID3') || is('OggS') || is('fLaC') || (is('RIFF') && is('WAVE', 8)) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'sound'; if (is('L\x00\x00\x00\x01\x14\x02')) return 'shortcut'; if (is('\x1aE\xdf\xa3')) return 'video';
  if (/^\s*(<!doctype html|<html|<script)/i.test(b.toString('utf8', 0, 200))) return 'web'; return h ? 'unknown' : 'empty';
}
const FITS = { pdf: ['pdf'], docx: ['zip'], xlsx: ['zip'], pptx: ['zip'], docm: ['zip'], xlsm: ['zip'], pptm: ['zip'], zip: ['zip'], jar: ['zip'], '7z': ['zip'], rar: ['zip'], gz: ['zip'], png: ['picture'], jpg: ['picture'], jpeg: ['picture'], gif: ['picture'], webp: ['picture'], mp4: ['video'], mov: ['video'], mkv: ['video'], webm: ['video'], mp3: ['sound'], wav: ['sound'], exe: ['program'], msi: ['office'], doc: ['office', 'zip', 'web', 'unknown'], xls: ['office', 'zip', 'web', 'unknown'] };
const WORD = { program: 'a program', pdf: 'a PDF', zip: 'a zipped folder', office: 'an older Office file or installer', picture: 'a picture', video: 'a video', sound: 'a sound', shortcut: 'a shortcut', web: 'a web page', unknown: 'something else', empty: 'empty' };

async function origin(file) { // the note Windows keeps beside a download
  try {
    const t = await fs.readFile(file + ':Zone.Identifier', 'utf8'), g = (k) => new RegExp(`^${k}=(.*)$`, 'mi').exec(t)?.[1]?.trim() ?? '', at = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? { site: x.hostname.replace(/^www\./, ''), lock: x.protocol === 'https:' } : null; } catch { return null; } };
    return { marked: g('ZoneId') === '3' || g('ZoneId') === '4', from: at(g('HostUrl')), page: at(g('ReferrerUrl')) };
  } catch { return { marked: false, from: null, page: null }; }
}

export class Downloads {
  constructor(folder, tell, ask) { this.folder = folder; this.tell = tell; this.ask = ask; this.known = new Map(); this.reports = new Map(); this.sizes = new Map(); try { let soon = null; this.watcher = watch(folder, () => { clearTimeout(soon); soon = setTimeout(() => this.look().then(tell, () => { }), 500); }); this.watcher.on('error', () => { }); } catch { } }
  async look() {
    let l = []; try { l = (await fs.readdir(this.folder, { withFileTypes: true })).filter((d) => d.isFile() && !/^(desktop\.ini|thumbs\.db)$|^[~.]/i.test(d.name)); } catch { return { folder: this.folder, list: [], busy: [] }; }
    const all = (await Promise.all(l.map(async (d) => { const file = path.join(this.folder, d.name), s = await fs.stat(file).catch(() => null); return s && { file, name: d.name, size: s.size, at: Math.max(s.birthtimeMs, s.mtimeMs) }; }))).filter(Boolean).sort((a, b) => b.at - a.at);
    const busy = all.filter((x) => HALF.test(x.name) && Date.now() - x.at < 5 * 60_000).map((x) => { const was = this.sizes.get(x.file), now = Date.now(); this.sizes.set(x.file, { size: x.size, at: now }); return { name: x.name.replace(HALF, ''), size: x.size, rate: was && now > was.at ? Math.max(0, (x.size - was.size) / (now - was.at) * 1000) : 0 }; });
    const list = await Promise.all(all.filter((x) => !HALF.test(x.name)).slice(0, 80).map(async (x) => { const id = createHash('sha1').update(x.file + x.size + x.at).digest('hex').slice(0, 16); let k = this.known.get(id); if (!k) this.known.set(id, k = { id, ...x, type: typeOf(x.name), what: called(x.name), ...await origin(x.file) }); const { file, ...rest } = k; return { ...rest, level: this.reports.get(id)?.level ?? null }; }));
    return { folder: this.folder, list, busy };
  }
  path(id) { const k = this.known.get(id); return k && existsSync(k.file) ? k.file : null; }

  // Looks closely at one file and says what it found, in plain words.
  async inspect(id) {
    const k = this.known.get(id), file = this.path(id); if (!file) return null; const size = (await fs.stat(file)).size, h = await fs.open(file), b = Buffer.alloc(512); let got = 0; try { got = (await h.read(b, 0, 512, 0)).bytesRead; } finally { await h.close(); }
    const kind = got ? really(b.subarray(0, got)) : 'empty', e = ext(k.name), out = [], add = (level, title, text, learn) => out.push({ level, title, text, learn });
    if (k.from) add(k.from.lock ? 'good' : 'care', `It came from ${k.from.site}`, k.from.lock ? `The way there was locked${k.page && k.page.site !== k.from.site ? `, and you started from ${k.page.site}` : ''}. Check that this is the site you meant.` : 'The way there wasn’t locked, so someone in between could have swapped the file.', 'locks');
    else add('info', k.marked ? 'It came from the internet' : 'No record of where it came from', k.marked ? 'Windows knows it was downloaded, but not from which site.' : 'It may have been made on this PC, copied here, or unzipped from another file.');
    const twice = /\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|txt|mp4|zip)\s*\.[a-z0-9]{2,5}$/i.exec(k.name), fits = FITS[e];
    if (twice && typeOf(k.name) !== 'file' && typeOf(k.name) !== 'zip') add('stop', 'Its name is trying to fool you', `It looks like a ${twice[1].toUpperCase()}, but the real ending is .${e}, which runs code. This is a common trick.`, 'files');
    else if (kind === 'program' && !PROGRAM.includes(e)) add('stop', 'It isn’t what its name says', `The name ends in .${e || 'nothing'}, but inside it is a program.`, 'files');
    else if (fits && kind !== 'empty' && !fits.includes(kind)) add('care', 'It isn’t quite what its name says', `The name says ${called(k.name)}, but inside it looks like ${WORD[kind]}.`, 'files');
    else add('good', `It’s what it says: ${called(k.name)}`, typeOf(k.name) === 'file' ? 'This kind of file only shows things. It doesn’t run by itself.' : 'The name and the contents agree.', 'files');
    if (typeOf(k.name) === 'program') {
      const s = await this.ask('file', file), who = s?.signer || s?.company;
      if (s?.signed === 'yes') add('good', `Signed by ${who || 'a known company'}`, 'A signature is like a seal: it proves who made the program, and that nobody has changed it since.', 'seals'); else if (s?.signed === 'changed') add('stop', 'The seal is broken', 'It was signed, but something changed it afterwards. Don’t run it.', 'seals');
      else if (s?.signed === 'bad') add('care', 'Windows doesn’t trust its signature', 'The seal is there, but it’s expired or from someone Windows doesn’t know.', 'seals'); else add('care', 'Nobody signed it', 'Small free programs often aren’t signed, so it isn’t proof of trouble. Run it only if you trust the site.', 'seals');
    } else if (typeOf(k.name) === 'script') add('care', 'It runs commands', 'Scripts and shortcuts can change anything you can. Only open it if you know what it’s for.', 'files');
    else if (typeOf(k.name) === 'macro') add('care', 'It can run code inside Office', 'If it asks you to “Enable content”, say no unless you know who sent it.', 'files'); else if (typeOf(k.name) === 'disk') add('care', 'It opens like a USB stick', 'Files inside a disk image can miss Windows’ usual download warning.', 'files'); else if (kind === 'zip' && typeOf(k.name) === 'zip') add('info', 'Files are packed inside', 'Look at what’s inside before you open anything, and don’t run programs straight from it.', 'files');
    if (/credential|password|passwd|backup.?codes?|recovery.?(key|code)|secret|private.?key|api.?key|\.(pem|pfx|p12|key|kdbx)$/i.test(k.name)) add('care', 'It may hold secrets', 'The name suggests passwords, codes or keys. Move it somewhere safe, like a password manager, and delete it from here.', 'files');
    const print = size < 4e9 ? await new Promise((done) => { const x = createHash('sha256'); createReadStream(file).on('data', (d) => x.update(d)).on('end', () => done(x.digest('hex'))).on('error', () => done('')); }) : '';
    const old = this.reports.get(id), report = { id, name: k.name, what: k.what, size, at: k.at, from: k.from, parts: out, print, virus: old?.virus ?? null }; this.#grade(report); this.reports.set(id, report); return report;
  }
  #grade(r) {
    const all = [...r.parts, ...(r.virus ? [r.virus] : [])].map((p) => p.level); r.level = all.includes('stop') ? 'stop' : all.includes('care') ? 'care' : 'good';
    r.title = r.level === 'stop' ? 'Don’t open this' : r.level === 'care' ? 'Take care with this one' : 'Nothing worrying found';
  }
  // Asks Windows’ own virus scanner to look at one file. It only reports: it removes nothing.
  async scan(id) {
    const file = this.path(id), r = this.reports.get(id) ?? await this.inspect(id), exe = defender(); if (!file || !r) return null;
    r.virus = !exe ? { level: 'info', title: 'Virus scan isn’t available', text: 'Microsoft Defender isn’t on this PC, or another antivirus is in charge.' } : await new Promise((done) => execFile(exe, ['-Scan', '-ScanType', '3', '-File', file, '-DisableRemediation'], { windowsHide: true, timeout: 180_000 }, (err, text) => {
      if (!err) done({ level: 'good', title: 'No virus found', text: 'Microsoft Defender checked it just now. A scan finds known threats, so new ones can still slip through.' }); else if (err.code === 2) done({ level: 'stop', title: 'Microsoft Defender found a threat', text: `${/Threat\s*:\s*(.+)/.exec(text ?? '')?.[1]?.trim() ?? 'It matches a known threat'}. Don’t open it. You can delete it.` }); else done({ level: 'info', title: 'The virus scan didn’t finish', text: 'Microsoft Defender may be off, or another antivirus is in charge.' });
    })); this.#grade(r); return r;
  }
  close() { this.watcher?.close(); }
}
function defender() {
  const base = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'Microsoft', 'Windows Defender', 'Platform'); try { for (const v of readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) { const f = path.join(base, v, 'MpCmdRun.exe'); if (existsSync(f)) return f; } } catch { }
  const f = path.join(process.env.ProgramFiles ?? 'C:\\Program Files', 'Windows Defender', 'MpCmdRun.exe'); return existsSync(f) ? f : null;
}
export const usual = () => path.join(os.homedir(), 'Downloads');
