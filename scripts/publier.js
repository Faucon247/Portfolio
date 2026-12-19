'use strict';
// Publie le contenu PUBLIC du Dashboard : export dans content/, puis envoi sur GitHub.
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const readline = require('node:readline/promises');

const root = path.resolve(__dirname, '..');
const git = (...args) => execFileSync('git', ['-c', 'core.safecrlf=false', ...args], { cwd: root, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'] }).trim();
const stop = (message) => { console.error(message); process.exit(1); };

(async () => {
  if (spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'export-static.js')], { cwd: root, stdio: 'inherit' }).status !== 0) process.exit(1);
  const branch = git('branch', '--show-current');
  git('fetch', '--quiet', 'origin');
  if (Number(git('rev-list', '--count', `HEAD..origin/${branch}`))) stop('GitHub contient des modifications absentes de cet ordinateur. Rien n’a été envoyé : récupérez-les d’abord (git pull).');
  git('add', '--', 'content');
  const changes = git('diff', '--cached', '--name-status', '--', 'content');
  const waiting = Number(git('rev-list', '--count', `origin/${branch}..HEAD`));
  if (!changes && !waiting) { console.log('Rien de nouveau à publier.'); return; }
  console.log(`\nÀ publier :\n${changes || `${waiting} envoi(s) en attente`}\n`);
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = await input.question('Rendre ce contenu public sur GitHub ? (o/n) ');
  input.close();
  if (!/^o(ui)?$/i.test(answer.trim())) { git('reset', '--quiet', '--', 'content'); console.log('Annulé : rien n’a été envoyé.'); return; }
  if (changes) git('commit', '--quiet', '-m', 'Mettre à jour le contenu du portfolio', '--', 'content');
  if (spawnSync('git', ['push', 'origin', branch], { cwd: root, stdio: 'inherit' }).status !== 0) stop('L’envoi a échoué. Vérifiez votre connexion à Internet et à GitHub, puis relancez ce fichier.');
  console.log('\nPublié. La page GitHub se met à jour en une à deux minutes.');
})().catch((error) => stop(error.code === 'ENOENT' ? 'Git est introuvable. Installez-le depuis https://git-scm.com, puis réessayez.' : error.message));
