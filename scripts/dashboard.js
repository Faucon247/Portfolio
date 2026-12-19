'use strict';
// Lance le site sur cet ordinateur et ouvre la connexion. Au premier lancement, crée d'abord le compte.
process.removeAllListeners('warning'); // Évite les avertissements techniques de Node au milieu de la saisie.
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const root = path.resolve(__dirname, '..');
const server = ['--disable-warning=ExperimentalWarning', path.join(root, 'server.js')];
const database = path.join(path.resolve(process.env.DATA_DIR || path.join(root, 'data')), 'portfolio.sqlite');
const address = `http://127.0.0.1:${Number(process.env.PORT || 4173)}`;

const running = () => fetch(`${address}/api/auth/session`).then((response) => response.ok).catch(() => false);
function hasAccount() {
  if (!fs.existsSync(database)) return false;
  const db = new DatabaseSync(database, { readOnly: true });
  try { return Boolean(db.prepare('SELECT id FROM admins LIMIT 1').get()); } catch { return false; } finally { db.close(); }
}
function openBrowser() {
  const target = `${address}/#connexion`;
  if (process.env.NO_BROWSER) return;
  const [command, args] = process.platform === 'win32' ? ['explorer.exe', [target]] : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

(async () => {
  if (await running()) { console.log('Le site est déjà lancé. Ouverture de la connexion.'); openBrowser(); return; }
  if (!hasAccount()) {
    console.log('Premier lancement : créez votre accès au Dashboard.');
    console.log('Le mot de passe s’affiche en étoiles et doit compter au moins 12 caractères.\n');
    for (let attempt = 1; !hasAccount(); attempt += 1) {
      spawnSync(process.execPath, [...server, 'setup-admin'], { stdio: 'inherit', cwd: root });
      if (hasAccount()) break;
      if (attempt === 3) { console.error('\nAucun compte créé. Relancez ce fichier pour réessayer.'); process.exitCode = 1; return; }
      console.log('\nRecommençons.\n');
    }
  }
  const child = spawn(process.execPath, server, { stdio: 'inherit', cwd: root });
  let stopped = false;
  child.on('exit', (code) => { stopped = true; process.exitCode = code || 0; });
  for (let wait = 0; wait < 40 && !stopped; wait += 1) {
    if (await running()) {
      console.log('\nLa connexion s’ouvre dans votre navigateur.');
      console.log('Gardez cette fenêtre ouverte pendant que vous utilisez le Dashboard ; fermez-la pour arrêter.');
      openBrowser();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!stopped) console.error('Le site ne répond pas. Fermez cette fenêtre, puis réessayez.');
})();
