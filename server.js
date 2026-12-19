'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const readline = require('node:readline');
const { DatabaseSync } = require('node:sqlite');
const { analyzeResume, extractLines, extractText } = require('./lib/cv-extract.js');
const { buildCvPdf } = require('./lib/cv-pdf.js');

const ROOT = __dirname;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'portfolio.sqlite');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 4173);
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1';
const SESSION_MS = 8 * 60 * 60 * 1000;
const MAX_UPLOAD_BYTES = 22 * 1024 * 1024;
const VALID_SECTIONS = new Set(['education', 'experience', 'skill', 'project', 'contribution', 'certification', 'language', 'publication', 'achievement']);
const VALID_CATEGORIES = new Set(['cv_original', 'certificate', 'diploma', 'report', 'publication', 'project_image', 'other']);
const EXTENSIONS = new Map([
  ['pdf', 'application/pdf'], ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['doc', 'application/msword'], ['odt', 'application/vnd.oasis.opendocument.text'],
  ['pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], ['txt', 'text/plain'],
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'], ['gif', 'image/gif']
]);

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
    csrf_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    full_name TEXT NOT NULL,
    role TEXT NOT NULL,
    specialization TEXT NOT NULL,
    tagline TEXT NOT NULL,
    about TEXT NOT NULL,
    conviction TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    contact_public INTEGER NOT NULL DEFAULT 0,
    cv_template TEXT NOT NULL DEFAULT 'classic',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS records (
    id TEXT PRIMARY KEY,
    section TEXT NOT NULL CHECK (section IN ('education','experience','skill','project','contribution','certification','language','publication','achievement')),
    title TEXT NOT NULL,
    organization TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','private')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL UNIQUE,
    category TEXT NOT NULL CHECK (category IN ('cv_original','certificate','diploma','report','publication','project_image','other')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    record_id TEXT REFERENCES records(id) ON DELETE SET NULL,
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','private')),
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cv_imports (
    id TEXT PRIMARY KEY,
    sha256 TEXT NOT NULL UNIQUE,
    document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    extracted_text TEXT NOT NULL,
    suggestions_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review','applied')),
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS records_section_order ON records(section, visibility, sort_order);
  CREATE INDEX IF NOT EXISTS documents_category_created ON documents(category, created_at DESC);
  CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
`);

/* Ajoute aux bases existantes les colonnes apparues après leur création. */
function ensureColumns(table, columns) {
  const present = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((column) => column.name));
  for (const name of columns) if (!present.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
}
const LINK_FIELDS = { linkedinUrl: 'linkedin_url', githubUrl: 'github_url', researchgateUrl: 'researchgate_url', websiteUrl: 'website_url' };
ensureColumns('records', ['category']);
ensureColumns('profile', Object.values(LINK_FIELDS));

function isoNow() { return new Date().toISOString(); }
function uuid() { return crypto.randomUUID(); }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }

function seedDatabase() {
  const present = db.prepare('SELECT id FROM profile WHERE id = 1').get();
  if (present) return;
  const now = isoNow();
  const { profile: start, records } = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'site.js'), 'utf8').replace(/^[^{]*/, '').replace(/;\s*$/, ''));
  db.prepare(`INSERT INTO profile (id,full_name,role,specialization,tagline,about,conviction,email,phone,contact_public,cv_template,updated_at)
    VALUES (1,?,?,?,?,?,?,?,?,?,?,?)`).run(start.full_name,start.role,start.specialization,start.tagline,start.about,start.conviction,start.email,start.phone,start.contact_public ? 1 : 0,start.cv_template,now);
  const links = Object.values(LINK_FIELDS);
  db.prepare(`UPDATE profile SET ${links.map((column) => `${column}=?`).join(',')} WHERE id=1`).run(...links.map((column) => start[column] || ''));
  const add = db.prepare(`INSERT INTO records (id,section,title,category,organization,location,start_date,end_date,description,url,status,sort_order,visibility,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'public',?,?)`);
  for (const row of records) add.run(uuid(),row.section,row.title,row.category,row.organization,row.location,row.startDate,row.endDate,row.description,row.url,row.status,row.sortOrder,now,now);
}
seedDatabase();

class HttpError extends Error {
  constructor(status, message, code = 'request_error') { super(message); this.status = status; this.code = code; }
}

function cleanText(value, max = 4000) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}
function safeEmail(value) {
  const email = cleanText(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Adresse e-mail invalide.', 'invalid_email');
  return email;
}
function safeLink(value) {
  const link = cleanText(value, 1000);
  if (!link) return '';
  try { if (['http:', 'https:'].includes(new URL(link).protocol)) return link; } catch {}
  throw new HttpError(400, 'Un lien doit commencer par http:// ou https://.', 'invalid_url');
}
function safeVisibility(value, defaultValue = 'private') {
  return value === 'public' ? 'public' : value === 'private' ? 'private' : defaultValue;
}
function getProfile() { return db.prepare('SELECT * FROM profile WHERE id=1').get(); }
function getRecords() { return db.prepare('SELECT * FROM records ORDER BY section, sort_order, created_at').all(); }
/** Manière d'afficher un fichier dans la visionneuse : pdf, image, text, ou none (téléchargement seul). */
function previewKind(name) {
  const extension = getExtension(name);
  if (extension === 'pdf') return 'pdf';
  if (['txt', 'docx', 'odt'].includes(extension)) return 'text';
  return EXTENSIONS.get(extension)?.startsWith('image/') ? 'image' : 'none';
}
function documentView(row) {
  return {
    id: row.id, originalName: row.original_name, mimeType: row.mime_type, sizeBytes: row.size_bytes,
    category: row.category, title: row.title, description: row.description, recordId: row.record_id,
    visibility: row.visibility, createdAt: row.created_at, preview: previewKind(row.original_name), publicUrl: `/files/${encodeURIComponent(row.id)}`,
    downloadUrl: `/api/admin/documents/${encodeURIComponent(row.id)}/download`
  };
}
function getDocuments() { return db.prepare('SELECT * FROM documents ORDER BY created_at DESC').all().map(documentView); }
/** Contenu du portfolio. Avec includePrivate (aperçu administrateur), les brouillons sont joints et signalés. */
function siteData(includePrivate = false) {
  const { id, updated_at: updatedAt, ...profile } = getProfile();
  if (!profile.contact_public) { profile.email = ''; profile.phone = ''; }
  const filter = includePrivate ? '1=1' : "visibility='public'";
  const records = db.prepare(`SELECT id,section,title,category,organization,location,start_date AS startDate,end_date AS endDate,
    description,url,status,sort_order AS sortOrder${includePrivate ? ',visibility' : ''} FROM records WHERE ${filter} ORDER BY section,sort_order,created_at`).all();
  const visible = new Set(records.map((record) => record.id));
  const documents = db.prepare(`SELECT * FROM documents WHERE ${filter} AND category <> 'cv_original' ORDER BY created_at DESC`).all()
    .map((doc) => ({
      id: doc.id, category: doc.category, title: doc.title, description: doc.description, recordId: visible.has(doc.record_id) ? doc.record_id : null,
      extension: getExtension(doc.original_name), sizeBytes: doc.size_bytes, createdAt: doc.created_at, preview: previewKind(doc.original_name),
      publicUrl: `/files/${encodeURIComponent(doc.id)}`, ...(includePrivate ? { visibility: doc.visibility } : {})
    }));
  return { profile, records, documents, updatedAt };
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return ['', ''];
    const value = part.slice(index + 1).trim();
    try { return [part.slice(0, index).trim(), decodeURIComponent(value)]; } catch { return ['', '']; }
  }).filter(([key]) => key));
}
function getSession(req) {
  const token = parseCookies(req.headers.cookie).sid;
  if (!token || token.length > 128) return null;
  const row = db.prepare(`SELECT s.token_hash,s.csrf_token,s.expires_at,a.id AS admin_id,a.email
    FROM sessions s JOIN admins a ON a.id=s.admin_id WHERE s.token_hash=? AND s.expires_at>?`).get(hash(token), Date.now());
  return row ? { ...row, token } : null;
}
function requestOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return false;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}
function requireMutationGuard(req, session) {
  if (!requestOriginAllowed(req)) throw new HttpError(403, 'Origine de requête refusée.', 'origin_rejected');
  if (!session || req.headers['x-csrf-token'] !== session.csrf_token) throw new HttpError(403, 'Jeton de sécurité absent ou invalide.', 'csrf_invalid');
}
function sendJson(res, status, data, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(body);
}
function sendText(res, status, text, extraHeaders = {}) {
  const body = Buffer.from(text, 'utf8');
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': body.length, ...extraHeaders });
  res.end(body);
}
const compressed = new Map();
/** Envoie un fichier. Avec req, gère la revalidation (ETag) et la compression des ressources textuelles. */
function sendFile(res, filename, contentType, extraHeaders = {}, req = null) {
  if (!fs.existsSync(filename)) throw new HttpError(404, 'Fichier introuvable.', 'not_found');
  const stat = fs.statSync(filename);
  const headers = { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff', ...extraHeaders };
  if (req) {
    const tag = `W/"${stat.size.toString(36)}-${Math.round(stat.mtimeMs).toString(36)}"`;
    headers.ETag = tag;
    if (req.headers['if-none-match'] === tag) { res.writeHead(304, headers); return res.end(); }
    if (/^(text\/|image\/svg)/.test(contentType)) {
      headers.Vary = 'Accept-Encoding';
      if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
        let cached = compressed.get(filename);
        if (cached?.tag !== tag) { cached = { tag, body: zlib.gzipSync(fs.readFileSync(filename)) }; compressed.set(filename, cached); }
        res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': cached.body.length });
        return res.end(req.method === 'HEAD' ? undefined : cached.body);
      }
    }
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req?.method === 'HEAD') return res.end();
  fs.createReadStream(filename).on('error', () => res.destroy()).pipe(res);
}
function parseJsonBuffer(buffer) {
  try { return JSON.parse(buffer.toString('utf8')); }
  catch { throw new HttpError(400, 'Le JSON envoyé est invalide.', 'invalid_json'); }
}
async function readBody(req, maxBytes = 256 * 1024) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > maxBytes) throw new HttpError(413, 'Le fichier dépasse la taille autorisée.', 'body_too_large');
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) { tooLarge = true; chunks.length = 0; }
      else if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => tooLarge ? reject(new HttpError(413, 'Le fichier dépasse la taille autorisée.', 'body_too_large')) : resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.toLowerCase().includes('application/json')) throw new HttpError(415, 'Format JSON attendu.', 'content_type');
  return parseJsonBuffer(await readBody(req));
}
function parseMultipart(buffer, contentType) {
  const match = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!match) throw new HttpError(400, 'Frontière multipart absente.', 'invalid_multipart');
  const boundary = Buffer.from(`--${match[1] || match[2]}`);
  const parts = [];
  const separator = Buffer.from('\r\n\r\n');
  let cursor = buffer.indexOf(boundary);
  while (cursor >= 0) {
    cursor += boundary.length;
    if (buffer.subarray(cursor, cursor + 2).toString() === '--') break;
    if (buffer.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const headerEnd = buffer.indexOf(separator, cursor);
    if (headerEnd < 0) break;
    const headers = buffer.subarray(cursor, headerEnd).toString('utf8');
    const contentStart = headerEnd + separator.length;
    const next = buffer.indexOf(Buffer.concat([Buffer.from('\r\n'), boundary]), contentStart);
    if (next < 0) break;
    const disposition = headers.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] || '';
    const name = disposition.match(/name="([^"]*)"/i)?.[1] || '';
    const fileNameMatch = disposition.match(/filename="([^"]*)"/i);
    const data = buffer.subarray(contentStart, next);
    const mimeType = headers.match(/content-type:\s*([^\r\n]+)/i)?.[1]?.trim() || 'application/octet-stream';
    parts.push({ name, fileName: fileNameMatch ? fileNameMatch[1] : null, mimeType, data });
    cursor = next + 2;
  }
  const fields = {};
  let file = null;
  for (const part of parts) {
    if (part.fileName !== null && part.fileName !== '') file = part;
    else fields[part.name] = part.data.toString('utf8');
  }
  return { fields, file };
}
async function readMultipart(req) {
  const contentType = String(req.headers['content-type'] || '');
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) throw new HttpError(415, 'Formulaire multipart attendu.', 'content_type');
  return parseMultipart(await readBody(req, MAX_UPLOAD_BYTES + 512 * 1024), contentType);
}
function filenameSafe(value) {
  const name = path.basename(cleanText(value, 240)).replace(/[\\/\0]/g, '_');
  return name || 'document';
}
function getExtension(name) { return path.extname(name).slice(1).toLowerCase(); }
function validateFile(part) {
  if (!part || !part.data.length) throw new HttpError(400, 'Choisissez un fichier.', 'file_missing');
  if (part.data.length > MAX_UPLOAD_BYTES) throw new HttpError(413, 'La taille maximale est de 22 Mo.', 'file_too_large');
  const originalName = filenameSafe(part.fileName);
  const extension = getExtension(originalName);
  const mimeType = EXTENSIONS.get(extension);
  if (!mimeType) throw new HttpError(415, 'Ce format de fichier n’est pas pris en charge.', 'file_type');
  const signature = part.data.subarray(0, 8);
  const valid = extension === 'pdf' ? part.data.subarray(0, 5).toString() === '%PDF-'
    : ['docx', 'odt', 'pptx', 'xlsx'].includes(extension) ? signature[0] === 0x50 && signature[1] === 0x4b
    : extension === 'doc' ? signature.equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]))
    : ['jpg','jpeg'].includes(extension) ? signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff
    : extension === 'png' ? signature.subarray(0,4).equals(Buffer.from([0x89,0x50,0x4e,0x47]))
    : extension === 'gif' ? ['GIF87a','GIF89a'].includes(part.data.subarray(0,6).toString())
    : extension === 'webp' ? part.data.subarray(0,4).toString() === 'RIFF' && part.data.subarray(8,12).toString() === 'WEBP'
    : extension === 'txt' ? !part.data.subarray(0,2048).includes(0)
    : true;
  if (!valid) throw new HttpError(415, 'Le contenu ne correspond pas à l’extension du fichier.', 'file_signature');
  return { originalName, extension, mimeType };
}
function saveDocument(part, fields, options = {}) {
  const file = validateFile(part);
  const sha256 = hash(part.data);
  const duplicate = db.prepare('SELECT id,category FROM documents WHERE sha256=?').get(sha256);
  if (duplicate) throw new HttpError(409, 'Ce fichier existe déjà dans le stockage.', 'duplicate_file');
  const category = options.forceCategory || cleanText(fields.category || 'other', 40);
  if (!VALID_CATEGORIES.has(category)) throw new HttpError(400, 'Catégorie de document invalide.', 'invalid_category');
  const recordId = cleanText(fields.recordId || '', 80) || null;
  if (recordId && !db.prepare('SELECT id FROM records WHERE id=?').get(recordId)) throw new HttpError(404, 'Le projet associé n’existe plus.', 'record_not_found');
  const id = uuid();
  const storedName = `${id}.${file.extension}`;
  const visibility = category === 'cv_original' ? 'private' : safeVisibility(fields.visibility);
  const title = cleanText(fields.title || path.parse(file.originalName).name, 180);
  const description = cleanText(fields.description, 2000);
  const fullPath = path.join(UPLOAD_DIR, storedName);
  fs.writeFileSync(fullPath, part.data, { flag: 'wx', mode: 0o600 });
  try {
    db.prepare(`INSERT INTO documents (id,original_name,stored_name,mime_type,size_bytes,sha256,category,title,description,record_id,visibility,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,file.originalName,storedName,file.mimeType,part.data.length,sha256,category,title,description,recordId,visibility,isoNow());
  } catch (error) {
    fs.unlinkSync(fullPath);
    throw error;
  }
  return { id, sha256, document: documentView(db.prepare('SELECT * FROM documents WHERE id=?').get(id)) };
}

function makePassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, digest };
}
function askLine(prompt, secret = false) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    const input = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((resolve) => input.question(prompt, (answer) => { input.close(); resolve(answer); }));
  }
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    let value = '';
    process.stdout.write(prompt);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    const finish = (error) => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      process.stdout.write('\n');
      if (error) reject(error); else resolve(value);
    };
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\u0003') { finish(new Error('Interrompu.')); return; }
        if (char === '\r' || char === '\n') { finish(); return; }
        if (char === '\u007f' || char === '\b') { value = value.slice(0, -1); process.stdout.write('\b \b'); continue; }
        if (char >= ' ' && char <= '~' || char.charCodeAt(0) >= 128) { value += char; process.stdout.write(secret ? '*' : char); }
      }
    };
    stdin.on('data', onData);
  });
}
async function createAdminFromConsole() {
  const count = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
  if (process.argv[2] === 'setup-admin' && count) throw new Error('Un compte administrateur existe déjà. Utilisez `node server.js create-admin` pour en ajouter un.');
  const email = safeEmail(await askLine('Adresse e-mail administrateur : '));
  const password = await askLine('Mot de passe (12 caractères minimum) : ', true);
  if (password.length < 12) throw new Error('Le mot de passe doit contenir au moins 12 caractères.');
  const confirmation = await askLine('Confirmez le mot de passe : ', true);
  if (password !== confirmation) throw new Error('Les mots de passe ne correspondent pas.');
  const { salt, digest } = makePassword(password);
  db.prepare('INSERT INTO admins (email,salt,password_hash,created_at) VALUES (?,?,?,?)').run(email,salt,digest,isoNow());
  process.stdout.write(`Compte administrateur créé pour ${email}.\n`);
}
async function resetAdminPasswordFromConsole() {
  const email = safeEmail(await askLine('Adresse e-mail du compte à réinitialiser : '));
  const admin = db.prepare('SELECT id,email FROM admins WHERE email=?').get(email);
  if (!admin) throw new Error('Aucun compte administrateur ne correspond à cette adresse.');
  const password = await askLine('Nouveau mot de passe (12 caractères minimum) : ', true);
  if (password.length < 12) throw new Error('Le mot de passe doit contenir au moins 12 caractères.');
  const confirmation = await askLine('Confirmez le nouveau mot de passe : ', true);
  if (password !== confirmation) throw new Error('Les mots de passe ne correspondent pas.');
  const { salt, digest } = makePassword(password);
  db.prepare('UPDATE admins SET salt=?,password_hash=? WHERE id=?').run(salt,digest,admin.id);
  db.prepare('DELETE FROM sessions WHERE admin_id=?').run(admin.id);
  process.stdout.write(`Mot de passe réinitialisé pour ${admin.email}. Toutes les sessions ont été fermées.\n`);
}

const loginAttempts = new Map();
function isRateLimited(key) {
  const now = Date.now();
  const record = loginAttempts.get(key);
  if (!record || now - record.started > 15 * 60 * 1000) { loginAttempts.set(key, { started: now, count: 0 }); return false; }
  return record.count >= 6;
}
function countLoginFailure(key) {
  const now = Date.now();
  const record = loginAttempts.get(key);
  if (!record || now - record.started > 15 * 60 * 1000) loginAttempts.set(key, { started: now, count: 1 });
  else record.count++;
}
function loginSuccess(key) { loginAttempts.delete(key); }
function cookieHeader(token, maxAge) {
  return `sid=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${COOKIE_SECURE ? '; Secure' : ''}`;
}
function newSession(res, adminId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(24).toString('base64url');
  const tokenHash = hash(token);
  const expiresAt = Date.now() + SESSION_MS;
  db.prepare('INSERT INTO sessions (token_hash,admin_id,csrf_token,expires_at,created_at) VALUES (?,?,?,?,?)').run(tokenHash,adminId,csrfToken,expiresAt,isoNow());
  res.setHeader('Set-Cookie', cookieHeader(token, SESSION_MS / 1000));
  return csrfToken;
}

const ASSET_TYPES = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml' };
const PUBLIC_PAGES = new Map([['/','index.html'], ['/index.html','index.html'], ['/cv-dao-koboyanda-esaie.html','cv-dao-koboyanda-esaie.html']]);
function servePage(req, res, name) { sendFile(res, path.join(ROOT, name), ASSET_TYPES['.html'], { 'Cache-Control': 'no-cache' }, req); }
function servePublicAsset(req, res, pathname) {
  if (PUBLIC_PAGES.has(pathname)) return servePage(req, res, PUBLIC_PAGES.get(pathname));
  const asset = pathname.match(/^\/assets\/(css|js|img)\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9]+)+)$/);
  const type = asset && ASSET_TYPES[path.extname(asset[2]).toLowerCase()];
  if (!type) throw new HttpError(404, 'Ressource introuvable.', 'not_found');
  sendFile(res, path.join(ROOT, 'assets', asset[1], asset[2]), type, { 'Cache-Control': asset[1] === 'img' ? 'public, max-age=86400' : 'no-cache' }, req);
}
function notFoundPage(res) {
  const body = Buffer.from('<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page introuvable</title><link rel="stylesheet" href="/assets/css/admin.css"><body class="login-page"><main class="login-card"><p class="eyebrow">ERREUR 404</p><h1>Page introuvable</h1><p class="muted">Cette adresse ne correspond à aucune page du portfolio.</p><a class="button primary-button" href="/">Retour au portfolio</a></main></body></html>');
  res.writeHead(404, { 'Content-Type': ASSET_TYPES['.html'], 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

function insertRecord(record, visibilityDefault = 'private') {
  const section = cleanText(record.section, 32);
  const title = cleanText(record.title, 180);
  if (!VALID_SECTIONS.has(section) || !title) throw new HttpError(400, 'Rubrique et titre sont obligatoires.', 'record_invalid');
  const id = uuid();
  const now = isoNow();
  db.prepare(`INSERT INTO records (id,section,title,category,organization,location,start_date,end_date,description,url,status,sort_order,visibility,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id,section,title,cleanText(record.category,80),cleanText(record.organization,180),cleanText(record.location,180),cleanText(record.startDate,40),cleanText(record.endDate,40),
    cleanText(record.description,4000),safeLink(record.url),cleanText(record.status,100),Number(record.sortOrder)||0,safeVisibility(record.visibility,visibilityDefault),now,now
  );
  return db.prepare('SELECT * FROM records WHERE id=?').get(id);
}
function updateProfile(input, partial = false) {
  const current = getProfile();
  const value = (key, max) => cleanText(input[key] === undefined && partial ? current[({fullName:'full_name',cvTemplate:'cv_template'}[key] || key)] : input[key], max);
  const profile = {
    fullName: value('fullName',120), role: value('role',180), specialization: value('specialization',220),
    tagline: value('tagline',1200), about: value('about',4000), conviction: value('conviction',1200),
    email: value('email',254), phone: value('phone',80), contactPublic: input.contactPublic === undefined && partial ? Boolean(current.contact_public) : Boolean(input.contactPublic),
    cvTemplate: input.cvTemplate === 'compact' ? 'compact' : input.cvTemplate === 'classic' ? 'classic' : current.cv_template
  };
  if (!profile.fullName || !profile.role || !profile.specialization) throw new HttpError(400, 'Nom, statut et spécialité sont obligatoires.', 'profile_invalid');
  if (profile.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) throw new HttpError(400, 'Adresse e-mail de contact invalide.', 'invalid_email');
  const links = Object.entries(LINK_FIELDS).map(([key, column]) => input[key] === undefined ? current[column] : safeLink(input[key]));
  db.prepare(`UPDATE profile SET full_name=?,role=?,specialization=?,tagline=?,about=?,conviction=?,email=?,phone=?,contact_public=?,cv_template=?,linkedin_url=?,github_url=?,researchgate_url=?,website_url=?,updated_at=? WHERE id=1`)
    .run(profile.fullName,profile.role,profile.specialization,profile.tagline,profile.about,profile.conviction,profile.email,profile.phone,profile.contactPublic?1:0,profile.cvTemplate,...links,isoNow());
  return getProfile();
}
function assetRouteId(pathname) { return pathname.split('/').filter(Boolean).at(-1); }
function contentSecurityHeaders() {
  return {
    'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'strict-origin-when-cross-origin', 'X-Frame-Options':'SAMEORIGIN',
    'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' data: https://upload.wikimedia.org; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; object-src 'none'; frame-src 'self'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'"
  };
}

async function handleRequest(req, res) {
  for (const [key, value] of Object.entries(contentSecurityHeaders())) res.setHeader(key,value);
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`); }
  catch { throw new HttpError(400, 'URL invalide.', 'invalid_url'); }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'URL invalide.', 'invalid_url'); }
  const session = getSession(req);

  if (req.method === 'GET' && pathname === '/api/auth/session') {
    if (!session) return sendJson(res, 200, { authenticated: false });
    return sendJson(res, 200, { authenticated: true, email: session.email, csrfToken: session.csrf_token });
  }
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (!requestOriginAllowed(req)) throw new HttpError(403, 'Origine de requête refusée.', 'origin_rejected');
    const body = await readJson(req);
    const email = cleanText(body.email,254).toLowerCase();
    const attemptKey = `${req.socket.remoteAddress || 'local'}:${email}`;
    if (isRateLimited(attemptKey)) throw new HttpError(429, 'Trop de tentatives. Réessayez dans 15 minutes.', 'rate_limited');
    const admin = db.prepare('SELECT * FROM admins WHERE email=?').get(email);
    const salt = admin?.salt || 'invalid-login-salt';
    const calculated = crypto.scryptSync(String(body.password || '').slice(0,1024), salt, 64);
    const expected = Buffer.from(admin?.password_hash || crypto.scryptSync('invalid-password',salt,64).toString('hex'),'hex');
    if (!admin || expected.length !== calculated.length || !crypto.timingSafeEqual(expected,calculated)) {
      countLoginFailure(attemptKey);
      throw new HttpError(401, 'Identifiants incorrects.', 'login_failed');
    }
    loginSuccess(attemptKey);
    const csrfToken = newSession(res,admin.id);
    return sendJson(res, 200, { authenticated: true, email: admin.email, csrfToken });
  }
  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    requireMutationGuard(req,session);
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.token_hash);
    res.setHeader('Set-Cookie', cookieHeader('',0));
    return sendJson(res,200,{ok:true});
  }

  if (req.method === 'GET' && pathname === '/api/public/site') return sendJson(res,200,siteData());
  if (req.method === 'GET' && pathname === '/api/public/cv.pdf') {
    const site = siteData();
    if (url.searchParams.get('template') === 'classic' || url.searchParams.get('template') === 'compact') site.profile.cv_template = url.searchParams.get('template');
    const pdf = buildCvPdf(site);
    res.writeHead(200,{'Content-Type':'application/pdf','Content-Length':pdf.length,'Content-Disposition':`${url.searchParams.has('download') ? 'attachment' : 'inline'}; filename="CV-${site.profile.full_name.normalize('NFD').replace(/[^A-Za-z0-9 -]/g,'').trim().replace(/\s+/g,'-')}.pdf"`,'Content-Security-Policy':"frame-ancestors 'self'",'Cache-Control':'no-store'});
    return res.end(pdf);
  }
  if (req.method === 'GET' && pathname.startsWith('/files/')) {
    const id = assetRouteId(pathname);
    const document = db.prepare('SELECT * FROM documents WHERE id=?').get(id);
    if (!document) throw new HttpError(404,'Fichier introuvable.','not_found');
    if (document.visibility !== 'public' && !session) throw new HttpError(404,'Fichier introuvable.','not_found');
    const filename = path.join(UPLOAD_DIR, document.stored_name);
    if (url.searchParams.has('texte')) {
      if (previewKind(document.original_name) !== 'text') throw new HttpError(415,'Ce format n’a pas d’aperçu texte.','no_preview');
      let text = '';
      try { text = extractText(fs.readFileSync(filename), getExtension(document.original_name)); } catch { throw new HttpError(422,'Le contenu de ce fichier n’a pas pu être lu.','no_preview'); }
      return sendText(res,200,text.slice(0,200000),{'Cache-Control':'private, no-store'});
    }
    const safeName = encodeURIComponent(document.original_name).replace(/'/g,'%27');
    const inline = ['pdf','image'].includes(previewKind(document.original_name)) || document.mime_type === 'text/plain';
    const disposition = inline && !url.searchParams.has('download') ? 'inline' : 'attachment';
    const type = document.mime_type === 'text/plain' ? 'text/plain; charset=utf-8' : document.mime_type;
    return sendFile(res,filename,type,{'Content-Security-Policy':"frame-ancestors 'self'",'Content-Disposition':`${disposition}; filename*=UTF-8''${safeName}`,'Cache-Control':'private, no-store'});
  }

  if (req.method === 'GET' && (pathname === '/admin/login' || pathname === '/login')) {
    if (session) { res.writeHead(302,{Location:'/admin','Cache-Control':'no-store'}); return res.end(); }
    return servePage(req,res,'pages/admin-login.html');
  }
  if (req.method === 'GET' && pathname === '/admin/reset-password') return servePage(req,res,'pages/admin-reset.html');
  if (req.method === 'GET' && ['/admin','/admin/','/admin/dashboard'].includes(pathname)) {
    if (!session) { res.writeHead(302,{Location:'/login','Cache-Control':'no-store'}); return res.end(); }
    return sendFile(res,path.join(ROOT,'pages','admin.html'),'text/html; charset=utf-8',{'Cache-Control':'no-store'});
  }
  if (req.method === 'GET' && pathname === '/cv') return servePage(req,res,'pages/cv.html');

  if (pathname.startsWith('/api/admin/')) {
    if (!session) throw new HttpError(401,'Authentification requise.','unauthorized');
    if (req.method !== 'GET' && req.method !== 'HEAD') requireMutationGuard(req,session);

    if (req.method === 'GET' && pathname === '/api/admin/site') {
      return sendJson(res,200,{profile:getProfile(),records:getRecords(),documents:getDocuments(),imports:db.prepare(`SELECT i.id,i.sha256,i.status,i.created_at AS createdAt,d.original_name AS originalName FROM cv_imports i JOIN documents d ON d.id=i.document_id ORDER BY i.created_at DESC`).all()});
    }
    if (req.method === 'GET' && pathname === '/api/admin/preview') return sendJson(res,200,siteData(true));
    if (req.method === 'PUT' && pathname === '/api/admin/records/order') {
      const { ids } = await readJson(req);
      if (!Array.isArray(ids) || ids.length > 500) throw new HttpError(400,'Ordre invalide.','invalid_order');
      const update = db.prepare('UPDATE records SET sort_order=? WHERE id=?');
      db.exec('BEGIN IMMEDIATE');
      try { ids.forEach((id, index) => update.run(index + 1, cleanText(id,80))); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
      return sendJson(res,200,{ok:true});
    }
    if (req.method === 'PUT' && pathname === '/api/admin/password') {
      const body = await readJson(req);
      const admin = db.prepare('SELECT * FROM admins WHERE id=?').get(session.admin_id);
      const currentPassword = String(body.currentPassword || '').slice(0,1024);
      const currentHash = crypto.scryptSync(currentPassword,admin.salt,64);
      const expectedHash = Buffer.from(admin.password_hash,'hex');
      if (currentHash.length !== expectedHash.length || !crypto.timingSafeEqual(currentHash,expectedHash)) throw new HttpError(401,'Le mot de passe actuel est incorrect.','password_invalid');
      const newPassword = String(body.newPassword || '').slice(0,1024);
      if (newPassword.length < 12) throw new HttpError(400,'Le nouveau mot de passe doit contenir au moins 12 caractères.','password_too_short');
      if (newPassword !== String(body.confirmPassword || '').slice(0,1024)) throw new HttpError(400,'La confirmation du mot de passe ne correspond pas.','password_mismatch');
      const {salt,digest} = makePassword(newPassword);
      db.prepare('UPDATE admins SET salt=?,password_hash=? WHERE id=?').run(salt,digest,admin.id);
      db.prepare('DELETE FROM sessions WHERE admin_id=? AND token_hash<>?').run(admin.id,session.token_hash);
      return sendJson(res,200,{ok:true,message:'Mot de passe modifié. Les autres sessions ont été fermées.'});
    }
    if (req.method === 'PUT' && pathname === '/api/admin/profile') return sendJson(res,200,{profile:updateProfile(await readJson(req))});
    if (req.method === 'POST' && pathname === '/api/admin/records') {
      const record = insertRecord(await readJson(req));
      return sendJson(res,201,{record});
    }
    const recordMatch = pathname.match(/^\/api\/admin\/records\/([\w-]+)$/);
    if (recordMatch && req.method === 'PUT') {
      const current = db.prepare('SELECT * FROM records WHERE id=?').get(recordMatch[1]);
      if (!current) throw new HttpError(404,'Élément introuvable.','not_found');
      const body = await readJson(req);
      const merged = {
        section:body.section ?? current.section,title:body.title ?? current.title,category:body.category ?? current.category,organization:body.organization ?? current.organization,
        location:body.location ?? current.location,startDate:body.startDate ?? current.start_date,endDate:body.endDate ?? current.end_date,
        description:body.description ?? current.description,url:body.url ?? current.url,status:body.status ?? current.status,
        sortOrder:body.sortOrder ?? current.sort_order,visibility:body.visibility ?? current.visibility
      };
      const section=cleanText(merged.section,32), title=cleanText(merged.title,180);
      if (!VALID_SECTIONS.has(section)||!title) throw new HttpError(400,'Rubrique et titre sont obligatoires.','record_invalid');
      db.prepare(`UPDATE records SET section=?,title=?,category=?,organization=?,location=?,start_date=?,end_date=?,description=?,url=?,status=?,sort_order=?,visibility=?,updated_at=? WHERE id=?`)
        .run(section,title,cleanText(merged.category,80),cleanText(merged.organization,180),cleanText(merged.location,180),cleanText(merged.startDate,40),cleanText(merged.endDate,40),cleanText(merged.description,4000),safeLink(merged.url),cleanText(merged.status,100),Number(merged.sortOrder)||0,safeVisibility(merged.visibility),isoNow(),recordMatch[1]);
      return sendJson(res,200,{record:db.prepare('SELECT * FROM records WHERE id=?').get(recordMatch[1])});
    }
    if (recordMatch && req.method === 'DELETE') {
      db.prepare('DELETE FROM records WHERE id=?').run(recordMatch[1]);
      return sendJson(res,200,{ok:true});
    }
    if (req.method === 'POST' && pathname === '/api/admin/documents') {
      const {fields,file}=await readMultipart(req);
      const saved=saveDocument(file,fields);
      return sendJson(res,201,{document:saved.document});
    }
    const documentDownload = pathname.match(/^\/api\/admin\/documents\/([\w-]+)\/download$/);
    if (documentDownload && req.method === 'GET') {
      const document=db.prepare('SELECT * FROM documents WHERE id=?').get(documentDownload[1]);
      if (!document) throw new HttpError(404,'Fichier introuvable.','not_found');
      const safeName=encodeURIComponent(document.original_name).replace(/'/g,'%27');
      return sendFile(res,path.join(UPLOAD_DIR,document.stored_name),document.mime_type,{'Content-Disposition':`attachment; filename*=UTF-8''${safeName}`,'Cache-Control':'private, no-store'});
    }
    const fileReplacement = pathname.match(/^\/api\/admin\/documents\/([\w-]+)\/file$/);
    if (fileReplacement && req.method === 'PUT') {
      const current=db.prepare('SELECT * FROM documents WHERE id=?').get(fileReplacement[1]);
      if (!current) throw new HttpError(404,'Fichier introuvable.','not_found');
      const {file}=await readMultipart(req);
      const validated=validateFile(file);
      const digest=hash(file.data);
      const duplicate=db.prepare('SELECT id FROM documents WHERE sha256=? AND id<>?').get(digest,current.id);
      if (duplicate) throw new HttpError(409,'Ce fichier existe déjà dans un autre document.','duplicate_file');
      const storedName=`${uuid()}.${validated.extension}`;
      const fullPath=path.join(UPLOAD_DIR,storedName);
      fs.writeFileSync(fullPath,file.data,{flag:'wx',mode:0o600});
      try {
        db.exec('BEGIN IMMEDIATE');
        db.prepare('UPDATE documents SET original_name=?,stored_name=?,mime_type=?,size_bytes=?,sha256=? WHERE id=?')
          .run(validated.originalName,storedName,validated.mimeType,file.data.length,digest,current.id);
        if (current.category === 'cv_original') db.prepare('DELETE FROM cv_imports WHERE document_id=?').run(current.id);
        db.exec('COMMIT');
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch {}
        fs.unlinkSync(fullPath);
        throw error;
      }
      try { fs.unlinkSync(path.join(UPLOAD_DIR,current.stored_name)); } catch {}
      return sendJson(res,200,{document:documentView(db.prepare('SELECT * FROM documents WHERE id=?').get(current.id))});
    }
    const documentMatch = pathname.match(/^\/api\/admin\/documents\/([\w-]+)$/);
    if (documentMatch && req.method === 'PUT') {
      const current=db.prepare('SELECT * FROM documents WHERE id=?').get(documentMatch[1]);
      if (!current) throw new HttpError(404,'Fichier introuvable.','not_found');
      const body=await readJson(req);
      const category=cleanText(body.category ?? current.category,40);
      if (!VALID_CATEGORIES.has(category)) throw new HttpError(400,'Catégorie de document invalide.','invalid_category');
      const recordId=body.recordId === undefined ? current.record_id : cleanText(body.recordId,80)||null;
      if (recordId && !db.prepare('SELECT id FROM records WHERE id=?').get(recordId)) throw new HttpError(404,'Élément associé introuvable.','record_not_found');
      const visibility=category==='cv_original'?'private':safeVisibility(body.visibility ?? current.visibility);
      db.prepare('UPDATE documents SET title=?,description=?,category=?,record_id=?,visibility=? WHERE id=?').run(cleanText(body.title ?? current.title,180),cleanText(body.description ?? current.description,2000),category,recordId,visibility,documentMatch[1]);
      return sendJson(res,200,{document:documentView(db.prepare('SELECT * FROM documents WHERE id=?').get(documentMatch[1]))});
    }
    if (documentMatch && req.method === 'DELETE') {
      const document=db.prepare('SELECT * FROM documents WHERE id=?').get(documentMatch[1]);
      if (!document) throw new HttpError(404,'Fichier introuvable.','not_found');
      db.prepare('DELETE FROM documents WHERE id=?').run(document.id);
      try { fs.unlinkSync(path.join(UPLOAD_DIR,document.stored_name)); } catch {}
      return sendJson(res,200,{ok:true});
    }
    if (req.method === 'POST' && pathname === '/api/admin/cv-import') {
      const {fields,file}=await readMultipart(req);
      const validated=validateFile(file);
      if (!['pdf','docx','doc','odt','txt'].includes(validated.extension)) throw new HttpError(415,'Importez un PDF, un DOCX, un DOC, un ODT ou un TXT.','cv_format');
      const digest=hash(file.data);
      const old=db.prepare('SELECT id,status FROM cv_imports WHERE sha256=?').get(digest);
      if (old) throw new HttpError(409,`Ce CV a déjà été importé (statut : ${old.status}).`,'duplicate_import');
      const stored=saveDocument(file,{...fields,category:'cv_original',visibility:'private'},{forceCategory:'cv_original'});
      let extracted='';
      let lines=[];
      let extractionFailed=false;
      try { lines=extractLines(file.data,validated.extension); extracted=lines.map((line)=>line.text).join('\n'); }
      catch { extractionFailed=true; }
      const suggestions=analyzeResume(lines,getProfile());
      const importId=uuid();
      db.prepare(`INSERT INTO cv_imports (id,sha256,document_id,extracted_text,suggestions_json,status,created_at) VALUES (?,?,?,?,?,'review',?)`)
        .run(importId,digest,stored.id,extracted,JSON.stringify(suggestions),isoNow());
      const parserMessage=extracted?null:validated.extension==='doc'?'Le DOC original est conservé. Son texte n’a pas pu être extrait automatiquement ; vous pouvez saisir les rubriques manuellement.':extractionFailed?'Le fichier a été conservé, mais son analyse a échoué. Vérifiez le format puis saisissez les rubriques manuellement.':'Aucun texte exploitable n’a été trouvé ; l’original est conservé pour consultation.';
      return sendJson(res,201,{importId,document:stored.document,extractedText:extracted,suggestions,parserMessage});
    }
    const importMatch=pathname.match(/^\/api\/admin\/cv-import\/([\w-]+)$/);
    if (importMatch && req.method === 'GET') {
      const item=db.prepare('SELECT * FROM cv_imports WHERE id=?').get(importMatch[1]);
      if (!item) throw new HttpError(404,'Import introuvable.','not_found');
      return sendJson(res,200,{id:item.id,extractedText:item.extracted_text,suggestions:JSON.parse(item.suggestions_json),status:item.status});
    }
    if (req.method === 'POST' && pathname === '/api/admin/cv-import/apply') {
      const body=await readJson(req);
      const imported=db.prepare('SELECT * FROM cv_imports WHERE id=?').get(cleanText(body.importId,80));
      if (!imported) throw new HttpError(404,'Import introuvable.','not_found');
      if (imported.status==='applied') throw new HttpError(409,'Cet import a déjà été intégré.','already_applied');
      if (body.profile && typeof body.profile==='object') updateProfile(body.profile,true);
      const records=Array.isArray(body.records)?body.records.slice(0,250):[];
      let inserted=0, duplicates=0;
      for (const record of records) {
        const section=cleanText(record.section,32), title=cleanText(record.title,180);
        if (!VALID_SECTIONS.has(section)||!title) continue;
        const exists=db.prepare('SELECT id FROM records WHERE section=? AND lower(title)=lower(?)').get(section,title);
        if (exists) { duplicates++; continue; }
        let link=''; try { link=safeLink(record.url); } catch {}
        insertRecord({...record,section,title,url:link,visibility:safeVisibility(record.visibility,'private')});
        inserted++;
      }
      db.prepare("UPDATE cv_imports SET status='applied',suggestions_json=? WHERE id=?").run(JSON.stringify({profile:body.profile||{},records}),imported.id);
      return sendJson(res,200,{ok:true,inserted,duplicates,profile:getProfile()});
    }
    throw new HttpError(404,'Route d’administration introuvable.','not_found');
  }

  if (req.method === 'GET' || req.method === 'HEAD') return servePublicAsset(req,res,pathname);
  throw new HttpError(404,'Route introuvable.','not_found');
}

/** Chemin sur le disque d'un document enregistré. */
function documentFile(id) { return path.join(UPLOAD_DIR, db.prepare('SELECT stored_name FROM documents WHERE id=?').get(id).stored_name); }
module.exports = { siteData, documentFile };

const asModule = require.main !== module && !process.env.PORTFOLIO_START;
if (asModule) { /* Chargé par un script : le serveur n'est pas démarré. */ }
else if (['setup-admin','create-admin','reset-password'].includes(process.argv[2])) {
  const operation = process.argv[2] === 'reset-password' ? resetAdminPasswordFromConsole : createAdminFromConsole;
  operation().then(() => { db.close(); process.exit(0); }).catch((error) => { process.stderr.write(`${error.message}\n`); db.close(); process.exit(1); });
} else {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  // Premier démarrage sur un hébergeur sans console : le compte initial vient des variables d'environnement.
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (ADMIN_EMAIL && ADMIN_PASSWORD && !db.prepare('SELECT id FROM admins LIMIT 1').get()) {
    if (ADMIN_PASSWORD.length < 12) process.stderr.write('ADMIN_PASSWORD ignoré : 12 caractères minimum.\n');
    else {
      const { salt, digest } = makePassword(ADMIN_PASSWORD);
      db.prepare('INSERT INTO admins (email,salt,password_hash,created_at) VALUES (?,?,?,?)').run(safeEmail(ADMIN_EMAIL),salt,digest,isoNow());
      process.stdout.write('Compte administrateur initial créé.\n');
    }
  }
  const server=http.createServer((req,res) => {
    Promise.resolve(handleRequest(req,res)).catch((error) => {
      if (res.headersSent) { res.destroy(); return; }
      const status=error instanceof HttpError?error.status:500;
      if (status>=500) process.stderr.write(`${isoNow()} ${error.stack || error}\n`);
      if (status===404 && req.method==='GET' && !/^\/(api|files|assets)\//.test(req.url) && /text\/html/.test(req.headers.accept||'')) return notFoundPage(res);
      sendJson(res,status,{error:error instanceof HttpError?error.message:'Une erreur interne est survenue.',code:error instanceof HttpError?error.code:'internal_error'});
    });
  });
  server.listen(PORT,HOST,() => {
    process.stdout.write(`Portfolio en ligne : http://${HOST}:${PORT}\n`);
    process.stdout.write(`Administration : http://${HOST}:${PORT}/admin\n`);
  });
  const shutdown=()=>{ server.close(()=>{db.close();process.exit(0);}); server.closeIdleConnections(); };
  process.on('SIGINT',shutdown);
  process.on('SIGTERM',shutdown);
}
