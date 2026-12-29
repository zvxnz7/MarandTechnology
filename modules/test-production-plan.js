'use strict';

const V = require('../views');
const YarnOrders = require('./yarn-order-support');

const ROOT = '/testowe/plan-produkcji';
const MACHINES = [
  ['S1', 'Snucie · HKS2 186″'], ['S2', 'Snucie · HKS2 218″'], ['S3', 'Snucie · HKS2 218″'],
  ['M1', 'M1 · HKS2 186″'], ['M2', 'M2 · HKS2 218″'], ['M3', 'M3 · HKS2 218″'], ['M4', 'M4 · HKS3 186″'],
  ['M5', 'M5 · HKS3 210″'], ['M6', 'M6 · HKS3 238″'], ['M7', 'M7 · HKS4 210″'], ['M8', 'M8 · RD6 E22'],
  ['B1', 'B1 · HKS3/2'], ['B2', 'B2 · RD6 E16'], ['B3', 'B3 · RD6 E12'],
];
const MACHINE_NAMES = new Map(MACHINES);
const BLOCK_TYPES = new Map([['production', 'Produkcja'], ['trial', 'Próba'], ['stop', 'Postój']]);
const UNITS = new Map([['szt', 'szt.'], ['kg', 'kg'], ['mb', 'mb']]);
const QUEUE_TYPES = new Map([['snucie', 'Snucie'], ['dziewiarska', 'Dziewiarska']]);
const DAY_OFF_TYPES = new Map([['holiday', 'Święto'], ['vacation', 'Urlop'], ['closure', 'Zamknięcie'], ['other', 'Inne']]);
const STATUS = new Map([['planned', 'Zaplanowane'], ['draft', 'W przygotowaniu'], ['closed', 'WZ zamknięta']]);
const esc = V.esc;
const stamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const machineLabel = (id, name = MACHINE_NAMES.get(id) || id) => /^S\d+$/.test(id) ? id : `${id} ${String(name).replace(new RegExp(`^${id}\\s*[·-]?\\s*`), '').trim()}`.trim();
const machineOptions = selected => MACHINES.map(([id, name]) => `<option value="${id}"${id === selected ? ' selected' : ''}>${esc(machineLabel(id, name))}</option>`).join('');
const optionList = (items, selected, titleOf) => items.map(item => {
  const value = typeof item === 'string' ? item : item.value;
  const title = typeof item === 'string' ? item : titleOf(item);
  return `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(title)}</option>`;
}).join('');

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
function plusDays(date, amount) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
function isWorkingDay(date, daysOff = [], workingSaturdays = []) {
  if (daysOff.some(item => item.start_date <= date && item.end_date >= date)) return false;
  if (workingSaturdays.some(item => item.day === date)) return true;
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6;
}
function nextWorkingDay(date, daysOff = [], workingSaturdays = []) {
  let value = date;
  while (!isWorkingDay(value, daysOff, workingSaturdays)) value = plusDays(value, 1);
  return value;
}
function addWorkingDays(start, duration, daysOff = [], workingSaturdays = []) {
  let date = nextWorkingDay(start, daysOff, workingSaturdays);
  let remaining = duration;
  while (remaining > 1) {
    date = plusDays(date, 1);
    if (isWorkingDay(date, daysOff, workingSaturdays)) remaining -= 1;
  }
  return date;
}
function workingDaysInclusive(start, end, daysOff = [], workingSaturdays = []) {
  if (!validDate(start) || !validDate(end) || end < start) return 0;
  let count = 0;
  for (let date = start; date <= end; date = plusDays(date, 1)) if (isWorkingDay(date, daysOff, workingSaturdays)) count += 1;
  return count;
}
function listDaysOff(db) {
  return db.prepare('SELECT * FROM test_plan_days_off WHERE archived_at IS NULL ORDER BY start_date,id').all();
}
function listWorkingSaturdays(db) {
  return db.prepare('SELECT * FROM test_plan_workday_overrides WHERE archived_at IS NULL ORDER BY day,id').all();
}
function monday(date) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() - ((value.getUTCDay() + 6) % 7));
  return value.toISOString().slice(0, 10);
}
function dayIndex(date, origin) {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${origin}T00:00:00Z`)) / 86400000);
}
function number(value, maximum = 100000000) {
  const parsed = Number(String(value ?? '').replace(',', '.'));
  return Number.isFinite(parsed) && parsed > 0 && parsed <= maximum ? parsed : null;
}
function integer(value, maximum = 100000000) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 && parsed <= maximum ? parsed : null;
}
function quantity(value, unit) {
  return `${new Intl.NumberFormat('pl-PL', { maximumFractionDigits: unit === 'szt' ? 0 : 1 }).format(value)} ${UNITS.get(unit) || unit}`;
}
function dateSpan(start, end, daysOff = [], workingSaturdays = [], fixedDays = null) {
  const days = Number(fixedDays) > 0 ? Number(fixedDays) : workingDaysInclusive(start, end, daysOff, workingSaturdays);
  return `${V.datepl(start)} – ${V.datepl(end)} · ${days} ${days === 1 ? 'dzień roboczy' : 'dni roboczych'}`;
}
function dateTime(value) {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat('pl-PL', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Warsaw' }).format(parsed) : '—';
}
function appendHistory(db, blockId, kind, before, after, actorId, timestamp) {
  db.prepare('INSERT INTO test_plan_block_history(block_id,event_kind,before_json,after_json,actor_id,created_at) VALUES(?,?,?,?,?,?)')
    .run(blockId, kind, JSON.stringify(before || {}), JSON.stringify(after || {}), actorId, timestamp);
}

function initialize(db, options = {}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS test_plan_orders (
      id INTEGER PRIMARY KEY,
      article_id INTEGER REFERENCES articles(id),
      symbol TEXT NOT NULL,
      quantity REAL NOT NULL CHECK(quantity > 0),
      unit TEXT NOT NULL CHECK(unit IN ('szt','kg','mb')),
      client TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'Średni',
      requested_at TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      updated_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived_at TEXT
    );
    CREATE INDEX IF NOT EXISTS test_plan_orders_recent ON test_plan_orders(archived_at,requested_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS test_plan_order_wz (
      id INTEGER PRIMARY KEY,
      order_id INTEGER NOT NULL REFERENCES test_plan_orders(id) ON DELETE CASCADE,
      shipment_article_id INTEGER NOT NULL UNIQUE REFERENCES shipment_articles(id) ON DELETE CASCADE,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS test_plan_order_wz_order ON test_plan_order_wz(order_id,id);
    CREATE TABLE IF NOT EXISTS test_plan_blocks (
      id INTEGER PRIMARY KEY,
      machine TEXT NOT NULL CHECK(machine IN ('S1','S2','S3','M1','M2','M3','M4','M5','M6','M7','M8','B1','B2','B3')),
      kind TEXT NOT NULL CHECK(kind IN ('production','trial','stop')),
      article_id INTEGER REFERENCES articles(id),
      title TEXT NOT NULL,
      quantity REAL CHECK(quantity IS NULL OR quantity > 0),
      unit TEXT CHECK(unit IS NULL OR unit IN ('szt','kg','mb')),
      planned_start TEXT NOT NULL,
      planned_end TEXT NOT NULL,
      planned_duration_days INTEGER CHECK(planned_duration_days IS NULL OR planned_duration_days BETWEEN 1 AND 3650),
      forecast_start TEXT NOT NULL,
      forecast_end TEXT NOT NULL,
      duration_days INTEGER CHECK(duration_days IS NULL OR duration_days BETWEEN 1 AND 3650),
      actual_end TEXT,
      change_reason TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),
      updated_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      archived_at TEXT,
      CHECK(planned_start <= planned_end),
      CHECK(forecast_start <= forecast_end),
      CHECK(actual_end IS NULL OR forecast_start <= actual_end)
    );
    CREATE INDEX IF NOT EXISTS test_plan_blocks_calendar ON test_plan_blocks(archived_at,machine,forecast_start,forecast_end);
    CREATE TABLE IF NOT EXISTS test_plan_queue (
      id INTEGER PRIMARY KEY,
      queue_type TEXT NOT NULL CHECK(queue_type IN ('snucie','dziewiarska')),
      article_id INTEGER REFERENCES articles(id),
      title TEXT NOT NULL,
      duration_days INTEGER NOT NULL CHECK(duration_days BETWEEN 1 AND 3650),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      assigned_block_id INTEGER REFERENCES test_plan_blocks(id),
      assigned_at TEXT,
      archived_at TEXT
    );
    CREATE INDEX IF NOT EXISTS test_plan_queue_pending ON test_plan_queue(archived_at,assigned_block_id,queue_type,created_at,id);
    CREATE TABLE IF NOT EXISTS test_plan_days_off (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK(kind IN ('holiday','vacation','closure','other')),
      label TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      archived_at TEXT,
      CHECK(start_date <= end_date)
    );
    CREATE INDEX IF NOT EXISTS test_plan_days_off_calendar ON test_plan_days_off(archived_at,start_date,end_date);
    CREATE TABLE IF NOT EXISTS test_plan_workday_overrides (
      id INTEGER PRIMARY KEY,
      day TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT 'Sobota robocza',
      created_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      archived_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS test_plan_workday_overrides_active ON test_plan_workday_overrides(day) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS test_plan_block_history (
      id INTEGER PRIMARY KEY,
      block_id INTEGER NOT NULL REFERENCES test_plan_blocks(id) ON DELETE CASCADE,
      event_kind TEXT NOT NULL,
      before_json TEXT NOT NULL DEFAULT '{}',
      after_json TEXT NOT NULL DEFAULT '{}',
      actor_id INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS test_plan_block_history_recent ON test_plan_block_history(block_id,id DESC);
    CREATE TABLE IF NOT EXISTS test_plan_notes (
      id INTEGER PRIMARY KEY,
      content TEXT NOT NULL,
      machine TEXT CHECK(machine IS NULL OR machine IN ('S1','S2','S3','M1','M2','M3','M4','M5','M6','M7','M8','B1','B2','B3')),
      article_id INTEGER REFERENCES articles(id),
      created_by INTEGER REFERENCES users(id),
      updated_by INTEGER REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      archived_at TEXT
    );
    CREATE INDEX IF NOT EXISTS test_plan_notes_recent ON test_plan_notes(archived_at,updated_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS test_plan_demo_state (
      state_key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);
  if (!db.prepare('PRAGMA table_info(test_plan_queue)').all().some(column => column.name === 'sort_order')) {
    db.exec('ALTER TABLE test_plan_queue ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0');
  }
  const blockColumns = new Set(db.prepare('PRAGMA table_info(test_plan_blocks)').all().map(column => column.name));
  if (!blockColumns.has('duration_days')) {
    db.exec('ALTER TABLE test_plan_blocks ADD COLUMN duration_days INTEGER');
    const daysOff = listDaysOff(db), workingSaturdays = listWorkingSaturdays(db);
    for (const block of db.prepare('SELECT id,forecast_start,coalesce(actual_end,forecast_end) forecast_end FROM test_plan_blocks').all()) {
      const duration = Math.max(1, Math.min(3650, workingDaysInclusive(block.forecast_start, block.forecast_end, daysOff, workingSaturdays)));
      db.prepare('UPDATE test_plan_blocks SET duration_days=? WHERE id=?').run(duration, block.id);
    }
  }
  if (!blockColumns.has('planned_duration_days')) {
    db.exec('ALTER TABLE test_plan_blocks ADD COLUMN planned_duration_days INTEGER');
    const daysOff = listDaysOff(db), workingSaturdays = listWorkingSaturdays(db);
    for (const block of db.prepare('SELECT id,planned_start,planned_end FROM test_plan_blocks').all()) {
      const duration = Math.max(1, Math.min(3650, workingDaysInclusive(block.planned_start, block.planned_end, daysOff, workingSaturdays)));
      db.prepare('UPDATE test_plan_blocks SET planned_duration_days=? WHERE id=?').run(duration, block.id);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS test_plan_queue_sort ON test_plan_queue(queue_type,archived_at,assigned_block_id,sort_order,id)');
  if (options.demo) {
    db.exec('BEGIN IMMEDIATE');
    try { seedDemo(db); db.exec('COMMIT'); }
    catch (error) { db.exec('ROLLBACK'); throw error; }
  }
}

function seedDemo(db) {
  if (db.prepare("SELECT 1 FROM test_plan_demo_state WHERE state_key='initial-scenario-v1'").get()) return;
  const admin = db.prepare("SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1").get();
  if (!admin) throw Object.assign(new Error('Pilotaż wymaga aktywnego konta administratora.'), { status: 503 });
  const timestamp = stamp();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const week = monday(today);
  const symbol = 'PILOT · SUROWCOWA PA44';
  const key = symbol.toLocaleUpperCase('pl-PL').replace(/\s/g, '');
  db.prepare('INSERT OR IGNORE INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by) VALUES(?,?,?,?,?,?,?)')
    .run(symbol, key, 'Dane demonstracyjne pilotażu Planu produkcji. Nie są zamówieniem klienta.', timestamp, timestamp, admin.id, admin.id);
  const article = db.prepare('SELECT id FROM articles WHERE symbol_key=? ORDER BY id LIMIT 1').get(key);
  const insertBale = db.prepare(`INSERT OR IGNORE INTO production_bales
    (local_id,article_id,article_symbol,machine,bale_number,production_date,weight_kg,meters,errors,stops,needs_check,lot,notes,trial_symbol,workers_json,local_created_at,uploaded_at)
    VALUES(?,?,?,?,?,?,26.5,215,0,0,0,'PILOT','Dane demonstracyjne pilotażu.','','[]',?,?)`);
  for (let piece = 1; piece <= 32; piece++) {
    const baleId = `test-plan-demo-${String(piece).padStart(3, '0')}`;
    insertBale.run(baleId, article.id, symbol, 'TEST · PILOTAŻ', `PILOT-${String(piece).padStart(3, '0')}`, plusDays(week, -21), timestamp, timestamp);
  }
  const insertOrder = db.prepare(`INSERT INTO test_plan_orders
    (article_id,symbol,quantity,unit,client,priority,requested_at,notes,created_by,updated_by,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`);
  insertOrder.run(article.id, symbol, 42, 'szt', 'Na półkę', 'Wysoki', today, 'Przykład niedoboru. 32 sztuki pilotażowe w magazynie, zapotrzebowanie 42 sztuki.', admin.id, admin.id, timestamp, timestamp);
  insertOrder.run(article.id, symbol, 12, 'szt', 'Klient · przykład', 'Średni', today, 'Przykład zamówienia, które może być w całości pokryte ze stanu pilotażowego.', admin.id, admin.id, timestamp, timestamp);
  const block = db.prepare(`INSERT INTO test_plan_blocks
    (machine,kind,article_id,title,quantity,unit,planned_start,planned_end,planned_duration_days,forecast_start,forecast_end,duration_days,notes,created_by,updated_by,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const start = week;
  block.run('M6', 'production', article.id, 'Przykład produkcji', 12, 'szt', start, addWorkingDays(start, 3), 3, start, addWorkingDays(start, 3), 3, 'Pierwotnie 3 dni robocze. Wydłuż prognozę do 8 dni roboczych i sam zdecyduj, jak przełożyć kolizję.', admin.id, admin.id, timestamp, timestamp);
  block.run('M6', 'production', article.id, 'Następne zlecenie · przykład', 10, 'szt', plusDays(start, 3), plusDays(start, 4), 2, plusDays(start, 3), plusDays(start, 4), 2, 'Celowo w sąsiednim terminie. Ta praca nie zmieni się automatycznie.', admin.id, admin.id, timestamp, timestamp);
  block.run('M7', 'trial', null, 'Próba technologiczna · przykład', null, null, start, plusDays(start, 1), 2, start, plusDays(start, 1), 2, 'Tylko dane demonstracyjne.', admin.id, admin.id, timestamp, timestamp);
  db.prepare("INSERT INTO test_plan_notes(content,machine,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?)")
    .run('Przykład: sprawdzić próbę i ustalić kolejne kroki z kierownikiem. Wpis można ręcznie zaplanować w harmonogramie.', 'M7', admin.id, admin.id, timestamp, timestamp);
  db.prepare("INSERT INTO test_plan_demo_state(state_key,applied_at) VALUES('initial-scenario-v1',?)").run(timestamp);
}

function adminOnly(ctx) {
  if (!require('./access-policy').permits(ctx.req.user, ['plan_production_test'])) ctx.fail(403, 'Brak dostępu do modułu Plan produkcji - beta. Poproś administratora o jego włączenie w Użytkownicy i dostęp.');
}
function pageUrl(tab, params = {}) {
  const query = new URLSearchParams({ widok: tab, ...params });
  return `${ROOT}?${query}`;
}
function tabNav(tab) {
  const tabs = [['harmonogram', 'Harmonogram'], ['zamowienia', 'Zamówienia do wysyłki'], ['notatki', 'Notatki']];
  return `<nav class="tp-tabs" aria-label="Plan produkcji">${tabs.map(([value, label]) => `<a href="${pageUrl(value)}"${tab === value ? ' class="selected" aria-current="page"' : ''}>${label}</a>`).join('')}</nav>`;
}
function shell(ctx, tab, title, body, extra = '') {
  const { req, res, send, getFlashes } = ctx;
  const content = `<a class="breadcrumb" href="/">Platforma MarandTech</a><div class="pagehead"><div><span class="eyebrow">PLAN PRODUKCJI - BETA</span><h1>Plan produkcji</h1><p class="muted">Dane modułu są odseparowane od danych produkcyjnych.</p></div></div>${tabNav(tab)}${extra}${body}`;
  send(req, res, 200, V.layout({ title: `${title} · Plan produkcji - beta · Marand`, user: req.user, csrf: req.session.csrf, flashes: getFlashes(req), body: content, styles: ['/static/test-production-plan.css'], scripts: ['/static/test-production-plan.js'] }));
}
function pickerResults(db, type, query) {
  const text = String(query || '').trim().slice(0, 100);
  if (type !== 'article' && type !== 'yarn') return [];
  const key = type === 'yarn' ? YarnOrders.norm(text) : normalizedSymbol(text);
  if (key.length < 2) {
    if (text) return [];
    if (type === 'article') return db.prepare(`SELECT a.symbol label FROM article_recent_open r JOIN articles a ON a.id=r.article_id
      WHERE a.archived_at IS NULL AND a.purged_at IS NULL ORDER BY r.opened_at DESC,a.id DESC LIMIT 8`).all();
    const recent = db.prepare(`SELECT title,max(last_used) last_used FROM (
      SELECT title,created_at last_used FROM test_plan_queue WHERE queue_type='snucie' AND archived_at IS NULL
      UNION ALL SELECT title,updated_at last_used FROM test_plan_blocks WHERE kind='production' AND machine IN ('S1','S2','S3') AND archived_at IS NULL
    ) GROUP BY title ORDER BY last_used DESC,title LIMIT 16`).all();
    const standards = new Map(YarnOrders.yarnCatalog(db).map(item => [YarnOrders.norm(item.label), item]));
    return recent.map(item => standards.get(YarnOrders.norm(item.title))).filter(Boolean).slice(0, 8).map(item => ({ label: item.label }));
  }
  const pattern = `%${key.replace(/[\\%_]/g, '\\$&')}%`;
  if (type === 'article') return db.prepare(`SELECT a.symbol label FROM articles a LEFT JOIN article_recent_open r ON r.article_id=a.id
    WHERE a.archived_at IS NULL AND a.purged_at IS NULL AND a.symbol_key LIKE ? ESCAPE '\\'
    ORDER BY CASE WHEN r.opened_at IS NULL THEN 1 ELSE 0 END,r.opened_at DESC,a.symbol_key,a.id LIMIT 30`).all(pattern);
  return db.prepare(`SELECT y.id,y.label FROM yw_yarns y WHERE y.is_standard=1 AND y.key LIKE ? ESCAPE '\\'
    ORDER BY y.label LIMIT 60`).all(pattern)
    .filter(item => YarnOrders.findYarn(db, item.label)?.id === item.id)
    .slice(0, 30).map(item => ({ label: item.label }));
}
function periodBlocks(db) {
  return db.prepare('SELECT * FROM test_plan_blocks WHERE archived_at IS NULL ORDER BY forecast_start,machine,id').all();
}
function activeEnd(block) {
  return block.actual_end || block.forecast_end;
}
function blockDuration(block, daysOff = [], workingSaturdays = []) {
  return Math.max(1, Number(block.duration_days) || workingDaysInclusive(block.forecast_start, block.forecast_end, daysOff, workingSaturdays));
}
function recalculateActiveForecasts(db, daysOff, workingSaturdays, actorId, timestamp, audit) {
  const changedBlocks = [];
  for (const before of db.prepare('SELECT * FROM test_plan_blocks WHERE archived_at IS NULL AND actual_end IS NULL ORDER BY machine,forecast_start,id').all()) {
    const duration = blockDuration(before, daysOff, workingSaturdays);
    const start = nextWorkingDay(before.forecast_start, daysOff, workingSaturdays);
    const end = addWorkingDays(start, duration, daysOff, workingSaturdays);
    if (start === before.forecast_start && end === before.forecast_end && duration === Number(before.duration_days)) continue;
    const after = { ...before, forecast_start: start, forecast_end: end, duration_days: duration };
    const result = db.prepare('UPDATE test_plan_blocks SET forecast_start=?,forecast_end=?,duration_days=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=? AND archived_at IS NULL AND actual_end IS NULL')
      .run(start, end, duration, actorId, timestamp, before.id, before.version);
    if (!result.changes) throw Object.assign(new Error(`Wpis „${before.title}” został zmieniony równolegle. Odśwież harmonogram.`), { status: 409 });
    appendHistory(db, before.id, 'Zmieniono zakres po aktualizacji dni roboczych', before, after, actorId, timestamp);
    const detail = { blockId: before.id, title: before.title, machine: before.machine, before: { start: before.forecast_start, end: before.forecast_end, durationDays: before.duration_days }, after: { start, end, durationDays: duration } };
    audit(detail);
    changedBlocks.push(detail);
  }
  return changedBlocks;
}
function collisionPairs(blocks) {
  const result = [];
  for (let left = 0; left < blocks.length; left++) for (let right = left + 1; right < blocks.length; right++) {
    const a = blocks[left], b = blocks[right];
    if (a.machine === b.machine && a.forecast_start <= activeEnd(b) && b.forecast_start <= activeEnd(a)) result.push([a, b]);
  }
  return result;
}
function overlappingBlock(db, machine, start, end, excludeId = 0) {
  return db.prepare(`SELECT id,title,forecast_start,coalesce(actual_end,forecast_end) end_date FROM test_plan_blocks
    WHERE machine=? AND archived_at IS NULL AND id<>? AND forecast_start<=? AND coalesce(actual_end,forecast_end)>=?
    ORDER BY forecast_start,id LIMIT 1`).get(machine, Number(excludeId) || 0, end, start);
}
function overlapMessage(block) {
  return `Nie można wstawić kafelka w ten termin. Na ${block.machine} jest już „${block.title}” od ${V.datepl(block.forecast_start)} do ${V.datepl(block.end_date)}. Wybierz wolny termin albo zmień kolejność istniejących kafelków.`;
}
function queueTypeForMachine(machine) {
  return /^S[1-3]$/.test(machine) ? 'snucie' : 'dziewiarska';
}
function articleColor(block) {
  const identity = block.article_id ? `article:${Number(block.article_id)}` : `title:${normalizedSymbol(block.title || '')}`;
  let hash = 2166136261;
  for (const character of identity) hash = Math.imul(hash ^ character.codePointAt(0), 16777619) >>> 0;
  return { hue: hash % 360, saturation: 62 + ((hash >>> 8) % 22), lightness: 87 + ((hash >>> 16) % 7) };
}
function queueMachines(queueType) {
  return MACHINES.filter(([machine]) => queueTypeForMachine(machine) === queueType);
}
function queuePanel(db, ctx, firstDay, group) {
  const pending = db.prepare(`SELECT q.*,u.name author_name FROM test_plan_queue q LEFT JOIN users u ON u.id=q.created_by
    WHERE q.archived_at IS NULL AND q.assigned_block_id IS NULL ORDER BY q.queue_type,q.sort_order,q.created_at,q.id`).all();
  const card = item => `<div class="tp-queue-item" data-queue-reorder-target data-queue-id="${item.id}" data-queue-type="${esc(item.queue_type)}"><a class="tp-queue-card" href="${pageUrl('harmonogram', { od: firstDay, maszyna: group, przypisz: item.id })}" draggable="true" data-plan-queue-card data-queue-id="${item.id}" data-queue-type="${esc(item.queue_type)}" aria-label="${esc(`${item.title}, ${item.duration_days} dni roboczych. Przeciągnij na maszynę, dzień albo zmień kolejność w kolejce.`)}"><strong>${esc(item.title)}</strong><small>${item.duration_days} dni rob.</small></a><button type="button" class="tp-queue-delete" data-plan-queue-delete data-queue-id="${item.id}" data-queue-title="${esc(item.title)}" aria-label="Usuń z kolejki: ${esc(item.title)}" title="Usuń z kolejki">×</button></div>`;
  const list = (type, title) => {
    const items = pending.filter(item => item.queue_type === type);
    const typeLabel = type === 'snucie' ? 'snucia' : 'dziewiarskiej';
    return `<section class="tp-queue-lane" data-queue-lane="${type}" data-queue-return-drop="${type}" title="Upuść tu kafelek z tabeli, aby cofnąć go do kolejki"><div class="tp-queue-lane-head"><h3>${title}<span>${items.length}</span></h3><button type="button" class="primary tp-queue-lane-add" data-plan-queue-add="${type}" aria-label="Dodaj pozycję do kolejki ${typeLabel}" title="Dodaj do kolejki ${typeLabel}">+</button></div><div class="tp-queue-items">${items.length ? items.map(card).join('') : '<p class="muted tp-queue-empty">Kolejka jest pusta.</p>'}</div><small class="tp-queue-return-hint">Upuść tu kafelek z tabeli, aby cofnąć go do kolejki.</small></section>`;
  };
  const trash = '<section class="panel padded tp-queue-trash-panel"><div class="tp-queue-trash-window" data-queue-trash role="button" tabindex="0" aria-label="Kosz. Upuść tu kafelek z kolejki Dziewiarska lub Snucie, aby go usunąć."><svg class="tp-queue-trash-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v6m4-6v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><div><strong>Kosz</strong><span>Przeciągnij tu kafelek z kolejki Dziewiarska lub Snucie, aby go usunąć.</span></div></div></section>';
  return `<div class="tp-queue-column"><aside class="panel padded tp-queue-panel" data-queue-return-week="${esc(firstDay)}"><div class="tp-section-head"><div><span class="eyebrow">PLANOWANIE</span><h2>Kolejka</h2></div></div><p class="tp-live-status" data-plan-drag-status aria-live="polite"></p><div class="tp-queue-board">${list('dziewiarska', 'Dziewiarska')}${list('snucie', 'Snucie')}</div><small class="muted">Przeciągnij kartę na maszynę albo zmień kolejność w kolejce.</small></aside>${trash}<dialog class="form-dialog tp-queue-dialog" id="tp-queue-dialog"><div class="dialog-head"><strong>Dodaj pozycję do kolejki</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="${ROOT}/kolejka" class="dialog-body tp-form" data-plan-queue-form>${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('return_week', firstDay)}<input type="hidden" name="queue_type" value="dziewiarska" data-plan-queue-type-value><label class="tp-picker-field"><span data-plan-queue-title-label>Artykuł</span><input name="title" required maxlength="160" placeholder="Wpisz co najmniej 2 znaki" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="tp-queue-picker-results" data-plan-picker-input data-plan-picker-source="article"><div class="tp-picker-results" id="tp-queue-picker-results" role="listbox" hidden></div></label><label>Czas produkcji [dni robocze]<input type="number" name="duration_days" min="1" max="3650" step="1" required value="1"></label><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="primary">Dodaj do kolejki</button></div><small class="muted" data-plan-queue-help>Wpisz co najmniej 2 znaki, aby wyszukać artykuł.</small></form></dialog><dialog class="form-dialog tp-delete-dialog" id="tp-queue-delete-dialog"><div class="dialog-head"><strong>Usuń kafelek z kolejki</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="${ROOT}/kolejka/0/usun" class="dialog-body tp-form" data-plan-queue-delete-form>${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('return_week', firstDay)}${V.hidden('confirm_delete', '1')}<p data-plan-queue-delete-summary></p><p class="muted">Wpis zostanie ukryty z kolejki pilotażowej.</p><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="danger">Usuń kafelek</button></div></form></dialog></div>`;
}
function queueAssignForm(item, ctx, firstDay, group) {
  if (!item) return '';
  const machines = queueMachines(item.queue_type);
  return `<section class="panel padded tp-editor tp-queue-assign"><div class="tp-section-head"><div><span class="eyebrow">PRZYPISZ DO MASZYNY</span><h2>${esc(item.title)} · ${item.duration_days} ${item.duration_days === 1 ? 'dzień roboczy' : 'dni robocze'}</h2></div><a class="button" href="${pageUrl('harmonogram', { od: firstDay, maszyna: group })}">Zamknij</a></div><form method="post" action="${ROOT}/kolejka/${item.id}/przypisz" class="tp-quick-entry">${V.hidden('csrf', ctx.req.session.csrf)}<label>Maszyna<select name="machine" required>${machines.map(([id, name]) => `<option value="${id}">${esc(machineLabel(id, name))}</option>`).join('')}</select></label><label>Początek<input type="date" name="forecast_start" required value="${esc(firstDay)}"></label><button class="primary">Zaplanuj na osi</button></form></section>`;
}
function daysOffPanel(ctx, firstDay, daysOff, workingSaturdays) {
  const rows = daysOff.slice(0, 40).map(item => `<li><div><strong>${esc(item.label)}</strong><small>${esc(DAY_OFF_TYPES.get(item.kind) || 'Inne')} · ${esc(V.datepl(item.start_date))}${item.end_date !== item.start_date ? ` – ${esc(V.datepl(item.end_date))}` : ''}</small></div><form method="post" action="${ROOT}/dni-wolne/${item.id}/usun" onsubmit="return confirm('Usunąć ten wpis z dni wolnych?')">${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('return_week', firstDay)}${V.hidden('confirm_delete', '1')}<button class="button danger">Usuń</button></form></li>`).join('');
  const saturdayRows = workingSaturdays.slice(0, 40).map(item => `<li><div><strong>${esc(item.label)}</strong><small>Sobota robocza · ${esc(V.datepl(item.day))}</small></div><form method="post" action="${ROOT}/sobota-robocza/${item.id}/usun" onsubmit="return confirm('Wyłączyć tę sobotę z dni roboczych?')">${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('return_week', firstDay)}${V.hidden('confirm_delete', '1')}<button class="button danger">Wyłącz</button></form></li>`).join('');
  const saturday = plusDays(monday(firstDay), 5);
  return `<details class="panel padded tp-days-off"><summary>Dni wolne i soboty robocze · dni wolne: ${daysOff.length} · soboty: ${workingSaturdays.length}</summary><p class="muted">Wpisy dotyczą całego planu. Dni wolne usuwa się z osi i czasu produkcji. Sobotę można włączyć dla pojedynczej daty. Istniejące terminy pozostają bez zmian, a harmonogram pokaże ostrzeżenie.</p><form method="post" action="${ROOT}/dni-wolne" class="tp-days-off-form">${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('return_week', firstDay)}<label>Rodzaj<select name="kind" required>${optionList([...DAY_OFF_TYPES].map(([value, label]) => ({ value, label })), 'holiday', item => item.label)}</select></label><label>Opis<input name="label" maxlength="160" required placeholder="np. Boże Narodzenie lub urlop zakładu"></label><label>Od<input type="date" name="start_date" required value="${esc(firstDay)}"></label><label>Do<input type="date" name="end_date" required value="${esc(firstDay)}"></label><button class="primary">Dodaj dni wolne</button></form><h3>Sobota robocza</h3><form method="post" action="${ROOT}/sobota-robocza" class="tp-days-off-form">${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('return_week', firstDay)}<label>Data soboty<input type="date" name="day" required value="${esc(saturday)}"></label><label>Opis, opcjonalnie<input name="label" maxlength="160" placeholder="np. odrabianie przestoju"></label><button class="primary">Włącz sobotę</button></form>${rows ? `<h3>Dni wyłączone</h3><ul class="tp-days-off-list">${rows}</ul>` : '<p class="muted">Nie dodano dni wolnych.</p>'}${saturdayRows ? `<h3>Włączone soboty</h3><ul class="tp-days-off-list">${saturdayRows}</ul>` : '<p class="muted">Nie włączono sobót.</p>'}${daysOff.length > 40 || workingSaturdays.length > 40 ? '<small class="muted">Pokazano do 40 wpisów w każdej liście.</small>' : ''}</details>`;
}
function calendarPage(ctx) {
  const { db, url } = ctx;
  const today = ctx.todayWarsaw();
  const currentWeek = monday(today);
  const blocks = periodBlocks(db);
  const daysOff = listDaysOff(db);
  const workingSaturdays = listWorkingSaturdays(db);
  const lastScheduledEnd = blocks.reduce((latest, block) => {
    const end = activeEnd(block);
    return end >= currentWeek && end > latest ? end : latest;
  }, currentWeek);
  const hasCurrentOrFutureProduction = blocks.some(block => activeEnd(block) >= currentWeek);
  const lastScheduledWeek = monday(lastScheduledEnd);
  const supplied = url.searchParams.get('od');
  const requestedWeek = monday(validDate(supplied) ? supplied : today);
  const firstDay = requestedWeek < currentWeek ? currentWeek : requestedWeek > lastScheduledWeek ? lastScheduledWeek : requestedWeek;
  const axisEnd = lastScheduledEnd > plusDays(currentWeek, 6) ? lastScheduledEnd : plusDays(currentWeek, 6);
  const weekEnd = axisEnd;
  const dates = Array.from({ length: dayIndex(axisEnd, currentWeek) + 1 }, (_, index) => plusDays(currentWeek, index)).filter(date => isWorkingDay(date, daysOff, workingSaturdays));
  const group = 'wszystkie';
  const activeMachines = MACHINES;
  const visible = blocks.filter(block => block.forecast_start <= axisEnd && activeEnd(block) >= currentWeek);
  const conflicts = collisionPairs(blocks).filter(([a, b]) => a.forecast_start <= axisEnd && activeEnd(a) >= currentWeek && b.forecast_start <= axisEnd && activeEnd(b) >= currentWeek);
  const startEdit = Number(url.searchParams.get('blok') || 0);
  const editing = startEdit ? db.prepare('SELECT * FROM test_plan_blocks WHERE id=? AND archived_at IS NULL').get(startEdit) : null;
  const requestedMachine = MACHINES.some(([key]) => key === url.searchParams.get('maszyna')) ? url.searchParams.get('maszyna') : 'M6';
  const queuePickId = integer(url.searchParams.get('przypisz'));
  const queuePick = queuePickId ? db.prepare('SELECT * FROM test_plan_queue WHERE id=? AND assigned_block_id IS NULL AND archived_at IS NULL').get(queuePickId) : null;
  const dropTarget = (machine, targetDates) => targetDates.length ? ` data-plan-drop data-drop-machine="${esc(machine)}" data-drop-type="${queueTypeForMachine(machine)}" data-drop-dates="${esc(JSON.stringify(targetDates))}"` : '';
  let grid = `<table class="listing tp-calendar" style="width:max-content;min-width:calc(132px + ${dates.length} * 112px)"><thead><tr><th scope="col">Maszyna</th>${dates.map(date => `<th scope="col" data-plan-date="${date}" data-plan-week="${monday(date)}"${date === today ? ' class="tp-today"' : ''}>${esc(new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`)))}</th>`).join('')}</tr></thead><tbody>`;
  for (const [machine, machineName] of activeMachines) {
    const machineBlocks = visible.filter(block => block.machine === machine).sort((a, b) => a.forecast_start.localeCompare(b.forecast_start) || a.id - b.id);
    const lanes = [];
    for (const block of machineBlocks) {
      let lane = lanes.find(items => items.every(other => block.forecast_start > activeEnd(other) || activeEnd(block) < other.forecast_start));
      if (!lane) { lane = []; lanes.push(lane); }
      lane.push(block);
    }
    if (!lanes.length) lanes.push([]);
    lanes.forEach((lane, index) => {
      const addMachineButton = index ? '' : `<button type="button" class="primary tp-machine-add" data-open-dialog="tp-plan-block-dialog" data-plan-add-machine="${esc(machine)}" data-plan-add-start="${esc(firstDay)}" aria-label="Dodaj artykuł na maszynę ${esc(machine)}" title="Dodaj artykuł na ${esc(machine)}">+</button>`;
      grid += `<tr><th scope="row"><div class="tp-machine-heading"><span>${esc(machineLabel(machine, machineName))}${index ? `<small>Linia ${index + 1}</small>` : ''}</span>${addMachineButton}</div></th>`;
      let column = 0;
      for (const block of lane) {
        const blockDates = dates.filter(date => block.forecast_start <= date && activeEnd(block) >= date);
        if (!blockDates.length) continue;
        const from = dates.indexOf(blockDates[0]);
        const to = dates.indexOf(blockDates[blockDates.length - 1]);
        if (from > column) grid += `<td colspan="${from - column}" class="tp-empty"${dropTarget(machine, dates.slice(column, from))}>${from - column > 1 ? '' : '<span aria-hidden="true">·</span>'}</td>`;
        const machineGroup = queueTypeForMachine(machine) === 'snucie' ? 'tp-snucie' : 'tp-dziewiarska';
        const category = block.kind === 'production' ? `tp-production ${machineGroup}${block.actual_end ? ' tp-complete' : ''}` : block.actual_end ? 'tp-complete' : `tp-${block.kind}`;
        const pastStart = block.forecast_start < currentWeek;
        const futureEnd = activeEnd(block) > axisEnd;
        const conflict = conflicts.some(([a, b]) => a.id === block.id || b.id === block.id);
        const label = `${block.title}${pastStart ? ' ←' : ''}${futureEnd ? ' →' : ''}`;
        const plan = dateSpan(block.planned_start, block.planned_end, daysOff, workingSaturdays, block.planned_duration_days);
        const forecast = dateSpan(block.forecast_start, activeEnd(block), daysOff, workingSaturdays, blockDuration(block, daysOff, workingSaturdays));
        const duration = blockDuration(block, daysOff, workingSaturdays);
        const quantityText = block.quantity != null && block.unit ? ` · ${quantity(block.quantity, block.unit)}` : '';
        const durationText = `${duration} ${duration === 1 ? 'dzień' : 'dni'} rob.`;
        const detailText = `${quantityText ? `${quantityText} · ` : ''}${durationText}`;
        const description = `${machine} · ${block.title} · plan ${plan} · prognoza ${forecast}`;
        const draggable = block.actual_end ? 'draggable="false"' : `draggable="true" data-plan-block-card data-block-id="${block.id}" data-block-version="${block.version}"`;
        const color = block.kind === 'production' ? articleColor(block) : null;
        const articleColorStyle = color ? ` style="--tp-article-hue:${color.hue};--tp-article-saturation:${color.saturation}%;--tp-article-lightness:${color.lightness}%"` : '';
        const blockWeek = monday(block.forecast_start < currentWeek ? currentWeek : block.forecast_start);
        grid += `<td colspan="${Math.max(1, to - from + 1)}"${dropTarget(machine, dates.slice(from, to + 1))}><a class="tp-block ${category}${conflict ? ' tp-conflict' : ''}"${articleColorStyle} ${draggable}${block.kind === 'production' ? ` data-block-machine="${esc(machine)}" data-block-kind="production"` : ''} href="${pageUrl('harmonogram', { od: blockWeek, maszyna: machine, blok: block.id })}" title="${esc(description)}" aria-label="${esc(description)}"><strong>${esc(label)}</strong><small>${detailText}</small></a></td>`;
        column = to + 1;
      }
      if (column < dates.length) grid += `<td colspan="${dates.length - column}" class="tp-empty"${dropTarget(machine, dates.slice(column))}>${dates.length - column > 1 ? '' : '<span aria-hidden="true">·</span>'}</td>`;
      grid += '</tr>';
    });
  }
  grid += '</tbody></table>';
  const conflictRows = conflicts.length ? `<section class="panel padded tp-conflict-panel"><h2>Terminy wymagają decyzji kierownika</h2><p class="muted">Zmiana prognozy nie przesuwa kolejnych prac.</p>${conflicts.map(([a, b]) => `<div class="tp-conflict-row"><span><strong>${esc(a.machine)} · ${esc(a.title)} / ${esc(b.title)}</strong><small class="muted">Nakładanie ${esc(V.datepl(a.forecast_start > b.forecast_start ? a.forecast_start : b.forecast_start))}–${esc(V.datepl(activeEnd(a) < activeEnd(b) ? activeEnd(a) : activeEnd(b)))}</small></span><a class="button" href="${pageUrl('harmonogram', { od: firstDay, maszyna: b.machine, blok: b.id })}">Otwórz drugi termin</a></div>`).join('')}</section>` : '';
  const editor = blockEditor(editing, ctx, firstDay, requestedMachine);
  const queues = queuePanel(db, ctx, firstDay, group);
  const queueAssignment = queueAssignForm(queuePick, ctx, firstDay, group);
  const dayOffForm = daysOffPanel(ctx, firstDay, daysOff, workingSaturdays);
  const historyId = editing?.id || 0;
  const history = historyId ? db.prepare('SELECT h.*,u.name actor_name FROM test_plan_block_history h LEFT JOIN users u ON u.id=h.actor_id WHERE h.block_id=? ORDER BY h.id DESC LIMIT 8').all(historyId) : [];
  const historyHtml = history.length ? `<details class="tp-history"><summary>Historia zmian · ${history.length}</summary>${history.map(item => `<p><strong>${esc(item.event_kind)}</strong> · ${esc(dateTime(item.created_at))} · ${esc(item.actor_name || 'Administrator')}</p>${item.before_json !== '{}' ? `<small class="muted">${esc(item.before_json)} → ${esc(item.after_json)}</small>` : ''}`).join('')}</details>` : '';
  const noteSummary = db.prepare('SELECT id,content,machine,updated_at FROM test_plan_notes WHERE archived_at IS NULL ORDER BY updated_at DESC,id DESC LIMIT 3').all();
  const notesTeaser = `<section class="panel padded"><div class="tp-section-head"><h2>Do omówienia</h2><a href="${pageUrl('notatki')}">Wszystkie notatki</a></div>${noteSummary.length ? noteSummary.map(note => `<p class="tp-note-preview"><strong>${esc(note.machine ? `${note.machine} · ` : '')}${esc(note.content)}</strong><small class="muted">${esc(dateTime(note.updated_at))}</small></p>`).join('') : '<p class="muted">Brak notatek.</p>'}</section>`;
  const affected = visible.filter(block => daysOff.some(item => item.start_date <= activeEnd(block) && item.end_date >= block.forecast_start && item.start_date <= weekEnd && item.end_date >= firstDay));
  const dayOffWarning = affected.length ? `<section class="panel padded tp-days-off-warning"><strong>Plan obejmuje wyłączone dni.</strong><p>Istniejące wpisy nie zostały automatycznie przesunięte. Kierownik może poprawić ich terminy.</p>${affected.map(block => `<a href="${pageUrl('harmonogram', { od: firstDay, maszyna: block.machine, blok: block.id })}">${esc(block.machine)} · ${esc(block.title)}</a>`).join('')}</section>` : '';
  const noWorkingDays = !dates.length ? '<p class="panel padded muted">W tym tygodniu wszystkie dni robocze są wyłączone. Dodaj kolejny dzień roboczy albo wybierz przyszły termin z kafelka kolejki.</p>' : '';
  const body = `<div data-plan-live-region>${dayOffForm}${queueAssignment}${editor}${historyHtml}${dayOffWarning}${noWorkingDays}<div class="tp-schedule-layout"><div class="panel tp-grid-scroll"><div class="tp-drop-date-preview" data-plan-drop-preview role="status" aria-live="polite" hidden></div><div data-plan-grid data-plan-scroll-to-week="${esc(firstDay)}">${grid}</div></div>${queues}</div>${conflictRows}${notesTeaser}</div>`;
  shell(ctx, 'harmonogram', 'Harmonogram', body);
}

function blockEditor(block, ctx, weekStart, initialMachine = 'M6') {
  const isNew = !block;
  const daysOff = listDaysOff(ctx.db);
  const workingSaturdays = listWorkingSaturdays(ctx.db);
  const defaults = block || { machine: initialMachine, kind: 'production', title: '', planned_start: weekStart, planned_end: weekStart, forecast_start: weekStart, forecast_end: weekStart, quantity: null, unit: '', notes: '', change_reason: '', version: 1 };
  const version = Number(defaults.version || 1);
  const action = isNew ? `${ROOT}/bloki` : `${ROOT}/bloki/${block.id}`;
  const units = optionList([...UNITS].map(([value, label]) => ({ value, label })), defaults.unit, item => item.label);
  const duration = blockDuration(defaults, daysOff, workingSaturdays);
  const yarnPicker = defaults.kind === 'production' && /^S[1-3]$/.test(defaults.machine);
  const pickerLabel = yarnPicker ? 'Przędza' : 'Artykuł';
  const typeField = defaults.kind === 'production' ? V.hidden('kind', 'production') : `<label>Rodzaj wpisu<select name="kind" required>${optionList([...BLOCK_TYPES].map(([value, label]) => ({ value, label })), defaults.kind, item => item.label)}</select></label>`;
  const assignment = isNew ? '<input type="hidden" name="order_id" value="">' : '';
  const actual = block?.actual_end ? `<p class="tp-success">Faktycznie zakończono ${esc(V.datepl(block.actual_end))}.</p><input type="hidden" name="actual_end" value="${esc(block.actual_end)}">` : !isNew ? `<div class="tp-actual"><label>Faktyczny koniec, jeśli już znany<input type="date" name="actual_end" value="" min="${esc(block.forecast_start)}"></label><small>Wpisz datę po zakończeniu produkcji. Wtedy kolizje po faktycznym końcu znikną z planu.</small></div>` : '';
  const original = isNew ? '' : `<div class="tp-original"><strong>Pierwotny plan</strong><span>${esc(dateSpan(block.planned_start, block.planned_end, daysOff, workingSaturdays, block.planned_duration_days))}</span><strong>Aktualna prognoza</strong><span>${esc(dateSpan(block.forecast_start, activeEnd(block), daysOff, workingSaturdays, blockDuration(block, daysOff, workingSaturdays)))}</span></div>`;
  const returnType = queueTypeForMachine(defaults.machine);
  const returnTitle = returnType === 'snucie' ? 'snucia' : 'dziewiarskiej';
  const returnDialog = !isNew && defaults.kind === 'production' && !block.actual_end
    ? `<dialog class="form-dialog tp-delete-dialog" id="tp-return-block-dialog"><div class="dialog-head"><div><span class="eyebrow">ZMIANA KOLEJNOŚCI</span><strong>Cofnij kafelek do kolejki</strong></div><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="${ROOT}/bloki/${block.id}/do-kolejki" class="dialog-body tp-form" data-plan-return-form>${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('version', version)}${V.hidden('return_week', weekStart)}<p>„${esc(block.title)}” wróci do kolejki ${returnTitle}. Nazwa i czas produkcji zostaną zachowane, a kafelek zniknie z tabeli.</p><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="primary">Cofnij do kolejki</button></div></form></dialog>`
    : '';
  const deleteDialog = !isNew ? `<dialog class="form-dialog tp-delete-dialog" id="tp-delete-block-dialog"><div class="dialog-head"><div><span class="eyebrow">POTWIERDZENIE</span><strong>Usuń kafelek z harmonogramu</strong></div><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="${ROOT}/bloki/${block.id}/archiwizuj" class="dialog-body tp-form" data-plan-delete-form>${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('version', version)}${V.hidden('confirm_archive', '1')}<p>Usunąć „${esc(block.title)}” z widoku planu? Wpis i historia zmian pozostaną w archiwum.</p><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="danger">Usuń kafelek</button></div></form></dialog>` : '';
  const picker = `<label class="tp-picker-field"><span data-plan-article-label>${pickerLabel}</span><input type="text" name="title" required maxlength="160" value="${esc(defaults.title)}" placeholder="Wpisz co najmniej 2 znaki" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="tp-plan-picker-results" data-plan-picker-input data-plan-picker-source="${yarnPicker ? 'yarn' : 'article'}"><div class="tp-picker-results" id="tp-plan-picker-results" role="listbox" hidden></div></label>`;
  const notesField = `<label class="tp-block-notes">Uwagi<textarea name="notes" rows="3" maxlength="3000">${esc(defaults.notes)}</textarea></label>`;
  const additionalFields = isNew ? notesField : `<details class="tp-block-more"><summary>Dodatkowe szczegóły</summary><div class="tp-form-grid"><label>Wielkość, jeśli znana<input type="number" min="0.1" step="0.1" name="quantity" value="${esc(defaults.quantity ?? '')}"></label><label>Jednostka<select name="unit"><option value="">Brak</option>${units}</select></label><label>Przyczyna zmiany<input type="text" name="change_reason" maxlength="500" value=""></label></div>${notesField}${actual}</details>`;
  return `<dialog class="form-dialog tp-block-dialog" id="tp-plan-block-dialog" data-plan-block-dialog${block ? ' data-show-modal' : ''}><div class="dialog-head"><div><span class="eyebrow">PLAN PRODUKCJI</span><strong>${isNew ? 'Dodaj artykuł na maszynę' : 'Edytuj zaplanowany artykuł'}</strong></div><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><form method="post" action="${action}" class="dialog-body tp-form" data-plan-block-form>${V.hidden('csrf', ctx.req.session.csrf)}${V.hidden('version', version)}${assignment}${picker}${original}<div class="tp-form-grid tp-block-fields"><label>Maszyna<select name="machine" required>${machineOptions(defaults.machine)}</select></label><label>Początek pracy<input type="date" name="forecast_start" required value="${esc(defaults.forecast_start)}"></label><label>Czas produkcji [dni robocze]<input type="number" name="duration_days" min="1" max="3650" step="1" required value="${duration}"></label>${typeField}</div>${additionalFields}<p class="muted small">Koniec terminu zostanie wyliczony z liczby dni roboczych. Niedziele, wyłączone dni i niewłączone soboty są pomijane.</p><div class="actions"><button type="button" data-close-dialog>Anuluj</button><button class="primary">${isNew ? 'Dodaj do planu' : 'Zapisz zmiany'}</button>${!isNew && defaults.kind === 'production' && !block.actual_end ? '<button type="button" class="button" data-open-dialog="tp-return-block-dialog">Cofnij do kolejki</button>' : ''}${!isNew ? '<button type="button" class="danger" data-open-dialog="tp-delete-block-dialog">Usuń kafelek</button>' : ''}</div></form></dialog>${returnDialog}${deleteDialog}`;
}

function normalizedSymbol(value) { return String(value || '').toLocaleUpperCase('pl-PL').replace(/\s+/g, '').trim(); }
function measureForBales(bales, unit) {
  if (unit === 'szt') return bales.length;
  const key = unit === 'kg' ? 'weight_kg' : 'meters';
  if (!bales.length || bales.some(bale => bale[key] == null || !Number.isFinite(Number(bale[key])))) return null;
  return bales.reduce((sum, bale) => sum + Number(bale[key]), 0);
}
function freeBales(db, articleId) {
  return db.prepare(`SELECT b.local_id,b.weight_kg,b.meters FROM production_bales b
    LEFT JOIN warehouse_bale_flags f ON f.bale_local_id=b.local_id
    JOIN articles a ON a.id=b.article_id
    WHERE b.article_id=? AND a.archived_at IS NULL AND a.purged_at IS NULL
      AND trim(coalesce(b.trial_symbol,''))=''
      AND coalesce(f.status,'available')='available'
      AND NOT EXISTS (SELECT 1 FROM shipment_bales sb
        WHERE sb.bale_local_id=b.local_id AND sb.removed_at IS NULL)
    ORDER BY b.production_date,b.local_created_at,b.bale_number COLLATE NOCASE`).all(articleId);
}
function orderWzRows(db, orderId) {
  return db.prepare(`SELECT m.id mapping_id,m.shipment_article_id,sh.id shipment_id,sh.shipment_year,sh.sequence,
      sh.status shipment_status,sh.shipment_date,sa.sequence item_sequence,
      count(sb.id) pieces,round(sum(b.weight_kg),1) weight_kg,round(sum(b.meters),1) meters
    FROM test_plan_order_wz m JOIN shipment_articles sa ON sa.id=m.shipment_article_id
    JOIN shipments sh ON sh.id=sa.shipment_id
    LEFT JOIN shipment_bales sb ON sb.shipment_article_id=sa.id AND sb.removed_at IS NULL
    LEFT JOIN production_bales b ON b.local_id=sb.bale_local_id
    WHERE m.order_id=? AND sh.status IN ('draft','closed')
    GROUP BY m.id,sa.id,sh.id ORDER BY sh.shipment_date DESC,sh.id DESC,sa.sequence DESC`).all(orderId);
}
function orderCoverage(db, order) {
  const linked = orderWzRows(db, order.id);
  const closed = linked.filter(row => row.shipment_status === 'closed');
  const draft = linked.filter(row => row.shipment_status === 'draft');
  const sumLinked = rows => {
    if (order.unit === 'szt') return rows.reduce((sum, row) => sum + Number(row.pieces || 0), 0);
    const field = order.unit === 'kg' ? 'weight_kg' : 'meters';
    if (rows.some(row => row[field] == null)) return null;
    return rows.reduce((sum, row) => sum + Number(row[field] || 0), 0);
  };
  const fulfilled = sumLinked(closed);
  const inPreparation = sumLinked(draft);
  const stock = order.article_id ? freeBales(db, order.article_id) : [];
  const available = order.article_id ? measureForBales(stock, order.unit) : null;
  const remaining = fulfilled == null ? null : Math.max(0, Number(order.quantity) - fulfilled);
  const notYetPrepared = remaining == null || inPreparation == null ? null : Math.max(0, remaining - inPreparation);
  const shortfall = notYetPrepared == null || available == null ? null : Math.max(0, notYetPrepared - available);
  const competing = order.article_id ? Number(db.prepare('SELECT count(*) n FROM test_plan_orders WHERE article_id=? AND archived_at IS NULL').get(order.article_id)?.n || 0) : 0;
  const completed = fulfilled != null && fulfilled >= Number(order.quantity);
  const status = completed ? 'closed' : shortfall == null ? 'unknown' : shortfall > 0 ? 'short' : draft.some(row => row.shipment_status === 'draft') ? 'draft' : 'ready';
  return { linked, fulfilled, inPreparation, available, remaining, shortfall, competing, completed, status };
}
function inventoryForOrder(db, order) {
  const rows = freeBales(db, order.article_id);
  const unknown = order.unit === 'szt' ? false : rows.some(row => row[order.unit === 'kg' ? 'weight_kg' : 'meters'] == null);
  return { rows, available: unknown ? null : measureForBales(rows, order.unit), unknown };
}
function orderList(db, ctx) {
  const rows = db.prepare(`SELECT o.*,a.symbol catalogue_symbol,u.name author_name
    FROM test_plan_orders o LEFT JOIN articles a ON a.id=o.article_id
    LEFT JOIN users u ON u.id=o.created_by WHERE o.archived_at IS NULL
    ORDER BY o.requested_at DESC,o.id DESC`).all();
  const activeArticles = db.prepare(`SELECT a.id,a.symbol FROM articles a WHERE a.archived_at IS NULL AND a.purged_at IS NULL
    ORDER BY a.symbol_key,a.id`).all();
  const selectArticles = `<option value="">Wpisz symbol ręcznie</option>${activeArticles.map(article => `<option value="${article.id}">${esc(article.symbol)}</option>`).join('')}`;
  const create = ctx.url.searchParams.get('nowe') === 'zamowienie';
  const editingId = Number(ctx.url.searchParams.get('edytuj') || 0);
  const editing = editingId ? rows.find(row => Number(row.id) === editingId) : null;
  const editingForm = editing ? `<section class="panel padded tp-editor"><div class="tp-section-head"><h2>Edytuj zamówienie do wysyłki</h2><a class="button" href="${pageUrl('zamowienia')}">Zamknij</a></div>${orderForm(editing, ctx)}</section>` : '';
  const newForm = create ? `<section class="panel padded tp-editor"><div class="tp-section-head"><h2>Dodaj pozycję z Łodzi</h2><a class="button" href="${pageUrl('zamowienia')}">Zamknij</a></div><p class="muted">W pilotażu administrator wprowadza przykładową potrzebę. Wpis nie zmienia fizycznego stanu.</p>${orderForm(null, ctx)}</section>` : '';
  const search = `<label class="tp-search">Szukaj zamówienia<input type="search" data-plan-live-search minlength="2" placeholder="Artykuł, klient, numer, uwagi"></label>`;
  const bodyRows = rows.map(order => {
    const coverage = orderCoverage(db, order);
    const statusName = coverage.status === 'ready' ? 'Stan może pokryć potrzebę' : coverage.status === 'short' ? `Do produkcji ${quantity(coverage.shortfall, order.unit)}` : coverage.status === 'draft' ? 'W przygotowaniu' : coverage.status === 'closed' ? 'Rozliczone · WZ zamknięta' : 'Do sprawdzenia';
    const statusClass = coverage.status === 'ready' || coverage.status === 'closed' ? 'approved' : coverage.status === 'short' ? 'warning' : 'submitted';
    const source = [order.symbol, order.client, order.notes, order.requested_at, order.priority, order.author_name].join(' ').toLocaleLowerCase('pl-PL');
    const availableText = coverage.available == null ? 'Do sprawdzenia' : quantity(coverage.available, order.unit);
    const fulfillText = coverage.fulfilled == null ? 'Do sprawdzenia' : quantity(coverage.fulfilled, order.unit);
    const prepText = coverage.inPreparation == null ? 'Do sprawdzenia' : quantity(coverage.inPreparation, order.unit);
    const canLink = order.article_id && !coverage.completed;
    const matchingWz = canLink ? db.prepare(`SELECT sa.id,sa.sequence,sh.id shipment_id,sh.shipment_year,sh.sequence shipment_sequence,sh.status,
        count(sb.id) pieces,a.symbol
      FROM shipment_articles sa JOIN shipments sh ON sh.id=sa.shipment_id JOIN articles a ON a.id=sa.article_id
      LEFT JOIN shipment_bales sb ON sb.shipment_article_id=sa.id AND sb.removed_at IS NULL
      WHERE sa.article_id=? AND sh.status IN ('draft','closed')
        AND NOT EXISTS(SELECT 1 FROM test_plan_order_wz x WHERE x.shipment_article_id=sa.id)
      GROUP BY sa.id,sh.id ORDER BY sh.shipment_date DESC,sh.id DESC,sa.sequence`).all(order.article_id) : [];
    const wzLinks = orderWzRows(db, order.id).map(wz => `<div class="tp-wz-item"><span><strong>${esc(wz.shipment_year ? `${String(wz.sequence).padStart(2, '0')}/${wz.shipment_year}` : `WZ #${wz.shipment_id}`)} · PM ${String(wz.item_sequence).padStart(2, '0')}</strong><small>${esc(STATUS.get(wz.shipment_status))} · ${wz.shipment_status === 'closed' ? quantity(wz.pieces, 'szt') : 'Robocza WZ'} · ${esc(V.datepl(wz.shipment_date))}</small></span>${wz.shipment_status === 'draft' ? `<form method="post" action="${ROOT}/zamowienia/${order.id}/wz/${wz.shipment_article_id}/odlacz">${V.hidden('csrf', ctx.req.session.csrf)}<button class="button" aria-label="Odłącz roboczą pozycję WZ">Odłącz</button></form>` : ''}</div>`).join('');
    const addWz = matchingWz.length ? `<form method="post" class="tp-link-wz" action="${ROOT}/zamowienia/${order.id}/wz">${V.hidden('csrf', ctx.req.session.csrf)}<label>Przypisz konkretną pozycję z WZ<select name="shipment_article_id" required>${optionList(matchingWz.map(wz => ({ value: wz.id, label: `${String(wz.shipment_sequence).padStart(2, '0')}/${wz.shipment_year} · PM ${String(wz.sequence).padStart(2, '0')} · ${wz.pieces} szt.` })), '', item => item.label)}</select></label><button class="button">Powiąż WZ</button></form>` : `<p class="muted small">${canLink ? 'Pozycję WZ wybierzesz tu po przygotowaniu jej w module Wysyłka.' : 'Pozycje WZ przypisz do istniejącego artykułu.'}</p>`;
    const articleHref = order.article_id ? `<a href="/articles/${order.article_id}">Kartoteka artykułu</a>` : '';
    return `<article class="tp-order panel padded" data-plan-searchable data-search="${esc(source)}"><div class="tp-order-head"><div><span class="eyebrow">WPIS ŁODZI · ${esc(V.datepl(order.requested_at))}</span><h2>${esc(order.symbol)}</h2><p class="muted">${esc(order.client || 'Bez wskazanego klienta')} · Priorytet ${esc(order.priority)} · Wpisał(a) ${esc(order.author_name || 'Administrator')}</p></div><span class="badge ${statusClass}">${esc(statusName)}</span></div><div class="tp-order-metrics"><div><small>Zamówiono</small><strong>${esc(quantity(order.quantity, order.unit))}</strong></div><div><small>WZ zamknięte</small><strong>${esc(fulfillText)}</strong></div><div><small>Przypisane do roboczej WZ</small><strong>${esc(prepText)}</strong></div><div><small>Wolna pula artykułu</small><strong>${esc(availableText)}</strong></div></div>${coverage.competing > 1 ? `<p class="tp-shared-warning"><strong>Wspólna pula.</strong> Ten artykuł ma ${coverage.competing} aktywne zamówienia. Wolne sztuki mogą pokryć więcej niż jedno. Zostaną wyłączone po przypisaniu ich do konkretnej pozycji WZ.</p>` : ''}${coverage.status === 'unknown' ? '<p class="notice warning">Danych o sztukach, kg lub metrach jest za mało, by bezpiecznie wyliczyć dostępność.</p>' : ''}<details class="tp-order-wz"><summary>Decyzja o wysyłce i pozycje WZ (${coverage.linked.length})</summary><p class="muted small">Łódź wpisuje potrzebę. Magazyn i logistyka decydują o wywozie. Potwierdzeniem realizacji w tej wersji jest zamknięcie WZ.</p>${wzLinks}${addWz}<div class="tp-actions"><a class="button" href="/shipments">Otwórz moduł wysyłek</a>${articleHref ? `<span class="muted"> · ${articleHref}</span>` : ''}</div></details><div class="tp-actions"><a class="button" href="${pageUrl('zamowienia', { edytuj: order.id })}">Edytuj potrzebę</a><form method="post" action="${ROOT}/zamowienia/${order.id}/archiwizuj" onsubmit="return confirm('Przenieść pozycję do archiwum pilotażu?')">${V.hidden('csrf', ctx.req.session.csrf)}<button class="button danger">Archiwizuj</button></form></div>${order.notes ? `<p class="tp-order-note">${esc(order.notes)}</p>` : ''}</article>`;
  }).join('');
  const body = `<section class="panel padded tp-guide"><strong>Wysyłka jest decyzją magazynu i logistyki.</strong> Stan i braki pomagają kierownikowi produkcji zdecydować, co ręcznie zaplanować. Zamówienie nie rezerwuje samo sztuk. Rezerwację pokazujemy po przypisaniu konkretnej pozycji istniejącej WZ.</section><div class="tp-toolbar"><a class="button primary" href="${pageUrl('zamowienia', { nowe: 'zamowienie' })}">+ Dodaj pozycję</a>${search}</div>${newForm}${editingForm}<div data-plan-search-results>${bodyRows || '<div class="panel padded"><p>Brak aktywnych pozycji.</p></div>'}</div><p class="tp-live-status" aria-live="polite"></p>`;
  shell(ctx, 'zamowienia', 'Zamówienia do wysyłki', body);
}

function orderForm(order, ctx) {
  const articles = ctx.db.prepare(`SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL ORDER BY symbol_key,id`).all();
  const chosenArticle = order?.article_id || '';
  const date = order?.requested_at || ctx.todayWarsaw();
  const action = order ? `${ROOT}/zamowienia/${order.id}` : `${ROOT}/zamowienia`;
  const articlePicker = `<label>Artykuł z kartoteki<select name="article_id"><option value="">Wpiszę symbol</option>${articles.map(item => `<option value="${item.id}"${Number(item.id) === Number(chosenArticle) ? ' selected' : ''}>${esc(item.symbol)}</option>`).join('')}</select><small class="muted">Wybrany artykuł pozwala porównać wolne sztuki i dane z wysyłek.</small></label>`;
  return `<form method="post" action="${action}" class="tp-form">${V.hidden('csrf', ctx.req.session.csrf)}${order ? V.hidden('version', order.version) : ''}<div class="tp-form-grid"><label>Symbol zamówionej surówki<input name="symbol" required maxlength="160" value="${esc(order?.symbol || '')}"></label>${articlePicker}<label>Ilość<input type="number" min="0.1" step="0.1" name="quantity" required value="${esc(order?.quantity ?? '')}"></label><label>Jednostka<select name="unit" required>${optionList([...UNITS].map(([value, label]) => ({ value, label: `${value} · ${label}` })), order?.unit || 'szt', item => item.label)}</select></label><label>Klient albo cel<input name="client" maxlength="200" value="${esc(order?.client || '')}" placeholder="np. klient lub na półkę"></label><label>Priorytet<select name="priority">${optionList(['Niski', 'Średni', 'Wysoki', 'Pilne'], order?.priority || 'Średni')}</select></label><label>Data potrzeby<input type="date" name="requested_at" required value="${esc(date)}"></label></div><label>Uwagi<textarea name="notes" maxlength="3000" rows="3">${esc(order?.notes || '')}</textarea></label><div class="tp-actions"><button class="primary">${order ? 'Zapisz pozycję' : 'Dodaj do kolejki'}</button><span class="muted">Zapis testowy. Zamówienie nie zmienia stanu magazynowego.</span></div></form>`;
}

function notesPage(ctx) {
  const { db, req, url } = ctx;
  const entries = db.prepare(`SELECT n.*,a.symbol article_symbol,u.name author_name FROM test_plan_notes n
    LEFT JOIN articles a ON a.id=n.article_id LEFT JOIN users u ON u.id=n.updated_by
    WHERE n.archived_at IS NULL ORDER BY n.updated_at DESC,n.id DESC`).all();
  const editingId = Number(url.searchParams.get('edytuj') || 0);
  const editing = entries.find(note => Number(note.id) === editingId);
  const form = editing ? `<section class="panel padded tp-editor"><h2>Edytuj notatkę</h2><form method="post" action="${ROOT}/notatki/${editing.id}" class="tp-form">${V.hidden('csrf', req.session.csrf)}${V.hidden('version', editing.version)}<label>Notatka<textarea name="content" rows="4" maxlength="5000" required>${esc(editing.content)}</textarea></label><label>Maszyna, opcjonalnie<select name="machine"><option value="">Nie przypisano</option>${machineOptions(editing.machine || '')}</select></label><div class="tp-actions"><button class="primary">Zapisz</button><a class="button" href="${pageUrl('notatki')}">Anuluj</a></div></form></section>` : '';
  const rows = entries.map(note => `<article class="panel padded tp-note-card"><div><span class="eyebrow">${esc(dateTime(note.updated_at))} · ${esc(note.author_name || 'Administrator')}${note.machine ? ` · ${esc(note.machine)}` : ''}</span><p>${esc(note.content).replace(/\n/g, '<br>')}</p>${note.article_symbol ? `<a href="/articles/${note.article_id}">${esc(note.article_symbol)}</a>` : ''}</div><div class="tp-actions"><a class="button" href="${pageUrl('notatki', { edytuj: note.id })}">Edytuj</a><form method="post" action="${ROOT}/notatki/${note.id}/archiwizuj" onsubmit="return confirm('Przenieść notatkę do archiwum pilotażu?')">${V.hidden('csrf', req.session.csrf)}<button class="button danger">Archiwizuj</button></form></div></article>`).join('');
  const add = `<section class="panel padded tp-editor"><h2>Nowa notatka</h2><form method="post" action="${ROOT}/notatki" class="tp-form">${V.hidden('csrf', req.session.csrf)}<label>Luźny temat albo ustalenie<textarea name="content" rows="3" maxlength="5000" required placeholder="np. co planujemy dalej, uwagi z hali, kolejna próba"></textarea></label><label>Maszyna, opcjonalnie<select name="machine"><option value="">Nie przypisano</option>${machineOptions('')}</select></label><div class="tp-actions"><button class="primary">Zapisz notatkę</button><span class="muted">Bez terminu i wymaganego statusu.</span></div></form></section>`;
  shell(ctx, 'notatki', 'Notatki', `${add}${form}${rows || '<div class="panel padded"><p>Brak notatek pilotażowych.</p></div>'}`);
}

function blockFromForm(form, block = null, daysOff = [], workingSaturdays = [], db = null) {
  const machine = String(form.machine || '');
  const kind = String(form.kind || '');
  const title = String(form.title || '').trim();
  const forecastStart = String(form.forecast_start || '');
  const durationDaysText = String(form.duration_days ?? '').trim();
  const durationDays = durationDaysText ? integer(durationDaysText, 3650) : null;
  const forecastEnd = durationDays && validDate(forecastStart) ? addWorkingDays(forecastStart, durationDays, daysOff, workingSaturdays) : String(form.forecast_end || '');
  const quantityValue = form.quantity == null || String(form.quantity).trim() === '' ? null : number(form.quantity);
  const unit = String(form.unit || '');
  if (!MACHINE_NAMES.has(machine) || !BLOCK_TYPES.has(kind)) throw Object.assign(new Error('Wybierz prawidłowe stanowisko i rodzaj bloku.'), { status: 400 });
  if (!title || title.length > 160 || durationDaysText && !durationDays || !validDate(forecastStart) || !validDate(forecastEnd) || forecastStart > forecastEnd) throw Object.assign(new Error('Wpisz artykuł, początek oraz dodatni czas produkcji w dniach roboczych.'), { status: 400 });
  if (!isWorkingDay(forecastStart, daysOff, workingSaturdays) || !isWorkingDay(forecastEnd, daysOff, workingSaturdays)) throw Object.assign(new Error('Początek i koniec prognozy muszą przypadać w aktywny dzień roboczy. Sprawdź weekendy i ustawione dni wolne.'), { status: 400 });
  if (forecastStart < '2000-01-01' || dayIndex(forecastEnd, forecastStart) > 3660) throw Object.assign(new Error('Zakres prognozy musi być krótszy niż 10 lat.'), { status: 400 });
  if (form.quantity != null && String(form.quantity).trim() !== '' && quantityValue == null) throw Object.assign(new Error('Podaj dodatnią ilość albo zostaw pole puste.'), { status: 400 });
  if (unit && !UNITS.has(unit)) throw Object.assign(new Error('Wybierz prawidłową jednostkę.'), { status: 400 });
  if (Boolean(quantityValue) !== Boolean(unit)) throw Object.assign(new Error('Przy ilości wybierz jednostkę.'), { status: 400 });
  const matchingYarn = db && kind === 'production' && /^S[1-3]$/.test(machine)
    ? YarnOrders.yarnCatalog(db).find(yarn => normalizedSymbol(yarn.label) === normalizedSymbol(title)) : null;
  if (db && kind === 'production' && /^S[1-3]$/.test(machine) && !matchingYarn) throw Object.assign(new Error('Na snucie można zaplanować wyłącznie przędzę z katalogu zamówień przędzy. Wybierz pozycję z listy.'), { status: 400 });
  const matchingArticle = db ? db.prepare('SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL').all()
    .find(article => normalizedSymbol(article.symbol) === normalizedSymbol(title)) : null;
  const articleId = matchingArticle?.id || (block && normalizedSymbol(block.title) === normalizedSymbol(title) ? block.article_id : null);
  return { machine, kind, title: matchingYarn?.label || title, forecast_start: forecastStart, forecast_end: forecastEnd, duration_days: durationDays || workingDaysInclusive(forecastStart, forecastEnd, daysOff, workingSaturdays), quantity: quantityValue, unit: unit || null, article_id: matchingYarn ? null : articleId, notes: String(form.notes || '').trim().slice(0, 3000), change_reason: String(form.change_reason || '').trim().slice(0, 500) };
}

function validateOrder(ctx, form) {
  const symbol = String(form.symbol || '').trim();
  const amount = number(form.quantity);
  const unit = String(form.unit || '');
  const requested = String(form.requested_at || '');
  const articleId = form.article_id ? Number(form.article_id) : null;
  const priority = String(form.priority || 'Średni');
  if (!symbol || symbol.length > 160 || amount == null || !UNITS.has(unit) || !validDate(requested) || !['Niski', 'Średni', 'Wysoki', 'Pilne'].includes(priority)) throw Object.assign(new Error('Sprawdź symbol, ilość, jednostkę, datę i priorytet.'), { status: 400 });
  if (unit === 'szt' && !Number.isSafeInteger(amount)) throw Object.assign(new Error('Ilość sztuk musi być liczbą całkowitą.'), { status: 400 });
  if (articleId != null && (!Number.isSafeInteger(articleId) || !ctx.db.prepare('SELECT id FROM articles WHERE id=? AND archived_at IS NULL AND purged_at IS NULL').get(articleId))) throw Object.assign(new Error('Wybrany artykuł nie jest dostępny.'), { status: 400 });
  if (articleId && normalizedSymbol(symbol) !== normalizedSymbol(ctx.db.prepare('SELECT symbol FROM articles WHERE id=?').get(articleId)?.symbol)) throw Object.assign(new Error('Symbol wpisu musi odpowiadać wybranemu artykułowi.'), { status: 400 });
  const client = String(form.client || '').trim();
  const notes = String(form.notes || '').trim();
  if (client.length > 200 || notes.length > 3000) throw Object.assign(new Error('Klient lub uwagi są za długie.'), { status: 400 });
  return { symbol, quantity: amount, unit, client, requested_at: requested, priority, notes, article_id: articleId };
}

function pushFollowingBlocks(db, anchor, daysOff, workingSaturdays, actorId, timestamp, audit) {
  const candidates = db.prepare(`SELECT * FROM test_plan_blocks
    WHERE machine=? AND id<>? AND archived_at IS NULL AND coalesce(actual_end,forecast_end)>=?
    ORDER BY forecast_start,id`).all(anchor.machine, anchor.id, anchor.forecast_start);
  let cursor = anchor.forecast_end;
  const shifted = [];
  for (const candidate of candidates) {
    const candidateEnd = activeEnd(candidate);
    if (candidate.forecast_start <= cursor) {
      if (candidate.actual_end) throw Object.assign(new Error(`Nie można przesunąć zakończonego wpisu „${candidate.title}”. Wybierz inny dzień.`), { status: 409 });
      const duration = blockDuration(candidate, daysOff, workingSaturdays);
      if (duration < 1) throw Object.assign(new Error(`Nie można ustalić czasu pracy wpisu „${candidate.title}”.`), { status: 409 });
      const nextStart = nextWorkingDay(plusDays(cursor, 1), daysOff, workingSaturdays);
      const nextEnd = addWorkingDays(nextStart, duration, daysOff, workingSaturdays);
      const after = { ...candidate, forecast_start: nextStart, forecast_end: nextEnd, duration_days: duration };
      const changed = db.prepare(`UPDATE test_plan_blocks SET forecast_start=?,forecast_end=?,duration_days=?,version=version+1,updated_by=?,updated_at=?
        WHERE id=? AND version=? AND archived_at IS NULL`).run(nextStart, nextEnd, duration, actorId, timestamp, candidate.id, candidate.version);
      if (!changed.changes) throw Object.assign(new Error(`Wpis „${candidate.title}” został zmieniony równolegle. Odśwież harmonogram.`), { status: 409 });
      appendHistory(db, candidate.id, 'Przesunięto, aby zrobić miejsce', candidate, { ...after, cause_block_id: anchor.id }, actorId, timestamp);
      audit({ blockId: candidate.id, causeBlockId: anchor.id, machine: anchor.machine, before: { start: candidate.forecast_start, end: candidate.forecast_end }, after: { start: nextStart, end: nextEnd } });
      shifted.push({ id: candidate.id, title: candidate.title, start: nextStart, end: nextEnd });
      cursor = nextEnd;
    } else if (candidateEnd > cursor) cursor = candidateEnd;
  }
  return shifted;
}

function handle(ctx) {
  if (!ctx.p.startsWith(`${ROOT}/`) && ctx.p !== ROOT) return false;
  adminOnly(ctx);
  const { db, req, res, p, url, form, send, redirect, fail, transaction, audit, now } = ctx;
  if (req.method === 'GET' && p === `${ROOT}/wyszukaj`) {
    const type = String(url.searchParams.get('typ') || '');
    if (!['article', 'yarn'].includes(type)) fail(400, 'Nieprawidłowy rodzaj wyszukiwania.');
    const results = pickerResults(db, type, url.searchParams.get('q') || '');
    return send(req, res, 200, JSON.stringify({ results }), 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' });
  }
  if (req.method === 'GET' && p === ROOT) {
    const view = ['harmonogram', 'zamowienia', 'notatki'].includes(url.searchParams.get('widok')) ? url.searchParams.get('widok') : 'harmonogram';
    if (view === 'zamowienia') orderList(db, ctx);
    else if (view === 'notatki') notesPage(ctx);
    else calendarPage(ctx);
    return true;
  }
  if (req.method === 'POST' && p === `${ROOT}/dni-wolne`) {
    const kind = String(form.kind || '');
    const label = String(form.label || '').trim();
    const start = String(form.start_date || '');
    const end = String(form.end_date || '');
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    if (!DAY_OFF_TYPES.has(kind) || !label || label.length > 160 || !validDate(start) || !validDate(end) || start > end || dayIndex(end, start) > 3660) fail(400, 'Sprawdź rodzaj, opis i zakres dat dni wolnych. Zakres może mieć najwyżej 10 lat.');
    const createdAt = now();
    const id = transaction(() => {
      const created = Number(db.prepare('INSERT INTO test_plan_days_off(kind,label,start_date,end_date,created_by,created_at) VALUES(?,?,?,?,?,?)')
        .run(kind, label, start, end, req.user.id, createdAt).lastInsertRowid);
      recalculateActiveForecasts(db, listDaysOff(db), listWorkingSaturdays(db), req.user.id, createdAt,
        details => audit(req.user, 'Przeliczono długość kafelka po dodaniu dnia wolnego', null, JSON.stringify(details)));
      return created;
    });
    audit(req.user, 'Dodano dni wolne do testowego planu produkcji', null, JSON.stringify({ dayOffId: id, kind, label, start, end }));
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), `Dodano dni wolne „${label}”. Czas produkcji kafelków pozostał bez zmian, a terminy uwzględniają przerwę.`);
  }
  if (req.method === 'POST' && p === `${ROOT}/sobota-robocza`) {
    const day = String(form.day || '');
    const label = String(form.label || '').trim().slice(0, 160) || 'Sobota robocza';
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    if (!validDate(day) || new Date(`${day}T00:00:00Z`).getUTCDay() !== 6) fail(400, 'Wybierz datę przypadającą w sobotę.');
    if (listDaysOff(db).some(item => item.start_date <= day && item.end_date >= day)) fail(409, 'Ta sobota jest już wyłączona jako dzień wolny. Usuń albo zmień wpis w dniach wolnych.');
    const createdAt = now();
    let id;
    try {
      id = transaction(() => {
        const created = Number(db.prepare('INSERT INTO test_plan_workday_overrides(day,label,created_by,created_at) VALUES(?,?,?,?)')
          .run(day, label, req.user.id, createdAt).lastInsertRowid);
        recalculateActiveForecasts(db, listDaysOff(db), listWorkingSaturdays(db), req.user.id, createdAt,
          details => audit(req.user, 'Przeliczono długość kafelka po włączeniu soboty roboczej', null, JSON.stringify(details)));
        return created;
      });
    } catch (error) {
      if (String(error.message).includes('UNIQUE constraint failed')) fail(409, 'Ta sobota jest już włączona jako dzień roboczy.');
      throw error;
    }
    audit(req.user, 'Włączono sobotę jako dzień roboczy w planie produkcji', null, JSON.stringify({ workdayOverrideId: id, day, label }));
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), `Włączono sobotę ${V.datepl(day)} jako dzień roboczy.`);
  }
  const dayOffMatch = p.match(/^\/testowe\/plan-produkcji\/dni-wolne\/(\d+)\/usun$/);
  if (req.method === 'POST' && dayOffMatch) {
    const id = Number(dayOffMatch[1]);
    const item = db.prepare('SELECT * FROM test_plan_days_off WHERE id=? AND archived_at IS NULL').get(id);
    if (!item) fail(404, 'Nie znaleziono aktywnego wpisu dni wolnych.');
    if (form.confirm_delete !== '1') fail(400, 'Potwierdź usunięcie wpisu dni wolnych.');
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    const timestamp = now();
    transaction(() => {
      db.prepare('UPDATE test_plan_days_off SET archived_at=? WHERE id=? AND archived_at IS NULL').run(timestamp, id);
      recalculateActiveForecasts(db, listDaysOff(db), listWorkingSaturdays(db), req.user.id, timestamp,
        details => audit(req.user, 'Przeliczono długość kafelka po usunięciu dnia wolnego', null, JSON.stringify(details)));
    });
    audit(req.user, 'Usunięto dni wolne z testowego planu produkcji', null, JSON.stringify({ dayOffId: id, kind: item.kind, label: item.label, start: item.start_date, end: item.end_date }));
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), `Usunięto wpis „${item.label}”.`);
  }
  const saturdayMatch = p.match(/^\/testowe\/plan-produkcji\/sobota-robocza\/(\d+)\/usun$/);
  if (req.method === 'POST' && saturdayMatch) {
    const id = Number(saturdayMatch[1]);
    const item = db.prepare('SELECT * FROM test_plan_workday_overrides WHERE id=? AND archived_at IS NULL').get(id);
    if (!item) fail(404, 'Nie znaleziono aktywnej soboty roboczej.');
    if (form.confirm_delete !== '1') fail(400, 'Potwierdź wyłączenie soboty roboczej.');
    const block = db.prepare('SELECT id,title,machine FROM test_plan_blocks WHERE archived_at IS NULL AND forecast_start<=? AND forecast_end>=? LIMIT 1').get(item.day, item.day);
    if (block) fail(409, `Na ${V.datepl(item.day)} jest zaplanowany wpis „${block.title}” na ${block.machine}. Najpierw zmień jego termin.`);
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    const timestamp = now();
    transaction(() => {
      db.prepare('UPDATE test_plan_workday_overrides SET archived_at=? WHERE id=? AND archived_at IS NULL').run(timestamp, id);
      recalculateActiveForecasts(db, listDaysOff(db), listWorkingSaturdays(db), req.user.id, timestamp,
        details => audit(req.user, 'Przeliczono długość kafelka po wyłączeniu soboty roboczej', null, JSON.stringify(details)));
    });
    audit(req.user, 'Wyłączono sobotę roboczą z testowego planu produkcji', null, JSON.stringify({ workdayOverrideId: id, day: item.day, label: item.label }));
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), `Wyłączono sobotę ${V.datepl(item.day)}.`);
  }
  if (req.method === 'POST' && p === `${ROOT}/kolejka`) {
    const title = String(form.title || '').trim();
    const queueType = String(form.queue_type || '');
    const durationDays = integer(form.duration_days, 3650);
    if (!title || title.length > 160 || !QUEUE_TYPES.has(queueType) || !durationDays) fail(400, 'Wpisz artykuł, czas produkcji w dniach i właściwą kolejkę.');
    const matchingYarn = queueType === 'snucie' ? YarnOrders.yarnCatalog(db).find(yarn => normalizedSymbol(yarn.label) === normalizedSymbol(title)) : null;
    if (queueType === 'snucie' && !matchingYarn) fail(400, 'Kolejka snucia przyjmuje wyłącznie przędzę z katalogu zamówień przędzy. Wybierz ją z listy.');
    const matchingArticle = queueType === 'dziewiarska' ? db.prepare('SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL').all()
      .find(article => normalizedSymbol(article.symbol) === normalizedSymbol(title)) : null;
    const savedTitle = matchingYarn?.label || title;
    const sortOrder = Number(db.prepare('SELECT coalesce(max(sort_order),-1)+1 next FROM test_plan_queue WHERE queue_type=? AND archived_at IS NULL AND assigned_block_id IS NULL').get(queueType).next);
    const timestamp = now();
    const queueId = transaction(() => Number(db.prepare(`INSERT INTO test_plan_queue(queue_type,article_id,title,duration_days,sort_order,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(queueType, matchingArticle?.id || null, savedTitle, durationDays, sortOrder, req.user.id, timestamp, timestamp).lastInsertRowid));
    audit(req.user, 'Dodano pozycję do kolejki planu produkcji', null, JSON.stringify({ queueId, queueType, title: savedTitle, durationDays }));
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    const queueLabel = queueType === 'dziewiarska' ? 'dziewiarskiej' : 'snucia';
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), `Dodano „${savedTitle}” do kolejki ${queueLabel}.`);
  }
  const queueDeleteMatch = p.match(/^\/testowe\/plan-produkcji\/kolejka\/(\d+)\/usun$/);
  if (req.method === 'POST' && queueDeleteMatch) {
    const queueId = Number(queueDeleteMatch[1]);
    const item = db.prepare('SELECT * FROM test_plan_queue WHERE id=? AND assigned_block_id IS NULL AND archived_at IS NULL').get(queueId);
    if (!item) fail(404, 'Nie znaleziono aktywnego kafelka w kolejce.');
    if (form.confirm_delete !== '1') fail(400, 'Potwierdź usunięcie kafelka z kolejki.');
    const timestamp = now();
    const changed = transaction(() => db.prepare('UPDATE test_plan_queue SET archived_at=?,updated_at=? WHERE id=? AND assigned_block_id IS NULL AND archived_at IS NULL').run(timestamp, timestamp, queueId));
    if (!changed.changes) fail(409, 'Kafelek został zmieniony w innej karcie. Odśwież harmonogram.');
    audit(req.user, 'Usunięto kafelek z kolejki planu produkcji', null, JSON.stringify({ queueId, queueType: item.queue_type, title: item.title }));
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), `Usunięto „${item.title}” z kolejki.`);
  }
  if (req.method === 'POST' && p === `${ROOT}/kolejka/reorder`) {
    const queueType = String(form.queue_type || '');
    let ids = [];
    try { ids = JSON.parse(String(form.ids || '[]')); } catch { fail(400, 'Nie udało się odczytać nowej kolejności kolejki.'); }
    if (!QUEUE_TYPES.has(queueType) || !Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(Number(id)) || Number(id) < 1) || new Set(ids.map(Number)).size !== ids.length) fail(400, 'Wybierz prawidłowe pozycje do uporządkowania.');
    const currentIds = db.prepare(`SELECT id FROM test_plan_queue WHERE queue_type=? AND archived_at IS NULL AND assigned_block_id IS NULL ORDER BY sort_order,created_at,id`).all(queueType).map(item => Number(item.id));
    if (ids.length !== currentIds.length || ids.some(id => !currentIds.includes(Number(id)))) fail(409, 'Kolejka została zmieniona w innej karcie. Odśwież harmonogram.');
    transaction(() => ids.forEach((id, index) => db.prepare('UPDATE test_plan_queue SET sort_order=?,updated_at=? WHERE id=? AND queue_type=? AND assigned_block_id IS NULL AND archived_at IS NULL').run(index, now(), Number(id), queueType)));
    audit(req.user, 'Zmieniono kolejność artykułów w kolejce planu produkcji', null, JSON.stringify({ queueType, ids: ids.map(Number) }));
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek }), 'Zmieniono kolejność w kolejce.');
  }
  const queueAssignMatch = p.match(/^\/testowe\/plan-produkcji\/kolejka\/(\d+)\/przypisz$/);
  if (req.method === 'POST' && queueAssignMatch) {
    const queueId = Number(queueAssignMatch[1]);
    const item = db.prepare('SELECT * FROM test_plan_queue WHERE id=? AND assigned_block_id IS NULL AND archived_at IS NULL').get(queueId);
    if (!item) fail(404, 'Ta pozycja nie jest już w kolejce. Odśwież harmonogram.');
    if (item.queue_type === 'snucie' && !YarnOrders.yarnCatalog(db).some(yarn => normalizedSymbol(yarn.label) === normalizedSymbol(item.title))) fail(409, `„${item.title}” nie jest już aktywną przędzą z katalogu. Usuń błędny wpis z kolejki i dodaj właściwą przędzę.`);
    const machine = String(form.machine || '');
    const start = String(form.forecast_start || '');
    if (!MACHINE_NAMES.has(machine) || queueTypeForMachine(machine) !== item.queue_type) fail(400, 'Wybierz maszynę z właściwej kolejki.');
    if (!validDate(start)) fail(400, 'Wybierz prawidłowy dzień rozpoczęcia.');
    const daysOff = listDaysOff(db);
    const workingSaturdays = listWorkingSaturdays(db);
    const scheduledStart = nextWorkingDay(start, daysOff, workingSaturdays);
    const end = addWorkingDays(scheduledStart, item.duration_days, daysOff, workingSaturdays);
    const overlap = overlappingBlock(db, machine, scheduledStart, end);
    if (overlap) fail(409, overlapMessage({ ...overlap, machine }));
    const timestamp = now();
    const blockId = transaction(() => {
      const created = Number(db.prepare(`INSERT INTO test_plan_blocks
        (machine,kind,article_id,title,quantity,unit,planned_start,planned_end,planned_duration_days,forecast_start,forecast_end,duration_days,notes,created_by,updated_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(machine, 'production', item.article_id, item.title, null, null, scheduledStart, end, item.duration_days, scheduledStart, end, item.duration_days, '', req.user.id, req.user.id, timestamp, timestamp).lastInsertRowid);
      const changed = db.prepare('UPDATE test_plan_queue SET assigned_block_id=?,assigned_at=?,updated_at=? WHERE id=? AND assigned_block_id IS NULL AND archived_at IS NULL')
        .run(created, timestamp, timestamp, queueId);
      if (!changed.changes) fail(409, 'Pozycja została już przypisana. Odśwież harmonogram.');
      appendHistory(db, created, 'Dodano z kolejki', {}, { machine, title: item.title, forecast_start: scheduledStart, forecast_end: end, queue_type: item.queue_type, duration_working_days: item.duration_days }, req.user.id, timestamp);
      audit(req.user, 'Przypisano pozycję kolejki do maszyny', null, JSON.stringify({ queueId, blockId: created, machine, start: scheduledStart, end, durationWorkingDays: item.duration_days }));
      const createdBlock = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(created);
      const shifted = pushFollowingBlocks(db, createdBlock, daysOff, workingSaturdays, req.user.id, timestamp, details => audit(req.user, 'Przesunięto późniejszy wpis po zaplanowaniu artykułu z kolejki', null, JSON.stringify(details)));
      return { id: created, shifted };
    });
    return redirect(req, res, pageUrl('harmonogram', { od: monday(scheduledStart), maszyna: machine }), `Zaplanowano „${item.title}” na ${machine} na ${item.duration_days} dni roboczych.${blockId.shifted.length ? ` Przesunięto ${blockId.shifted.length} kolejnych wpisów.` : ''}`);
  }
  if (req.method === 'POST' && p === `${ROOT}/bloki`) {
    const data = blockFromForm(form, null, listDaysOff(db), listWorkingSaturdays(db), db);
    const overlap = overlappingBlock(db, data.machine, data.forecast_start, data.forecast_end);
    if (overlap) fail(409, overlapMessage({ ...overlap, machine: data.machine }));
    const daysOff = listDaysOff(db);
    const workingSaturdays = listWorkingSaturdays(db);
    const created = transaction(() => {
      const timestamp = now();
      const id = Number(db.prepare(`INSERT INTO test_plan_blocks
        (machine,kind,article_id,title,quantity,unit,planned_start,planned_end,planned_duration_days,forecast_start,forecast_end,duration_days,notes,created_by,updated_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(data.machine, data.kind, data.article_id, data.title, data.quantity, data.unit,
        data.forecast_start, data.forecast_end, data.duration_days, data.forecast_start, data.forecast_end, data.duration_days, data.notes, req.user.id, req.user.id, timestamp, timestamp).lastInsertRowid);
      appendHistory(db, id, 'Dodano do planu', {}, data, req.user.id, timestamp);
      audit(req.user, 'Dodano blok testowego planu produkcji', null, JSON.stringify({ blockId: id, machine: data.machine, title: data.title, planned: [data.forecast_start, data.forecast_end] }));
      const anchor = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(id);
      const shifted = pushFollowingBlocks(db, anchor, daysOff, workingSaturdays, req.user.id, timestamp, details => audit(req.user, 'Przesunięto późniejszy wpis po dodaniu artykułu', null, JSON.stringify(details)));
      return { id, shifted };
    });
    return redirect(req, res, pageUrl('harmonogram', { od: monday(data.forecast_start) }), `Dodano „${data.title}” do planu.${created.shifted.length ? ` Przesunięto ${created.shifted.length} kolejnych wpisów.` : ''}`);
  }
  const blockQueueMatch = p.match(/^\/testowe\/plan-produkcji\/bloki\/(\d+)\/do-kolejki$/);
  if (req.method === 'POST' && blockQueueMatch) {
    const id = Number(blockQueueMatch[1]);
    const before = db.prepare('SELECT * FROM test_plan_blocks WHERE id=? AND archived_at IS NULL').get(id);
    if (!before) fail(404, 'Nie znaleziono aktywnego kafelka.');
    if (before.kind !== 'production') fail(400, 'Do kolejki można cofnąć wyłącznie kafelek produkcyjny.');
    if (before.actual_end) fail(409, 'Zakończonego kafelka nie można cofnąć do kolejki.');
    if (Number(form.version) !== Number(before.version)) fail(409, 'Kafelek został zmieniony w innej karcie. Odśwież harmonogram.');
    const queueType = queueTypeForMachine(before.machine);
    const matchingYarn = queueType === 'snucie'
      ? YarnOrders.yarnCatalog(db).find(yarn => normalizedSymbol(yarn.label) === normalizedSymbol(before.title)) : null;
    if (queueType === 'snucie' && !matchingYarn) fail(409, 'Tej pozycji nie ma już w katalogu przędzy. Nie można jej cofnąć do kolejki snucia.');
    const matchingArticle = queueType === 'dziewiarska'
      ? db.prepare('SELECT id,symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL').all().find(article => normalizedSymbol(article.symbol) === normalizedSymbol(before.title)) : null;
    const title = matchingYarn?.label || before.title;
    const articleId = queueType === 'snucie' ? null : matchingArticle?.id || null;
    const daysOff = listDaysOff(db);
    const workingSaturdays = listWorkingSaturdays(db);
    const durationDays = blockDuration(before, daysOff, workingSaturdays);
    if (durationDays < 1) fail(409, 'Nie można ustalić czasu produkcji tego kafelka. Popraw jego termin przed cofnięciem.');
    const returnWeek = validDate(form.return_week) ? monday(form.return_week) : monday(ctx.todayWarsaw());
    transaction(() => {
      const timestamp = now();
      const existing = db.prepare('SELECT * FROM test_plan_queue WHERE assigned_block_id=? AND archived_at IS NULL ORDER BY id LIMIT 1').get(id);
      const nextOrder = Number(db.prepare('SELECT coalesce(max(sort_order),-1)+1 next FROM test_plan_queue WHERE queue_type=? AND archived_at IS NULL AND assigned_block_id IS NULL').get(queueType).next);
      let queueId;
      if (existing) {
        queueId = Number(existing.id);
        const order = existing.queue_type === queueType ? Number(existing.sort_order) : nextOrder;
        db.prepare(`UPDATE test_plan_queue SET queue_type=?,article_id=?,title=?,duration_days=?,sort_order=?,assigned_block_id=NULL,assigned_at=NULL,updated_at=?
          WHERE id=? AND assigned_block_id=? AND archived_at IS NULL`).run(queueType, articleId, title, durationDays, order, timestamp, queueId, id);
      } else {
        queueId = Number(db.prepare(`INSERT INTO test_plan_queue(queue_type,article_id,title,duration_days,sort_order,created_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?)`).run(queueType, articleId, title, durationDays, nextOrder, req.user.id, timestamp, timestamp).lastInsertRowid);
      }
      const changed = db.prepare('UPDATE test_plan_blocks SET archived_at=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=? AND archived_at IS NULL')
        .run(timestamp, req.user.id, timestamp, id, Number(form.version));
      if (!changed.changes) fail(409, 'Kafelek został zmieniony w innej karcie. Odśwież harmonogram.');
      appendHistory(db, id, 'Cofnięto do kolejki', before, { queue_id: queueId, queue_type: queueType, title, duration_working_days: durationDays, archived_at: timestamp }, req.user.id, timestamp);
      audit(req.user, 'Cofnięto kafelek do kolejki planu produkcji', null, JSON.stringify({ blockId: id, queueId, queueType, title, durationDays }));
    });
    return redirect(req, res, pageUrl('harmonogram', { od: returnWeek, maszyna: before.machine }), `Cofnięto „${title}” do kolejki. Zachowano ${durationDays} dni roboczych.`);
  }
  const blockMoveMatch = p.match(/^\/testowe\/plan-produkcji\/bloki\/(\d+)\/przesun$/);
  if (req.method === 'POST' && blockMoveMatch) {
    const id = Number(blockMoveMatch[1]);
    const before = db.prepare('SELECT * FROM test_plan_blocks WHERE id=? AND archived_at IS NULL').get(id);
    if (!before) fail(404, 'Nie znaleziono aktywnego bloku pilotażowego.');
    if (before.actual_end) fail(409, 'Zakończonego wpisu nie można przesuwać.');
    if (Number(form.version) !== Number(before.version)) fail(409, 'Wpis został zmieniony w innej karcie. Odśwież harmonogram.');
    const machine = String(form.machine || '');
    const start = String(form.forecast_start || '');
    const daysOff = listDaysOff(db);
    const workingSaturdays = listWorkingSaturdays(db);
    if (!MACHINE_NAMES.has(machine) || !validDate(start) || !isWorkingDay(start, daysOff, workingSaturdays)) fail(400, 'Wybierz maszynę i aktywny dzień roboczy.');
    if (start < '2000-01-01') fail(400, 'Wybierz prawidłowy dzień planu.');
    if (before.kind === 'production' && /^S[1-3]$/.test(machine) && !YarnOrders.yarnCatalog(db).some(yarn => normalizedSymbol(yarn.label) === normalizedSymbol(before.title))) fail(409, 'Na snucie można przenieść wyłącznie przędzę z katalogu zamówień przędzy. Otwórz edycję i wybierz właściwą pozycję.');
    if (before.kind === 'production' && /^S[1-3]$/.test(before.machine) && !/^S[1-3]$/.test(machine)
      && !db.prepare('SELECT symbol FROM articles WHERE archived_at IS NULL AND purged_at IS NULL').all().some(article => normalizedSymbol(article.symbol) === normalizedSymbol(before.title))) fail(409, 'Z tego wpisu nie można bezpośrednio zrobić zlecenia dziewiarskiego. Otwórz edycję i wybierz artykuł z dzianin.');
    const duration = blockDuration(before, daysOff, workingSaturdays);
    if (duration < 1) fail(409, 'Nie można ustalić czasu pracy tego wpisu. Otwórz edycję i popraw prognozę.');
    const end = addWorkingDays(start, duration, daysOff, workingSaturdays);
    const after = { ...before, machine, forecast_start: start, forecast_end: end, duration_days: duration };
    let shifted = [];
    transaction(() => {
      const timestamp = now();
      const changed = db.prepare('UPDATE test_plan_blocks SET machine=?,forecast_start=?,forecast_end=?,duration_days=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=? AND archived_at IS NULL')
        .run(machine, start, end, duration, req.user.id, timestamp, id, Number(form.version));
      if (!changed.changes) fail(409, 'Wpis został zmieniony w innej karcie. Odśwież harmonogram.');
      appendHistory(db, id, 'Przesunięto kafelek', before, { machine, forecast_start: start, forecast_end: end, duration_days: duration }, req.user.id, timestamp);
      audit(req.user, 'Przesunięto kafelek testowego planu produkcji', null, JSON.stringify({ blockId: id, before: { machine: before.machine, start: before.forecast_start, end: activeEnd(before) }, after: { machine, start, end }, durationWorkingDays: duration }));
      shifted = pushFollowingBlocks(db, after, daysOff, workingSaturdays, req.user.id, timestamp, details => audit(req.user, 'Przesunięto kolejny wpis po zmianie kolejności produkcji', null, JSON.stringify(details)));
    });
    return redirect(req, res, pageUrl('harmonogram', { od: monday(start) }), `Przeniesiono „${before.title}” na ${machine}, od ${V.datepl(start)} do ${V.datepl(end)}.${shifted.length ? ` Przesunięto ${shifted.length} kolejnych kafelków, zachowując ich czas pracy.` : ''}`);
  }
  const blockMatch = p.match(/^\/testowe\/plan-produkcji\/bloki\/(\d+)(?:\/(archiwizuj|zakoncz))?$/);
  if (blockMatch && req.method === 'POST') {
    const id = Number(blockMatch[1]);
    const before = db.prepare('SELECT * FROM test_plan_blocks WHERE id=? AND archived_at IS NULL').get(id);
    if (!before) fail(404, 'Nie znaleziono aktywnego bloku pilotażowego.');
    if (blockMatch[2] === 'archiwizuj') {
      if (form.confirm_archive !== '1') fail(400, 'Potwierdź przeniesienie wpisu do archiwum pilotażu.');
      const result = transaction(() => {
        const timestamp = now();
        const changed = db.prepare('UPDATE test_plan_blocks SET archived_at=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?').run(timestamp, req.user.id, timestamp, id, Number(form.version));
        if (!changed.changes) fail(409, 'Wpis został zmieniony w innej karcie. Odśwież harmonogram.');
        appendHistory(db, id, 'Przeniesiono do archiwum', before, { archived_at: timestamp }, req.user.id, timestamp);
        audit(req.user, 'Zarchiwizowano blok testowego planu produkcji', null, JSON.stringify({ blockId: id, title: before.title }));
        return before;
      });
      return redirect(req, res, pageUrl('harmonogram', { od: monday(result.forecast_start), maszyna: result.machine }), 'Usunięto kafelek z widoku planu. Wpis i historia pozostały w archiwum.');
    }
    if (blockMatch[2] === 'zakoncz') {
      const actualEnd = String(form.actual_end || '');
      if (!validDate(actualEnd) || actualEnd < before.forecast_start) fail(400, 'Wpisz prawidłową datę faktycznego zakończenia.');
      transaction(() => {
        const timestamp = now();
        const changed = db.prepare('UPDATE test_plan_blocks SET actual_end=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?').run(actualEnd, req.user.id, timestamp, id, Number(form.version));
        if (!changed.changes) fail(409, 'Wpis został zmieniony w innej karcie. Odśwież harmonogram.');
        appendHistory(db, id, 'Potwierdzono koniec', before, { actual_end: actualEnd }, req.user.id, timestamp);
        audit(req.user, 'Potwierdzono faktyczny koniec bloku pilotażowego', null, JSON.stringify({ blockId: id, actualEnd }));
      });
      return redirect(req, res, pageUrl('harmonogram', { od: monday(actualEnd), maszyna: before.machine }), 'Zapisano faktyczną datę zakończenia.');
    }
    const data = blockFromForm(form, before, listDaysOff(db), listWorkingSaturdays(db), db);
    const actualEnd = String(form.actual_end || '');
    if (actualEnd && (!validDate(actualEnd) || actualEnd < data.forecast_start)) fail(400, 'Faktyczny koniec musi mieścić się po początku aktualnej prognozy.');
    const after = { ...before, ...data, actual_end: actualEnd || null };
    let shifted = [];
    transaction(() => {
      const timestamp = now();
      const changed = db.prepare(`UPDATE test_plan_blocks SET machine=?,kind=?,article_id=?,title=?,quantity=?,unit=?,forecast_start=?,forecast_end=?,duration_days=?,actual_end=?,change_reason=?,notes=?,version=version+1,updated_by=?,updated_at=?
        WHERE id=? AND version=? AND archived_at IS NULL`).run(data.machine, data.kind, data.article_id, data.title, data.quantity, data.unit, data.forecast_start, data.forecast_end, data.duration_days, actualEnd || null,
        data.change_reason, data.notes, req.user.id, timestamp, id, Number(form.version));
      if (!changed.changes) fail(409, 'Wpis został zmieniony w innej karcie. Odśwież harmonogram przed zapisaniem.');
      appendHistory(db, id, data.change_reason ? `Zmieniono prognozę · ${data.change_reason}` : 'Zmieniono prognozę', before,
        { machine: data.machine, kind: data.kind, title: data.title, forecast_start: data.forecast_start, forecast_end: data.forecast_end, actual_end: actualEnd || null }, req.user.id, timestamp);
      audit(req.user, 'Ręcznie zmieniono prognozę bloku pilotażowego', null, JSON.stringify({ blockId: id, before: [before.forecast_start, before.forecast_end], after: [data.forecast_start, data.forecast_end], actualEnd: actualEnd || null }));
      if (!actualEnd && (data.machine !== before.machine || data.forecast_start !== before.forecast_start)) {
        shifted = pushFollowingBlocks(db, after, listDaysOff(db), listWorkingSaturdays(db), req.user.id, timestamp, details => audit(req.user, 'Przesunięto kolejny wpis po ręcznej zmianie kolejności', null, JSON.stringify(details)));
      }
    });
    return redirect(req, res, pageUrl('harmonogram', { od: monday(data.forecast_start), maszyna: data.machine }), `Zapisano zmiany.${shifted.length ? ` Przesunięto ${shifted.length} kolejnych kafelków, zachowując ich czas pracy.` : ''}`);
  }
  if (req.method === 'POST' && p === `${ROOT}/zamowienia`) {
    const data = validateOrder(ctx, form);
    const id = transaction(() => {
      const timestamp = now();
      const created = Number(db.prepare(`INSERT INTO test_plan_orders(article_id,symbol,quantity,unit,client,priority,requested_at,notes,created_by,updated_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(data.article_id, data.symbol, data.quantity, data.unit, data.client, data.priority, data.requested_at, data.notes, req.user.id, req.user.id, timestamp, timestamp).lastInsertRowid);
      audit(req.user, 'Dodano testową pozycję zamówienia do wysyłki', null, JSON.stringify({ orderId: created, symbol: data.symbol, quantity: data.quantity, unit: data.unit }));
      return created;
    });
    return redirect(req, res, pageUrl('zamowienia'), 'Dodano testową pozycję do kolejki.');
  }
  const orderMatch = p.match(/^\/testowe\/plan-produkcji\/zamowienia\/(\d+)(?:\/(wz(?:\/(\d+)\/odlacz)?|archiwizuj))?$/);
  if (orderMatch && req.method === 'POST') {
    const id = Number(orderMatch[1]);
    const order = db.prepare('SELECT * FROM test_plan_orders WHERE id=? AND archived_at IS NULL').get(id);
    if (!order) fail(404, 'Nie znaleziono aktywnej pozycji testowej.');
    if (orderMatch[2] === 'archiwizuj') {
      if (db.prepare('SELECT 1 FROM test_plan_order_wz m JOIN shipments sh ON sh.id=(SELECT shipment_id FROM shipment_articles WHERE id=m.shipment_article_id) WHERE m.order_id=? AND sh.status IN (\'draft\',\'closed\') LIMIT 1').get(id)) fail(409, 'Najpierw rozlicz lub odłącz przypisane pozycje WZ. Zamkniętych WZ nie można odłączyć z poziomu planu.');
      const changed = db.prepare('UPDATE test_plan_orders SET archived_at=?,version=version+1,updated_by=?,updated_at=? WHERE id=? AND version=?').run(now(), req.user.id, now(), id, Number(form.version));
      if (!changed.changes) fail(409, 'Pozycja została zmieniona. Odśwież listę.');
      audit(req.user, 'Zarchiwizowano testowe zamówienie do wysyłki', null, JSON.stringify({ orderId: id, symbol: order.symbol }));
      return redirect(req, res, pageUrl('zamowienia'), 'Przeniesiono pozycję do archiwum pilotażu.');
    }
    if (orderMatch[2] === 'wz') {
      if (orderMatch[3] != null) {
        const shipmentArticleId = Number(orderMatch[3]);
        const link = db.prepare(`SELECT m.id,sh.status FROM test_plan_order_wz m JOIN shipment_articles sa ON sa.id=m.shipment_article_id
          JOIN shipments sh ON sh.id=sa.shipment_id WHERE m.order_id=? AND m.shipment_article_id=?`).get(id, shipmentArticleId);
        if (!link || link.status !== 'draft') fail(409, 'Można odłączyć tylko pozycję z roboczej WZ. Zamknięta WZ wymaga korekty w module Wysyłka.');
        db.prepare('DELETE FROM test_plan_order_wz WHERE id=?').run(link.id);
        audit(req.user, 'Odłączono roboczą pozycję WZ od testowego zamówienia', null, JSON.stringify({ orderId: id, shipmentArticleId }));
        return redirect(req, res, pageUrl('zamowienia'), 'Odłączono roboczą pozycję WZ. Sztuki zostają w tej wysyłce.');
      }
      const shipmentArticleId = Number(form.shipment_article_id);
      if (!Number.isSafeInteger(shipmentArticleId) || shipmentArticleId < 1) fail(400, 'Wybierz istniejącą pozycję WZ.');
      const shipment = db.prepare(`SELECT sa.id,sa.article_id,sh.id shipment_id,sh.status,a.symbol
        FROM shipment_articles sa JOIN shipments sh ON sh.id=sa.shipment_id JOIN articles a ON a.id=sa.article_id
        WHERE sa.id=? AND sh.status IN ('draft','closed')`).get(shipmentArticleId);
      if (!shipment) fail(404, 'Nie znaleziono roboczej lub zamkniętej pozycji WZ.');
      if (!order.article_id || Number(shipment.article_id) !== Number(order.article_id) || normalizedSymbol(shipment.symbol) !== normalizedSymbol(order.symbol)) fail(409, 'Pozycja WZ musi dotyczyć dokładnie tego artykułu.');
      if (!db.prepare('SELECT 1 FROM shipment_bales WHERE shipment_article_id=? AND removed_at IS NULL').get(shipmentArticleId)) fail(409, 'Pozycja WZ nie ma przypisanych sztuk.');
      try {
        db.prepare('INSERT INTO test_plan_order_wz(order_id,shipment_article_id,created_by,created_at) VALUES(?,?,?,?)').run(id, shipmentArticleId, req.user.id, now());
      } catch (error) {
        if (String(error.message).includes('UNIQUE constraint failed')) fail(409, 'Ta pozycja WZ jest już przypisana do zamówienia. Odśwież listę.');
        throw error;
      }
      audit(req.user, 'Powiązano pozycję WZ z testowym zamówieniem do wysyłki', null, JSON.stringify({ orderId: id, shipmentArticleId, shipmentId: shipment.shipment_id }));
      return redirect(req, res, pageUrl('zamowienia'), shipment.status === 'closed' ? 'WZ zamknięta. Zaktualizowano ilość rozliczoną.' : 'Przypisano pozycję roboczej WZ. Wolne sztuki uwzględniają przygotowaną wysyłkę.');
    }
    if (Number(form.version) !== Number(order.version)) fail(409, 'Pozycja została zmieniona w innej karcie. Odśwież formularz.');
    const data = validateOrder(ctx, form);
    if (db.prepare('SELECT 1 FROM test_plan_order_wz WHERE order_id=? LIMIT 1').get(id) && Number(data.article_id || 0) !== Number(order.article_id || 0)) fail(409, 'Najpierw obsłuż przypisane WZ, aby zmienić artykuł pozycji.');
    const result = db.prepare(`UPDATE test_plan_orders SET article_id=?,symbol=?,quantity=?,unit=?,client=?,priority=?,requested_at=?,notes=?,version=version+1,updated_by=?,updated_at=?
      WHERE id=? AND version=? AND archived_at IS NULL`).run(data.article_id, data.symbol, data.quantity, data.unit, data.client, data.priority, data.requested_at, data.notes, req.user.id, now(), id, Number(form.version));
    if (!result.changes) fail(409, 'Pozycja została zmieniona w innej karcie. Odśwież listę.');
    audit(req.user, 'Zmieniono testową pozycję zamówienia do wysyłki', null, JSON.stringify({ orderId: id, symbol: data.symbol }));
    return redirect(req, res, pageUrl('zamowienia'), 'Zapisano pozycję pilotażową.');
  }
  if (req.method === 'POST' && p === `${ROOT}/notatki`) {
    const content = String(form.content || '').trim();
    const machine = String(form.machine || '');
    if (!content || content.length > 5000 || machine && !MACHINE_NAMES.has(machine)) fail(400, 'Wpisz notatkę i sprawdź opcjonalną maszynę.');
    const id = Number(db.prepare('INSERT INTO test_plan_notes(content,machine,created_by,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(content, machine || null, req.user.id, req.user.id, now(), now()).lastInsertRowid);
    audit(req.user, 'Dodano notatkę testowego planu produkcji', null, JSON.stringify({ noteId: id, machine: machine || '' }));
    return redirect(req, res, pageUrl('notatki'), 'Dodano notatkę pilotażową.');
  }
  const noteMatch = p.match(/^\/testowe\/plan-produkcji\/notatki\/(\d+)(?:\/archiwizuj)?$/);
  if (noteMatch && req.method === 'POST') {
    const id = Number(noteMatch[1]);
    const note = db.prepare('SELECT * FROM test_plan_notes WHERE id=? AND archived_at IS NULL').get(id);
    if (!note) fail(404, 'Nie znaleziono aktywnej notatki pilotażowej.');
    if (p.endsWith('/archiwizuj')) {
      const result = db.prepare('UPDATE test_plan_notes SET archived_at=?,updated_by=?,updated_at=?,version=version+1 WHERE id=? AND version=?').run(now(), req.user.id, now(), id, Number(form.version || note.version));
      if (!result.changes) fail(409, 'Notatka została zmieniona w innej karcie. Odśwież listę.');
      return redirect(req, res, pageUrl('notatki'), 'Przeniesiono notatkę do archiwum pilotażu.');
    }
    const content = String(form.content || '').trim();
    const machine = String(form.machine || '');
    if (!content || content.length > 5000 || machine && !MACHINE_NAMES.has(machine)) fail(400, 'Sprawdź treść notatki i maszynę.');
    const result = db.prepare('UPDATE test_plan_notes SET content=?,machine=?,updated_by=?,updated_at=?,version=version+1 WHERE id=? AND version=?').run(content, machine || null, req.user.id, now(), id, Number(form.version));
    if (!result.changes) fail(409, 'Notatka została zmieniona w innej karcie. Odśwież formularz.');
    return redirect(req, res, pageUrl('notatki'), 'Zapisano notatkę.');
  }
  fail(404, 'Nie znaleziono strony testowego planu produkcji.');
}

module.exports = { initialize, handle, freeBales, orderCoverage, collisionPairs, monday, plusDays, addWorkingDays, workingDaysInclusive, nextWorkingDay, dayIndex, validDate };
