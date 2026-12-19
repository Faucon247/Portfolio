'use strict';
// Copie le contenu PUBLIC de la base dans content/ pour un hébergement statique (GitHub Pages).
// Usage : npm run export — puis valider et envoyer le dossier content/.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { buildCvPdf } = require('../lib/cv-pdf.js');

const root = path.resolve(__dirname, '..');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const target = path.resolve(process.env.EXPORT_DIR || path.join(root, 'content'));
const database = path.join(dataDir, 'portfolio.sqlite');
if (!fs.existsSync(database)) { console.error('Aucune base trouvée. Démarrez le serveur une première fois (npm start).'); process.exit(1); }

const { siteData, documentFile } = require('../server.js');
const site = siteData();
const folder = path.join(target, 'documents');
fs.rmSync(folder, { recursive: true, force: true });
fs.mkdirSync(folder, { recursive: true });
for (const file of site.documents) {
  const name = `${file.id}.${file.extension}`;
  fs.copyFileSync(documentFile(file.id), path.join(folder, name));
  file.publicUrl = `content/documents/${name}`;
}
fs.writeFileSync(path.join(target, 'cv.pdf'), buildCvPdf(site));
site.cv = 'content/cv.pdf';
fs.writeFileSync(path.join(target, 'site.js'), `globalThis.PORTFOLIO_CONTENU = ${JSON.stringify(site, null, 2)};\n`);
console.log(`Contenu exporté : ${site.records.length} éléments, ${site.documents.length} document(s) public(s).`);
