'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const Database = require('../modules/database');

const repo = path.resolve(__dirname, '..');
const pilotRoot = path.resolve(repo, '..', 'pilot-plan-production');
const data = path.join(pilotRoot, 'data');
const database = path.join(data, 'marand-pilot.sqlite3');
const credentialsDir = process.env.MARAND_PILOT_CREDENTIALS_DIRECTORY || path.join(os.homedir(), 'AppData', 'Local', 'MarandTech', 'PlanProdukcjiPilot');
const credentials = path.join(credentialsDir, 'ADMIN-ACCESS.txt');
const integrations = path.join(pilotRoot, 'integrations');
const integrationConfig = path.join(integrations, 'config.json');
const pilotUrl = process.env.MARAND_PILOT_PUBLIC_URL || 'http://127.0.0.1:8766/testowe/plan-produkcji';

if (fs.existsSync(database) || fs.existsSync(credentials)) throw new Error(`Pilotaż już istnieje. Niczego nie nadpisuję w ${pilotRoot}.`);
fs.mkdirSync(path.join(data, 'documents'), { recursive: true });
fs.mkdirSync(path.join(data, 'photos'), { recursive: true });
fs.mkdirSync(path.join(data, 'sales-quotes'), { recursive: true });
fs.mkdirSync(path.join(data, 'yarn-orders'), { recursive: true });
fs.mkdirSync(integrations, { recursive: true });
fs.mkdirSync(path.join(pilotRoot, 'logs'), { recursive: true });
fs.mkdirSync(credentialsDir, { recursive: true });
fs.writeFileSync(integrationConfig, `${JSON.stringify({
  pilot: true,
  ai: { enabled: false },
  google_sheets: { enabled: false },
  employee_updater: { enabled: false },
  note: 'Konfiguracja pilotażu. Integracje zewnętrzne są wyłączone.',
}, null, 2)}\n`, { flag: 'wx' });
fs.writeFileSync(path.join(data, 'secret.key'), `${crypto.randomBytes(32).toString('hex')}\n`, { flag: 'wx' });

const password = crypto.randomBytes(24).toString('base64url');
const salt = crypto.randomBytes(16).toString('hex');
const hash = crypto.scryptSync(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
const db = new DatabaseSync(database, { timeout: 15000, enableForeignKeyConstraints: true });
try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
  Database.migrate(db, database);
  db.prepare("INSERT INTO users(login,name,role,password) VALUES('pilot-admin','Wojtek Mantusz · pilot','admin',?)")
    .run(`scrypt:32768:8:1$${salt}$${hash}`);
  if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('Nowa baza pilotażu nie przeszła kontroli integralności.');
} finally { db.close(); }
fs.writeFileSync(credentials, `Dostęp administratora do pilotażu Planu produkcji\n\nAdres: ${pilotUrl}\nLogin: pilot-admin\nHasło: ${password}\n\nInstancja testowa. Dane są odseparowane od programu pracowników.\n`, { flag: 'wx', mode: 0o600 });
console.log(`Gotowa baza pilotażu: ${database}`);
console.log(`Osobny folder dokumentów: ${path.join(data, 'documents')}`);
console.log(`Osobna konfiguracja integracji: ${integrationConfig}`);
console.log(`Dane logowania zapisane lokalnie: ${credentials}`);
