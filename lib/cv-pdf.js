'use strict';
// Génère le CV au format PDF à partir des données publiques, sans dépendance.

const CP1252 = { '€':128,'‚':130,'„':132,'…':133,'†':134,'‰':137,'Š':138,'‹':139,'Œ':140,'Ž':142,'‘':145,'’':146,'“':147,'”':148,'•':149,'–':150,'—':151,'™':153,'š':154,'›':155,'œ':156,'ž':158,'Ÿ':159 };
// Chasses Helvetica (millièmes de cadratin) des caractères 32 à 126.
const WIDTHS = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];

const OTHER_WIDTHS = { 133:1000, 145:222, 146:222, 147:333, 148:333, 149:350, 150:556, 151:1000, 156:944, 183:278, 230:889 };

function codes(text) {
  const output = [];
  for (const char of String(text ?? '').normalize('NFC')) {
    let code = CP1252[char] ?? char.codePointAt(0);
    if (code > 255) { code = char.normalize('NFD').codePointAt(0); if (code > 126) continue; }
    if (code >= 32) output.push(code);
  }
  return output;
}
function escapeText(text) {
  return codes(text).map((code) => [40, 41, 92].includes(code) ? `\\${String.fromCharCode(code)}`
    : code >= 127 ? `\\${code.toString(8).padStart(3, '0')}` : String.fromCharCode(code)).join('');
}
function measure(text, size, bold) {
  let total = 0;
  for (const code of codes(text)) {
    if (OTHER_WIDTHS[code]) { total += OTHER_WIDTHS[code]; continue; }
    const base = code < 127 ? code : String.fromCharCode(code).normalize('NFD').charCodeAt(0);
    total += WIDTHS[base - 32] ?? 600;
  }
  return total / 1000 * size * (bold ? 1.07 : 1);
}

const LABELS = {
  education: 'Formation', experience: 'Expériences', skill: 'Compétences', project: 'Dossiers et projets', contribution: 'Contributions',
  certification: 'Certifications', language: 'Langues', publication: 'Publications', achievement: 'Réalisations'
};
const INK = '0.03 0.08 0.15', BODY = '0.26 0.33 0.42', SOFT = '0.40 0.48 0.57', GREEN = '0.00 0.49 0.32';

function buildCvPdf(site) {
  const { profile } = site;
  const compact = profile.cv_template === 'compact';
  const margin = compact ? 46 : 56;
  const width = 595 - margin * 2;
  const size = compact ? 9 : 10;
  const step = compact ? 12.2 : 14.6;
  const pages = [];
  let commands; let y;

  const draw = (text, x, at, fontSize, bold, color) => commands.push(`${color} rg BT /${bold ? 'F2' : 'F1'} ${fontSize} Tf ${x.toFixed(1)} ${at.toFixed(1)} Td (${escapeText(text)}) Tj ET`);
  const newPage = () => {
    commands = []; pages.push(commands); y = 786;
    if (pages.length > 1) { commands.push('0.00 0.66 0.42 rg 0 836 595 6 re f'); draw(profile.full_name, margin, 808, 8.5, true, SOFT); }
  };
  const ensure = (height) => { if (y - height < 58) newPage(); };
  const wrap = (text, fontSize, bold, available) => {
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && measure(next, fontSize, bold) > available) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };
  const paragraph = (text, options = {}) => {
    const { fontSize = size, bold = false, color = BODY, x = margin, available = width, lineStep = step } = options;
    for (const source of String(text || '').split('\n')) for (const line of wrap(source, fontSize, bold, available)) {
      ensure(lineStep);
      draw(line, x, y, fontSize, bold, color);
      y -= lineStep;
    }
  };
  const heading = (label) => {
    ensure(step * 4);
    y -= compact ? 9 : 14;
    draw(label.toLocaleUpperCase('fr'), margin, y, compact ? 10 : 11, true, GREEN);
    commands.push(`0.80 0.85 0.89 RG 0.6 w ${margin} ${(y - 6).toFixed(1)} m ${595 - margin} ${(y - 6).toFixed(1)} l S`);
    y -= step + 7;
  };

  newPage();
  const nameSize = compact ? 22 : 26;
  const contact = profile.contact_public ? [profile.email, profile.phone, profile.linkedin_url].filter(Boolean).join('  ·  ') : '';
  const roleLines = wrap([profile.role, profile.specialization].filter(Boolean).join(' — '), 11, false, width);
  const nameLines = wrap(profile.full_name, nameSize, true, width);
  const contactLines = contact ? wrap(contact, 9, false, width) : [];
  const band = 46 + nameLines.length * (nameSize + 4) + roleLines.length * 15 + contactLines.length * 13;
  commands.push(`0.03 0.08 0.15 rg 0 ${842 - band} 595 ${band} re f`, `0.00 0.66 0.42 rg 0 ${842 - band - 4} 595 4 re f`);
  y = 842 - 30 - nameSize * .75;
  nameLines.forEach((line) => { draw(line, margin, y, nameSize, true, '1 1 1'); y -= nameSize + 4; });
  roleLines.forEach((line) => { draw(line, margin, y, 11, false, '0.75 0.81 0.87'); y -= 15; });
  contactLines.forEach((line) => { draw(line, margin, y, 9, false, '0.55 0.85 0.72'); y -= 13; });
  y = 842 - band - 22;

  if (profile.about || profile.tagline) {
    heading('Profil');
    paragraph(profile.about);
    if (profile.tagline) { y -= 3; paragraph(profile.tagline); }
  }
  for (const section of Object.keys(LABELS)) {
    const rows = site.records.filter((record) => record.section === section);
    if (!rows.length) continue;
    heading(LABELS[section]);
    if (section === 'skill' && rows.some((row) => row.category)) {
      for (const category of [...new Set(rows.map((row) => row.category))]) {
        ensure(step * 2);
        if (category) paragraph(category, { bold: true, color: INK });
        paragraph(rows.filter((row) => row.category === category).map((row) => row.title).join('  ·  '));
        y -= 4;
      }
      continue;
    }
    for (const record of rows) {
      ensure(step * 3);
      const dates = [record.startDate, record.endDate].filter(Boolean).join(' – ');
      const dateWidth = dates ? measure(dates, size - 1, false) + 14 : 0;
      if (dates) draw(dates, 595 - margin - dateWidth + 14, y, size - 1, false, SOFT);
      paragraph(record.title, { bold: true, color: INK, available: width - dateWidth });
      const meta = [record.organization, record.location, section === 'language' ? record.status : ''].filter(Boolean).join(' · ');
      if (meta) paragraph(meta, { fontSize: size - .5, color: SOFT });
      if (record.description) paragraph(record.description);
      y -= compact ? 4 : 7;
    }
  }

  const objects = [null, '<< /Type /Catalog /Pages 2 0 R /Lang (fr) >>', '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const pageIds = [];
  pages.forEach((pageCommands, index) => {
    commands = pageCommands;
    if (pages.length > 1) draw(`${index + 1} / ${pages.length}`, 595 - margin - 20, 30, 8, false, SOFT);
    const stream = `${pageCommands.join('\n')}\n`;
    const contentId = objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}endstream`) - 1;
    pageIds.push(objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`) - 1);
  });
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const infoId = objects.push(`<< /Title (CV ${escapeText(profile.full_name)}) /Author (${escapeText(profile.full_name)}) >>`) - 1;
  let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  for (let id = 1; id < objects.length; id++) { offsets[id] = pdf.length; pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`; }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

module.exports = { buildCvPdf };
