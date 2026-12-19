'use strict';
// Contrôle statique : syntaxe JavaScript, ressources référencées, identifiants utilisés, fichiers privés.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const errors = [];
const list = (dir, ext) => fs.readdirSync(path.join(root, dir)).filter((name) => name.endsWith(ext)).map((name) => path.join(dir, name));
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

for (const file of ['server.js', ...list('lib', '.js'), ...list('assets/js', '.js'), ...list('scripts', '.js'), 'content/site.js']) {
  try { execFileSync(process.execPath, ['--check', path.join(root, file)], { stdio: 'pipe' }); } catch (error) { errors.push(`${file} : ${error.stderr}`); }
}
const routes = new Set(['/', '/admin', '/login', '/cv', '/admin/reset-password', '/api/public/cv.pdf']);
for (const file of ['index.html', 'cv-dao-koboyanda-esaie.html', ...list('pages', '.html')]) {
  const html = read(file);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  ids.filter((id, index) => ids.indexOf(id) !== index).forEach((id) => errors.push(`${file} : identifiant en double « ${id} »`));
  for (const [, target] of html.matchAll(/(?:href|src|srcset)="([^"]+)"/g)) {
    if (/^(https?:|mailto:|data:)/.test(target)) continue;
    if (target.startsWith('#')) { if (!target.startsWith('#document/') && !ids.includes(target.slice(1))) errors.push(`${file} : ancre absente « ${target} »`); continue; }
    const clean = target.split(/[?#]/)[0];
    if (!routes.has(clean) && !fs.existsSync(path.join(root, clean))) errors.push(`${file} : ressource absente « ${target} »`);
  }
}
for (const [script, pages] of [['assets/js/portfolio.js', ['index.html']], ['assets/js/interface.js', ['index.html']], ['assets/js/admin.js', list('pages', '.html')], ['assets/js/cv.js', ['pages/cv.html']]]) {
  const html = pages.map(read).join('');
  for (const [, id] of read(script).matchAll(/['"`]#([a-z][\w-]*)['"`]/g)) if (!/^([\da-f]{3}|[\da-f]{6})$/.test(id) && !html.includes(`id="${id}"`)) errors.push(`${script} : élément « #${id} » absent de la page`);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Contrôle statique : syntaxe, liens, ressources et identifiants corrects.');
