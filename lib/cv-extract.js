'use strict';
// Extraction du texte des CV (PDF, DOCX, ODT) et repérage des rubriques.

const zlib = require('node:zlib');
const MAX_INFLATED = 40 * 1024 * 1024;

/* ---------- PDF ---------- */

function inflate(data) {
  try { return zlib.inflateSync(data, { maxOutputLength: MAX_INFLATED, finishFlush: zlib.constants.Z_SYNC_FLUSH }); }
  catch { try { return zlib.inflateRawSync(data, { maxOutputLength: MAX_INFLATED }); } catch { return null; } }
}
function readObjects(buffer) {
  const raw = buffer.toString('latin1');
  const objects = new Map();
  const finder = /(\d+)\s+\d+\s+obj\b/g;
  let match;
  while ((match = finder.exec(raw))) {
    const start = finder.lastIndex;
    const end = raw.indexOf('endobj', start);
    if (end < 0) break;
    const streamAt = raw.slice(start, end).search(/stream\r?\n/);
    const object = { dict: raw.slice(start, streamAt < 0 ? end : start + streamAt), stream: null };
    finder.lastIndex = end;
    if (streamAt >= 0) {
      let from = start + streamAt + 6;
      if (raw[from] === '\r') from++;
      if (raw[from] === '\n') from++;
      const to = raw.indexOf('endstream', from);
      if (to > 0) {
        const bytes = buffer.subarray(from, to);
        object.stream = /FlateDecode/.test(object.dict) ? inflate(bytes) : bytes;
        finder.lastIndex = to;
      }
    }
    objects.set(Number(match[1]), object);
  }
  for (const object of [...objects.values()]) {
    if (!object.stream || !/\/Type\s*\/ObjStm/.test(object.dict)) continue;
    const first = Number(object.dict.match(/\/First\s+(\d+)/)?.[1] || 0);
    const text = object.stream.toString('latin1');
    const header = text.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < header.length; i += 2) {
      const next = header[i + 3] === undefined ? text.length : first + header[i + 3];
      if (!objects.has(header[i])) objects.set(header[i], { dict: text.slice(first + header[i + 1], next), stream: null });
    }
  }
  return objects;
}
/** Valeur d'une clé de dictionnaire : référence résolue, sous-dictionnaire ou tableau. */
function entry(objects, dict, key) {
  const at = dict.search(new RegExp(`/${key}(?![A-Za-z0-9])`));
  if (at < 0) return '';
  const rest = dict.slice(at + key.length + 1).trimStart();
  const reference = rest.match(/^(\d+)\s+\d+\s+R/);
  if (reference) return objects.get(Number(reference[1]))?.dict.trim() || '';
  const pairs = rest.startsWith('<<') ? ['<<', '>>'] : rest.startsWith('[') ? ['[', ']'] : null;
  if (!pairs) return rest.match(/^\/?[^\s/<>[\]]+/)?.[0] || '';
  let depth = 0;
  for (let i = 0; i < rest.length; i++) {
    if (rest.startsWith(pairs[0], i)) { depth++; i += pairs[0].length - 1; }
    else if (rest.startsWith(pairs[1], i)) { depth--; i += pairs[1].length - 1; if (!depth) return rest.slice(0, i + 1); }
  }
  return rest;
}
function utf16(hex) {
  let out = '';
  for (let i = 0; i + 3 < hex.length; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  return out || String.fromCharCode(parseInt(hex || '0', 16));
}
function parseCMap(text) {
  const map = new Map();
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, from, to] of block[1].matchAll(/<([\dA-Fa-f]+)>\s*<([\dA-Fa-f\s]+)>/g)) map.set(parseInt(from, 16), utf16(to.replace(/\s/g, '')));
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const [, a, b, target, list] of block[1].matchAll(/<([\dA-Fa-f]+)>\s*<([\dA-Fa-f]+)>\s*(?:<([\dA-Fa-f]+)>|\[([^\]]*)\])/g)) {
      const low = parseInt(a, 16); const high = Math.min(parseInt(b, 16), low + 65535);
      const items = list ? [...list.matchAll(/<([\dA-Fa-f]+)>/g)].map((item) => utf16(item[1])) : null;
      for (let code = low; code <= high; code++) {
        if (items) { if (items[code - low] !== undefined) map.set(code, items[code - low]); }
        else { const base = utf16(target); map.set(code, base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + code - low)); }
      }
    }
  return map;
}
const cp1252 = new TextDecoder('windows-1252');
/** Certains exports (Europass) nomment toutes leurs polices pareil : la graisse est alors lue dans la police TrueType embarquée. */
function embeddedBold(file) {
  if (!file || file.length < 12) return false;
  for (let i = 0; i < file.readUInt16BE(4) && 28 + i * 16 <= file.length; i++) {
    const at = 12 + i * 16;
    const tag = file.toString('latin1', at, at + 4); const offset = file.readUInt32BE(at + 8);
    if (tag === 'OS/2' && offset + 6 <= file.length && file.readUInt16BE(offset + 4) >= 600) return true;
    if (tag === 'head' && offset + 46 <= file.length && file.readUInt16BE(offset + 44) & 1) return true;
  }
  return false;
}
function isBold(objects, dict) {
  if (/BaseFont\s*\/[^\s/]*(bold|black|semibold|heavy)/i.test(dict)) return true;
  const child = entry(objects, dict, 'DescendantFonts').match(/(\d+)\s+\d+\s+R/);
  const descriptor = entry(objects, child ? objects.get(Number(child[1]))?.dict || '' : dict, 'FontDescriptor');
  const file = descriptor.match(/\/FontFile2\s+(\d+)\s+\d+\s+R/);
  return Boolean(file) && embeddedBold(objects.get(Number(file[1]))?.stream);
}
function loadFont(objects, dict) {
  const composite = /\/Subtype\s*\/Type0/.test(dict);
  const unicodeRef = dict.match(/\/ToUnicode\s+(\d+)\s+\d+\s+R/);
  const cmap = unicodeRef && objects.get(Number(unicodeRef[1]))?.stream;
  const widths = new Map();
  if (composite) {
    const reference = entry(objects, dict, 'DescendantFonts').match(/(\d+)\s+\d+\s+R/);
    const array = entry(objects, reference ? objects.get(Number(reference[1]))?.dict || '' : '', 'W');
    const tokens = array.slice(1, -1).match(/\[[^\]]*\]|[-\d.]+/g) || [];
    for (let i = 0; i < tokens.length;) {
      const first = Number(tokens[i]);
      if (tokens[i + 1]?.startsWith('[')) { (tokens[i + 1].match(/[-\d.]+/g) || []).forEach((width, n) => widths.set(first + n, Number(width))); i += 2; }
      else { for (let code = first; code <= Math.min(Number(tokens[i + 1]), first + 65535); code++) widths.set(code, Number(tokens[i + 2])); i += 3; }
    }
  } else {
    const first = Number(entry(objects, dict, 'FirstChar')) || 0;
    (entry(objects, dict, 'Widths').match(/[-\d.]+/g) || []).forEach((width, n) => widths.set(first + n, Number(width)));
  }
  return { bytes: composite ? 2 : 1, map: cmap ? parseCMap(cmap.toString('latin1')) : null, widths, bold: isBold(objects, dict) };
}
function literalBytes(token) {
  return Buffer.from(token.slice(1, -1).replace(/\\(\r\n|[\s\S])([0-7]{0,2})/g, (_, char, digits) => {
    if (/[0-7]/.test(char)) return String.fromCharCode(parseInt(char + digits, 8) & 255);
    const value = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\n': '', '\r': '', '\r\n': '' }[char];
    return (value === undefined ? char : value) + digits;
  }), 'latin1');
}
function decodeString(token, font) {
  const hex = token.slice(1, -1).replace(/\s/g, '');
  const bytes = token[0] === '(' ? literalBytes(token) : Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex');
  let text = ''; let width = 0;
  for (let i = 0; i + font.bytes <= bytes.length; i += font.bytes) {
    const code = font.bytes === 2 ? bytes.readUInt16BE(i) : bytes[i];
    text += font.map?.get(code) ?? (font.bytes === 1 ? cp1252.decode(bytes.subarray(i, i + 1)) : '');
    width += font.widths.get(code) ?? 500;
  }
  return { text, width: width / 1000 };
}
const multiply = (a, b) => [a[0]*b[0]+a[1]*b[2], a[0]*b[1]+a[1]*b[3], a[2]*b[0]+a[3]*b[2], a[2]*b[1]+a[3]*b[3], a[4]*b[0]+a[5]*b[2]+b[4], a[4]*b[1]+a[5]*b[3]+b[5]];
function readContent(content, fonts, pieces) {
  const tokens = content.match(/\((?:\\[\s\S]|[^\\()]|\((?:\\[\s\S]|[^\\()])*\))*\)|<[\dA-Fa-f\s]*>|\[|\]|\/[^\s/<>[\]()]+|[^\s/<>[\]()]+/g) || [];
  const fallback = { bytes: 1, map: null, widths: new Map(), bold: false };
  let ctm = [1,0,0,1,0,0]; let tm = ctm; let line = ctm; let font = fallback; let size = 10; let leading = 0;
  const saved = []; let args = [];
  const show = (token) => {
    const { text, width } = decodeString(token, font);
    const at = multiply(tm, ctm);
    const scale = Math.hypot(at[0], at[1]) || 1;
    if (text) pieces.push({ text, x: at[4], y: at[5], end: at[4] + width * size * scale, size: size * scale, bold: font.bold });
    tm = multiply([1,0,0,1,width * size,0], tm);
  };
  const move = (x, y) => { line = multiply([1,0,0,1,x,y], line); tm = line; };
  for (const token of tokens) {
    const n = (index) => Number(args.at(index)) || 0;
    switch (token) {
      case 'q': saved.push(ctm); break;
      case 'Q': ctm = saved.pop() || ctm; break;
      case 'cm': ctm = multiply(args.slice(-6).map(Number), ctm); break;
      case 'BT': tm = line = [1,0,0,1,0,0]; break;
      case 'Tf': font = fonts.get(String(args.at(-2)).slice(1)) || fallback; size = n(-1); break;
      case 'TL': leading = n(-1); break;
      case 'Td': move(n(-2), n(-1)); break;
      case 'TD': leading = -n(-1); move(n(-2), n(-1)); break;
      case 'Tm': tm = line = args.slice(-6).map(Number); break;
      case 'T*': move(0, -leading); break;
      case 'Tj': if (args.length) show(args.at(-1)); break;
      case "'": case '"': move(0, -leading); if (args.length) show(args.at(-1)); break;
      case 'TJ':
        for (const item of args) {
          if (/^[(<]/.test(item)) show(item);
          else if (Number.isFinite(Number(item))) tm = multiply([1,0,0,1,-Number(item) / 1000 * size,0], tm);
        }
        break;
      default: args.push(token); continue;
    }
    args = [];
  }
}
/** Renvoie les lignes lues : { text, lead } où lead est le début en gras, s'il est suivi d'un texte normal. */
function extractPdfLines(buffer) {
  const objects = readObjects(buffer);
  const pages = [];
  const visit = (id, inherited, seen) => {
    const object = objects.get(id);
    if (!object || seen.has(id)) return;
    seen.add(id);
    const resources = entry(objects, object.dict, 'Resources') || inherited;
    const kids = entry(objects, object.dict, 'Kids');
    if (kids) { for (const kid of kids.matchAll(/(\d+)\s+\d+\s+R/g)) visit(Number(kid[1]), resources, seen); return; }
    pages.push({ dict: object.dict, resources });
  };
  const catalog = [...objects.values()].reverse().find((object) => /\/Type\s*\/Catalog/.test(object.dict));
  const root = catalog?.dict.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
  if (root) visit(Number(root[1]), '', new Set());
  const lines = [];
  for (const page of pages) {
    const fonts = new Map();
    for (const [, name, id] of entry(objects, page.resources, 'Font').matchAll(/\/([^\s/<>]+)\s+(\d+)\s+\d+\s+R/g)) {
      const object = objects.get(Number(id));
      if (object) fonts.set(name, loadFont(objects, object.dict));
    }
    const single = page.dict.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
    const list = single && objects.get(Number(single[1]))?.stream ? single[0] : entry(objects, page.dict, 'Contents');
    const content = [...list.matchAll(/(\d+)\s+\d+\s+R/g)].map((ref) => objects.get(Number(ref[1]))?.stream?.toString('latin1') || '').join('\n');
    const pieces = [];
    readContent(content, fonts, pieces);
    let current = null;
    for (const piece of pieces) {
      const last = current?.last;
      if (!last || Math.abs(piece.y - last.y) > piece.size * .45 || piece.x < last.x - piece.size) {
        current = { text: '', lead: '', mixed: false, bold: piece.bold };
        lines.push(current);
      } else {
        const gap = piece.x - last.end;
        if (gap > piece.size * .18 && !/\s$/.test(current.text) && !/^\s/.test(piece.text)) current.text += ' ';
        if (last.bold !== piece.bold && piece.text.trim()) {
          if (!current.mixed && current.bold) current.lead = current.text.trim();
          current.mixed = true;
          if (/[\p{L}\d]$/u.test(current.text) && /^[\p{L}\d]/u.test(piece.text)) current.text += ' — ';
        }
      }
      current.text += piece.text;
      current.last = piece.text.trim() ? piece : { ...piece, bold: last?.bold ?? piece.bold };
    }
  }
  return lines.map((line) => ({ text: line.text.replace(/[\s\u00a0]+/g, ' ').trim(), lead: line.lead.replace(/[\s\u00a0]+/g, ' ').trim() })).filter((line) => line.text);
}

/* ---------- DOCX / ODT ---------- */

function extractZipEntry(buffer, entryName) {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return null;
  const total = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < total; index++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    if (buffer.subarray(offset + 46, offset + 46 + nameLength).toString('utf8') === entryName) {
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50) return null;
      const dataStart = localOffset + 30 + buffer.readUInt16LE(localOffset + 26) + buffer.readUInt16LE(localOffset + 28);
      const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
      return method === 0 ? compressed : method === 8 ? zlib.inflateRawSync(compressed, { maxOutputLength: MAX_INFLATED }) : null;
    }
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return null;
}
function extractOffice(buffer, entryName) {
  const xml = extractZipEntry(buffer, entryName);
  if (!xml) return '';
  const codePoint = (code) => { try { return String.fromCodePoint(code); } catch { return ''; } };
  return xml.toString('utf8').replace(/<(?:w|text):tab\b[^>]*>/g, '\t').replace(/<(?:w:br|text:line-break)\b[^>]*>/g, '\n')
    .replace(/<text:s\b[^>]*>/g, ' ').replace(/<\/(?:w:p|text:p|text:h)>/g, '\n').replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => codePoint(Number(code))).replace(/&#x([\da-f]+);/gi, (_, code) => codePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n/g, '\n\n').trim();
}
/** Texte d'un document selon son extension ; chaîne vide si le format n'est pas lisible. */
function extractText(buffer, extension) { return extractLines(buffer, extension).map((line) => line.text).join('\n'); }
function extractLines(buffer, extension) {
  if (extension === 'pdf') return extractPdfLines(buffer);
  const text = extension === 'docx' ? extractOffice(buffer, 'word/document.xml')
    : extension === 'odt' ? extractOffice(buffer, 'content.xml')
    : extension === 'txt' ? buffer.toString('utf8') : '';
  return text.split(/\r?\n/).map((line) => ({ text: line.trim(), lead: '' })).filter((line) => line.text);
}

/* ---------- Analyse du CV (français et anglais, dont Europass) ---------- */

const HEADINGS = [
  ['language', /^(langues?|compétences linguistiques|languages?|language skills)$/i],
  ['education', /^(formations?( académiques?)?|études|éducation( et formation)?|diplômes?|parcours (académique|scolaire|universitaire)|education( (&|and) training)?)$/i],
  ['experience', /^(expériences?( professionnelles?)?|stages?( et expériences?)?|parcours professionnel|(work|professional) experience|experience)$/i],
  ['skill', /^(compétences?( (techniques|professionnelles|clés|numériques))?|(digital |technical )?skills)$/i],
  ['project', /^(projets?( académiques)?|projects?)$/i],
  ['contribution', /^(contributions?|engagements?( associatifs?)?|bénévolat|vie associative|activités associatives|volunteering)$/i],
  ['certification', /^(certifications?|certificats?|attestations?|certificates?)$/i],
  ['publication', /^(publications?|communications? scientifiques?)$/i],
  ['achievement', /^(distinctions?|récompenses?|réalisations( marquantes)?|honou?rs and awards|awards?)$/i],
  [null, /^(profil|à propos|contacts?|références?|centres? d[’']intérêts?|loisirs|hobbies( and interests)?|about me|profile|references)$/i]
];
const MONTH = '(?:janv(?:ier)?|f[ée]vr(?:ier)?|mars|avr(?:il)?|mai|juin|juil(?:let)?|ao[ûu]t|sept(?:embre)?|oct(?:obre)?|nov(?:embre)?|d[ée]c(?:embre)?|jan(?:uary)?|feb(?:ruary)?|march|apr(?:il)?|may|june?|july?|aug(?:ust)?|september|october|november|december)\\.?\\s+';
const DATE = `(?:\\d{1,2}/\\d{1,2}/\\d{4}|\\d{1,2}/\\d{4}|(?:${MONTH})?\\d{4})`;
const PERIOD = new RegExp(`^(${DATE})(?:\\s*(?:-|–|—|à|to)\\s*(${DATE}|current|present|présent|en cours|aujourd[’']hui))?(?=$|[\\s:,–—-])\\s*(.*)$`, 'i');
const BULLET = /^[•▪◦‣●·*-]\s*/;
const sentenceCase = (value) => value.length > 4 && value === value.toLocaleUpperCase('fr') ? value.charAt(0) + value.slice(1).toLocaleLowerCase('fr') : value;

function analyzeResume(lines, profile) {
  const rows = lines.map((line) => ({ text: line.text.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 600), lead: line.lead || '' })).filter((line) => line.text);
  const all = rows.map((row) => row.text).join('\n');
  const name = rows.find(({ text }) => text.length >= 4 && text.length <= 70 && /\p{L}{2}/u.test(text) && !/[@:]|\d{4}/.test(text)
    && !/^(curriculum vit[aæ]e?|cv|r[eé]sum[eé])$/i.test(text) && !HEADINGS.some(([, pattern]) => pattern.test(text)))?.text;
  const phone = all.match(/(?:\(\+\d{1,3}\)|\+\d{1,3})[\s.]?\d(?:[\s.-]?\d){6,11}/)?.[0];
  const records = [];
  const add = (section, values) => {
    const title = sentenceCase(String(values.title || '').replace(/[\s–—|:-]+$/, '').trim()).slice(0, 180);
    if (title.length < 2) return null;
    const record = { section, title, category: '', organization: '', location: '', startDate: '', endDate: '', description: '', url: '', status: '', visibility: 'private', sortOrder: records.filter((row) => row.section === section).length + 1, ...values };
    record.title = title;
    records.push(record);
    return record;
  };
  const groups = new Map();
  let section;
  for (const row of rows) {
    const heading = HEADINGS.find(([, pattern]) => pattern.test(row.text.replace(/\s*:$/, '')));
    if (heading) { [section] = heading; continue; }
    if (section) { if (!groups.has(section)) groups.set(section, []); groups.get(section).push(row); }
  }
  for (const [key, items] of groups) {
    if (key === 'skill') readSkills(items, add);
    else if (key === 'language') readLanguages(items, add);
    else if (items.some((row) => PERIOD.test(row.text))) readDated(key, items, add);
    else items.forEach((row) => add(key, { title: row.text.replace(BULLET, '') }));
  }
  return {
    profile: {
      fullName: name || profile.full_name, role: profile.role, specialization: profile.specialization, tagline: profile.tagline,
      about: profile.about, conviction: profile.conviction,
      email: all.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/)?.[0] || profile.email, phone: phone || profile.phone || ''
    },
    records: records.slice(0, 250)
  };
}
function readDated(section, items, add) {
  let record = null; let needsTitle = false; let capsTitle = false;
  for (const row of items) {
    const period = row.text.match(PERIOD);
    if (period) {
      const rest = period[3].replace(/^[\s:,–—-]+/, '').trim();
      record = add(section, { title: 'Sans titre', startDate: period[1], endDate: /^(current|present|présent|aujourd)/i.test(period[2] || '') ? 'en cours' : period[2] || '', location: rest });
      needsTitle = true; capsTitle = false;
      continue;
    }
    if (!record) { add(section, { title: row.text.replace(BULLET, '') }); continue; }
    if (needsTitle) {
      needsTitle = false;
      let title = row.lead || row.text; let rest = row.lead ? row.text.slice(row.lead.length) : '';
      capsTitle = row.text === row.text.toLocaleUpperCase('fr');
      if (!row.lead || rest.length < 3) [title, rest] = [row.text, ''];
      const split = title.match(/^(.{3,}?)\s*(?:\s[–—|]\s|-\s)\s*(.+)$/);
      if (split) { title = split[1]; if (!rest) rest = split[2]; else record.organization = split[2]; }
      rest = rest.replace(/^[\s–—|:-]+/, '').trim();
      record.title = sentenceCase(title.replace(/[\s–—|:-]+$/, '').trim()).slice(0, 180);
      if (capsTitle || !row.lead) record.organization ||= rest; else record.description = rest;
      continue;
    }
    if (capsTitle && !BULLET.test(row.text) && row.text === row.text.toLocaleUpperCase('fr')) { record.organization = `${record.organization} ${row.text}`.trim(); continue; }
    capsTitle = false;
    const link = row.text.match(/https?:\/\/\S+/)?.[0];
    if (link && /^(link|lien)?\s*:?\s*https?:/i.test(row.text)) { record.url = link; continue; }
    const starts = BULLET.test(row.text) || /^[^:]{3,40}:/.test(row.text);
    record.description = `${record.description}${record.description ? (starts ? '\n' : ' ') : ''}${row.text.replace(BULLET, '• ').replace(/^([^:]{3,40}):(?=\p{L})/u, '$1 : ')}`.slice(0, 4000);
  }
}
function readSkills(items, add) {
  if (!items.some((row) => row.text.includes('|'))) {
    items.forEach((row) => add('skill', { title: row.text.replace(BULLET, '') }));
    return;
  }
  const blocks = [];
  items.forEach((row, index) => {
    const opens = !row.text.includes('|') && items[index + 1]?.text.includes('|') && !items[index + 1].text.startsWith('|');
    if (opens || !blocks.length) blocks.push({ category: opens ? sentenceCase(row.text) : '', text: opens ? '' : row.text });
    else blocks.at(-1).text += ` ${row.text}`;
  });
  const seen = new Set();
  for (const block of blocks) for (const part of block.text.split('|')) {
    const title = part.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    add('skill', { title: title.charAt(0).toLocaleUpperCase('fr') + title.slice(1), category: block.category.charAt(0).toLocaleUpperCase('fr') + block.category.slice(1) });
  }
}
function readLanguages(items, add) {
  for (const { text } of items) {
    const native = text.match(/^(?:mother tongue|langues? maternelles?)[^:]*:\s*(.+)$/i);
    if (native) { native[1].split(/[|,]/).forEach((name) => name.trim() && add('language', { title: name.trim(), status: 'Langue maternelle' })); continue; }
    if (/^(levels?|niveaux?)\b|^(understanding|listening|reading|writing|speaking|comprendre|écouter|parler|écrire|lire)\b/i.test(text)) continue;
    const levels = text.match(/^(.+?)((?:\s+[ABC][12]){2,})$/);
    if (levels) { const found = [...new Set(levels[2].trim().split(/\s+/))]; add('language', { title: levels[1], status: `Niveau ${found.join(' / ')}` }); continue; }
    add('language', { title: text.replace(BULLET, '') });
  }
}

module.exports = { analyzeResume, extractLines, extractText };
