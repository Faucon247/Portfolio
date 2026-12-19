'use strict';
// Lance l'application sur une base jetable avec un compte de test local.
// Ne touche jamais au dossier data/ réel. Usage : npm run dev:test
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = path.join(os.tmpdir(), 'dao-portfolio-dev-test');
fs.rmSync(dir, { recursive: true, force: true });
process.env.DATA_DIR = dir;
process.env.HOST = '127.0.0.1';
process.env.PORT = '4180';
process.env.ADMIN_EMAIL = 'demo@portfolio.test';
process.env.ADMIN_PASSWORD = 'Demo-Local-Only-2026';
process.env.PORTFOLIO_START = '1';
require('../server.js');
