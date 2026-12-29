'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const Database = require('../modules/database');
const Production = require('../modules/production');
const Warehouse = require('../modules/warehouse');
const YarnWarehouse = require('../modules/yarn-warehouse');
const YarnOrders = require('../modules/yarn-order-support');
const Plan = require('../modules/test-production-plan');
const Access = require('../modules/access-policy');
const Navigation = require('../modules/navigation');
const Views = require('../views');
const Accounts = require('../modules/accounts');

const ROOT = '/testowe/plan-produkcji';
const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');

function fixture({ demo = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(schema);
  Database.migrate(db);
  db.prepare("INSERT INTO users(login,name,password,role) VALUES('pilot-admin','Wojtek Mantusz','x','admin')").run();
  db.prepare("INSERT INTO users(login,name,password,role) VALUES('pilot-staff','Pracownik pilotażu','x','approver')").run();
  Access.init(db);
  Accounts.init(db);
  Production.initialize(db);
  Warehouse.initialize(db);
  YarnWarehouse.init(db);
  Plan.initialize(db, { demo });
  Views.setNavigationDb(db);
  const now = () => '2026-12-23T12:00:00Z';
  const context = (method, p, form = {}, query = '', role = 'admin') => {
    let response = null;
    return {
    db,
    req: { method, user: { id: 1, name: 'Wojtek Mantusz', role, active: 1, moduleAccess: [] }, session: { csrf: 'pilot-csrf' } },
    res: {}, p, url: new URL(`http://localhost${p}${query}`), form,
    get output() { return response; },
    send(_req, _res, status, body) { response = { status, body }; return response; },
    redirect(_req, _res, location, message) { return { location, message }; },
    fail(status, message) { throw Object.assign(new Error(message), { status }); },
    transaction(callback) { db.exec('BEGIN IMMEDIATE'); try { const result = callback(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; } },
    audit() {}, now, todayWarsaw: () => '2026-12-23', getFlashes: () => [],
    };
  };
  return { db, context };
}

function withTestMode(callback) {
  const previous = process.env.MARAND_TEST_MODE;
  process.env.MARAND_TEST_MODE = '1';
  try { return callback(); }
  finally { if (previous === undefined) delete process.env.MARAND_TEST_MODE; else process.env.MARAND_TEST_MODE = previous; }
}

function withNormalMode(callback) {
  const previous = process.env.MARAND_TEST_MODE;
  delete process.env.MARAND_TEST_MODE;
  try { return callback(); }
  finally { if (previous === undefined) delete process.env.MARAND_TEST_MODE; else process.env.MARAND_TEST_MODE = previous; }
}

test('menu Plan produkcji - beta i bezpośredni adres wymagają osobnego nadania dostępu', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const required = Access.required(`${ROOT}/bloki/7`);
    assert.deepEqual(required, ['plan_production_test']);
    assert.equal(Access.permits({ role: 'viewer', moduleAccess: [] }, required), false);
    assert.equal(Access.permits({ role: 'admin', moduleAccess: [] }, required), true);
    assert.throws(() => Plan.handle(context('GET', ROOT, {}, '', 'viewer')), { status: 403 });
    const page = context('GET', ROOT); Plan.handle(page);
    assert.match(page.output.body, /PLAN PRODUKCJI - BETA/);
    assert.doesNotMatch(page.output.body, /TYLKO ADMINISTRATOR/);
    assert.match(page.output.body, /Harmonogram/);
    const menuItem = Navigation.find(item => item.id === 'test-area');
    assert.equal(menuItem.label, 'Plan produkcji - beta');
    assert.equal(menuItem.href, ROOT);
    const admin = Access.decorate(db, db.prepare('SELECT id,login,name,role,active FROM users WHERE id=1').get());
    const layout = Views.layout({ user: admin, csrf: 'pilot-csrf', body: '' });
    assert.match(layout, new RegExp(`<a class="nav-link nav-section-label" href="${ROOT}">Plan produkcji - beta</a>`));
    const home = Views.startPage({ user: admin, csrf: 'pilot-csrf', flashes: [] });
    assert.match(home, /Plan produkcji - beta/);
    assert.match(home, /class="start-icon"><svg[\s\S]*?<rect x="3" y="4" width="18" height="16"/);
    assert.match(home, /Kolejki, maszyny i harmonogram produkcji\./);
    assert.match(layout, /class="nav-group-main-link"[^>]*>MAGAZYN PRZĘDZY/);
    assert.equal(Navigation.visible(menuItem, { role: 'viewer', moduleAccess: [] }), false);
    assert.equal(Navigation.visible(menuItem, { role: 'admin', moduleAccess: [] }), true);
    const worker = Access.decorate(db, db.prepare('SELECT id,login,name,role,active FROM users WHERE id=2').get());
    assert.equal(worker.canUseTestProductionPlan, false);
    assert.equal(Navigation.visible(menuItem, worker), false);
    const blocked = context('GET', ROOT, {}, '', 'approver'); blocked.req.user = worker;
    assert.throws(() => Plan.handle(blocked), { status: 403 });
    Access.setTestProductionPlanAccess(db, worker.id, true);
    const granted = Access.decorate(db, db.prepare('SELECT id,login,name,role,active FROM users WHERE id=2').get());
    assert.equal(granted.canUseTestProductionPlan, true);
    assert.equal(Navigation.visible(menuItem, granted), true);
    const allowed = context('GET', ROOT, {}, '', 'approver'); allowed.req.user = granted;
    Plan.handle(allowed);
    assert.equal(allowed.output.status, 200);
    Access.setTestProductionPlanAccess(db, worker.id, false);
    assert.equal(Access.permits(Access.decorate(db, db.prepare('SELECT id,login,name,role,active FROM users WHERE id=2').get()), required), false);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('administrator może nadać Plan produkcji - beta użytkownikowi w formularzu dostępu', () => withNormalMode(() => {
  const { db } = fixture();
  const requests = [];
  const run = (method, form = {}, p = '/admin/users') => {
    let response = null;
    const ctx = {
      p, req: { method, user: Access.decorate(db, db.prepare('SELECT id,login,name,role,active FROM users WHERE id=1').get()), session: { csrf: 'pilot-csrf' } }, res: {}, db, form,
      fail(status, message) { throw Object.assign(new Error(message), { status }); },
      role(user, expected) { if (user.role !== expected) throw Object.assign(new Error('Brak dostępu'), { status: 403 }); },
      transaction(callback) { db.exec('BEGIN IMMEDIATE'); try { const value = callback(); db.exec('COMMIT'); return value; } catch (error) { db.exec('ROLLBACK'); throw error; } },
      now: () => '2026-12-23T12:00:00Z', audit() {}, getFlashes: () => [], verifyPassword() { return true; },
      send(_req, _res, status, body) { response = { status, body }; return response; },
      redirect(_req, _res, location, message) { const result = { location, message }; requests.push(result); return result; },
    };
    const handled = Accounts.handle(ctx);
    return { handled, response };
  };
  try {
    const page = run('GET');
    assert.equal(page.handled, true);
    assert.match(page.response.body, /name="allow_plan_production_test"/);
    assert.match(page.response.body, /Plan produkcji - beta/);
    const fields = Object.fromEntries(Access.MODULES.map(([key]) => [`allow_${key}`, '1']));
    run('POST', { ...fields, allow_plan_production_test: '1' }, '/admin/users/2/access');
    assert.equal(Access.canUseTestProductionPlan(db, 2), true);
    run('POST', fields, '/admin/users/2/access');
    assert.equal(Access.canUseTestProductionPlan(db, 2), false);
  } finally { db.close(); }
}));

test('stała liczba dni produkcji zachowuje się po dodaniu i usunięciu urlopu', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    Plan.handle(context('POST', `${ROOT}/bloki`, {
      machine: 'M6', kind: 'production', title: 'Artykuł urlopowy', forecast_start: '2026-12-28', duration_days: '5',
    }));
    let block = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Artykuł urlopowy'").get();
    assert.equal(block.duration_days, 5);
    assert.equal(block.forecast_end, '2027-01-01');

    Plan.handle(context('POST', `${ROOT}/dni-wolne`, {
      kind: 'vacation', label: 'Urlop w trakcie', start_date: '2026-12-30', end_date: '2026-12-30', return_week: '2026-12-28',
    }));
    block = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Artykuł urlopowy'").get();
    assert.equal(block.duration_days, 5, 'planned workdays should remain fixed');
    assert.equal(block.forecast_end, '2027-01-04', 'the forecast should span the vacation and retain all five workdays');

    const leave = db.prepare("SELECT * FROM test_plan_days_off WHERE label='Urlop w trakcie'").get();
    Plan.handle(context('POST', `${ROOT}/dni-wolne/${leave.id}/usun`, { confirm_delete: '1', return_week: '2026-12-28' }));
    block = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Artykuł urlopowy'").get();
    assert.equal(block.duration_days, 5);
    assert.equal(block.forecast_end, '2027-01-01');
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('migracja starszego harmonogramu zapisuje dotychczasową długość planu', () => withNormalMode(() => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(schema);
    db.prepare("INSERT INTO users(login,name,password,role) VALUES('legacy-admin','Administrator','x','admin')").run();
    db.exec(`CREATE TABLE test_plan_blocks (
      id INTEGER PRIMARY KEY,machine TEXT NOT NULL,kind TEXT NOT NULL,article_id INTEGER REFERENCES articles(id),title TEXT NOT NULL,
      quantity REAL,unit TEXT,planned_start TEXT NOT NULL,planned_end TEXT NOT NULL,forecast_start TEXT NOT NULL,forecast_end TEXT NOT NULL,
      actual_end TEXT,change_reason TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER REFERENCES users(id),updated_by INTEGER REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,archived_at TEXT,
      CHECK(planned_start<=planned_end),CHECK(forecast_start<=forecast_end));`);
    db.prepare(`INSERT INTO test_plan_blocks(machine,kind,title,planned_start,planned_end,forecast_start,forecast_end,created_by,updated_by,created_at,updated_at)
      VALUES('M6','production','Stary wpis','2026-12-28','2027-01-01','2026-12-28','2027-01-01',1,1,'2026-12-23','2026-12-23')`).run();
    Plan.initialize(db);
    const migrated = db.prepare('SELECT planned_duration_days,duration_days FROM test_plan_blocks WHERE id=1').get();
    assert.deepEqual({ ...migrated }, { planned_duration_days: 5, duration_days: 5 });
    Plan.initialize(db);
    assert.deepEqual({ ...db.prepare('SELECT planned_duration_days,duration_days FROM test_plan_blocks WHERE id=1').get() }, { ...migrated });
  } finally { db.close(); }
}));

test('harmonogram zaczyna się od bieżącego tygodnia i nie pokazuje pustych tygodni po planie', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const previous = context('GET', ROOT, {}, '?widok=harmonogram&od=2026-12-14');
    Plan.handle(previous);
    assert.match(previous.output.body, /data-plan-date="2026-12-21"/);
    assert.match(previous.output.body, /data-plan-scroll-to-week="2026-12-21"/);
    assert.doesNotMatch(previous.output.body, /Widok od bieżącego tygodnia|Następny →|Poprzedni/);

    const emptyFuture = context('GET', ROOT, {}, '?widok=harmonogram&od=2027-01-11');
    Plan.handle(emptyFuture);
    assert.match(emptyFuture.output.body, /data-plan-date="2026-12-21"/);
    assert.match(emptyFuture.output.body, /data-plan-grid data-plan-scroll-to-week="2026-12-21"/);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('formularz dodawania ma tylko uwagi, a edycja zachowuje szczegóły', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const add = context('GET', ROOT);
    Plan.handle(add);
    assert.match(add.output.body, /data-plan-picker-input/);
    assert.match(add.output.body, /name="notes"/);
    assert.doesNotMatch(add.output.body, /<summary>Dodatkowe szczegóły<\/summary>|name="quantity"/);

    const created = db.prepare(`INSERT INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by)
      VALUES('PILOT · EDYCJA','PILOT·EDYCJA','Test edytora','2026-12-23','2026-12-23',1,1)`).run();
    const id = Number(db.prepare(`INSERT INTO test_plan_blocks(machine,kind,article_id,title,planned_start,planned_end,forecast_start,forecast_end,created_by,updated_by,created_at,updated_at)
      VALUES('M1','production',?,'PILOT · EDYCJA','2026-12-28','2026-12-28','2026-12-28','2026-12-28',1,1,'2026-12-23','2026-12-23')`).run(Number(created.lastInsertRowid)).lastInsertRowid);
    const edit = context('GET', ROOT, {}, `?widok=harmonogram&blok=${id}`);
    Plan.handle(edit);
    assert.match(edit.output.body, /<summary>Dodatkowe szczegóły<\/summary>/);
    assert.match(edit.output.body, /name="quantity"/);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('wyszukiwarka planu jest serwerowa, podpowiada od dwóch znaków i ogranicza wyniki', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    for (let index = 0; index < 37; index++) {
      const symbol = `PILOT ARTYKUŁ ${String(index).padStart(2, '0')}`;
      db.prepare('INSERT INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by) VALUES(?,?,?,?,?,1,1)')
        .run(symbol, symbol.replace(/\s+/g, ''), '', '2026-12-23', '2026-12-23');
    }
    const recentId = db.prepare("SELECT id FROM articles WHERE symbol='PILOT ARTYKUŁ 25'").get().id;
    db.prepare('INSERT INTO article_recent_open(article_id,opened_at) VALUES(?,?)').run(recentId, 99);
    const results = context('GET', `${ROOT}/wyszukaj`, {}, '?typ=article&q=pilot');
    Plan.handle(results);
    const found = JSON.parse(results.output.body).results;
    assert.equal(found.length, 30);
    assert.equal(found[0].label, 'PILOT ARTYKUŁ 25');
    const tooShort = context('GET', `${ROOT}/wyszukaj`, {}, '?typ=article&q=P');
    Plan.handle(tooShort);
    assert.deepEqual(JSON.parse(tooShort.output.body).results, []);
    for (let index = 0; index < 34; index++) YarnOrders.addYarn(db, `PES ${index + 100}f1`);
    const yarnResults = context('GET', `${ROOT}/wyszukaj`, {}, '?typ=yarn&q=PES');
    Plan.handle(yarnResults);
    assert.equal(JSON.parse(yarnResults.output.body).results.length, 30);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('harmonogram zawsze pokazuje wszystkie maszyny, a artykuły mają stałe kolory', () => withNormalMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    const first = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Przykład produkcji'").get();
    const second = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Następne zlecenie · przykład'").get();
    const created = '2026-12-23T12:00:00Z';
    const articleId = Number(db.prepare(`INSERT INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by)
      VALUES('PILOT · DRUGI ARTYKUŁ','PILOT·DRUGIARTYKUŁ','Test odrębnego koloru',?,?,1,1)`).run(created, created).lastInsertRowid);
    db.prepare('UPDATE test_plan_blocks SET article_id=?,title=? WHERE id=?').run(articleId, 'Drugi artykuł', second.id);
    db.prepare(`INSERT INTO test_plan_blocks(machine,kind,article_id,title,planned_start,planned_end,forecast_start,forecast_end,created_by,updated_by,created_at,updated_at)
      VALUES('M1','production',?,'Ten sam artykuł',?,?,?,?,1,1,?,?)`).run(first.article_id, first.planned_start, first.planned_end, first.forecast_start, first.forecast_end, created, created);

    const page = context('GET', ROOT, {}, `?widok=harmonogram&od=${first.forecast_start}&maszyna=M6`);
    Plan.handle(page);
    const html = page.output.body;
    for (const machine of ['S1', 'S2', 'S3', 'M1', 'M6', 'M8', 'B1', 'B3']) {
      assert.match(html, new RegExp(`<span>${machine}(?:<| )`));
      assert.match(html, new RegExp(`data-drop-machine="${machine}"`), `drag targets for ${machine} should remain visible`);
      assert.match(html, new RegExp(`data-plan-add-machine="${machine}"`), `machine ${machine} should have a quick add button`);
    }
    assert.doesNotMatch(html, /data-plan-filter-form|Wybierz maszynę z filtrowania/);
    assert.match(html, /data-plan-live-region/);
    assert.match(html, /data-plan-block-dialog/);
    const cards = [...html.matchAll(/<a class="tp-block[^\"]*" style="([^\"]+)"[^>]*>[\s\S]*?<strong>(.*?)<\/strong>/g)];
    const colorFor = title => cards.find(match => match[2] === title)?.[1];
    assert.ok(cards.length >= 3, 'each production tile should carry a deterministic article hue');
    assert.equal(colorFor('Przykład produkcji'), colorFor('Ten sam artykuł'), 'the same article should keep one shared color across machines');
    assert.notEqual(colorFor('Przykład produkcji'), colorFor('Drugi artykuł'), 'another article should use a different color');

    const refreshed = context('GET', ROOT, {}, `?widok=harmonogram&od=${first.forecast_start}`);
    Plan.handle(refreshed);
    const refreshedCards = [...refreshed.output.body.matchAll(/<a class="tp-block[^\"]*" style="([^\"]+)"[^>]*>[\s\S]*?<strong>(.*?)<\/strong>/g)];
    assert.deepEqual(refreshedCards.map(match => [match[2], match[1]]), cards.map(match => [match[2], match[1]]));
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('administrator dodaje artykuł do kolejki i planuje go na maszynę w zwykłym trybie programu', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const pesYarn = YarnOrders.addYarn(db, 'PES 22f1').label;
    const paYarn = YarnOrders.addYarn(db, 'PA 22f1').label;
    const schedule = context('GET', ROOT);
    Plan.handle(schedule);
    assert.match(schedule.output.body, /Dodaj do kolejki/);
    assert.match(schedule.output.body, /data-queue-lane="snucie"/);
    assert.match(schedule.output.body, /data-queue-lane="dziewiarska"/);
    assert.ok(schedule.output.body.indexOf('data-queue-lane="dziewiarska"') < schedule.output.body.indexOf('data-queue-lane="snucie"'), 'knitting queue should appear before warp queue');
    assert.match(schedule.output.body, /data-queue-return-drop="snucie"/);
    assert.match(schedule.output.body, /data-queue-return-drop="dziewiarska"/);
    assert.match(schedule.output.body, /class="panel padded tp-queue-trash-panel"/);
    assert.match(schedule.output.body, /data-queue-trash role="button"/);
    assert.ok(schedule.output.body.indexOf('tp-queue-trash-panel') > schedule.output.body.indexOf('data-queue-lane="snucie"'), 'queue trash should be a separate panel after both queues');
    assert.match(schedule.output.body, /data-plan-queue-add="dziewiarska"/);
    assert.match(schedule.output.body, /data-plan-queue-add="snucie"/);
    assert.ok(schedule.output.body.indexOf('tp-calendar') < schedule.output.body.indexOf('tp-queue-panel'), 'the compact queue should appear beside the schedule table');
    assert.match(schedule.output.body, /<span>S1<\/span>/);
    assert.match(schedule.output.body, /<span>M5 HKS3 210″<\/span>/);
    assert.match(schedule.output.body, /data-plan-picker-input/);
    assert.match(schedule.output.body, /data-plan-queue-type-value/);
    assert.match(schedule.output.body, /data-plan-scroll-to-week/);
    assert.doesNotMatch(schedule.output.body, /tp-queue-yarn-options|tp-plan-article-options|data-plan-week-direction/);
    assert.doesNotMatch(schedule.output.body, /Decyzja należy do kierownika produkcji|Snucie<\/span><span class="tp-production|Zakończone/);
    assert.doesNotMatch(schedule.output.body, /sob\.,|niedz\.,/);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/kolejka`, { title: 'M3550', duration_days: '8', queue_type: 'snucie' })), error => error.status === 400 && /katalogu zamówień przędzy/.test(error.message));
    const request = context('POST', `${ROOT}/kolejka`, { title: pesYarn, duration_days: '8', queue_type: 'snucie' });
    const result = Plan.handle(request);
    assert.match(result.location, /widok=harmonogram/);
    const queued = db.prepare('SELECT * FROM test_plan_queue WHERE title=?').get(pesYarn);
    assert.ok(queued);
    assert.equal(queued.queue_type, 'snucie');
    assert.equal(queued.duration_days, 8);
    const queuePage = context('GET', ROOT);
    Plan.handle(queuePage);
    assert.match(queuePage.output.body, new RegExp(`data-queue-id="${queued.id}"`));
    assert.match(queuePage.output.body, /8 dni rob\./);
    assert.match(queuePage.output.body, /data-drop-machine="S1" data-drop-type="snucie"/);

    const anotherQueue = Plan.handle(context('POST', `${ROOT}/kolejka`, { title: paYarn, duration_days: '4', queue_type: 'snucie' }));
    assert.match(anotherQueue.location, /widok=harmonogram/);
    const secondQueued = db.prepare('SELECT * FROM test_plan_queue WHERE title=?').get(paYarn);
    const reordered = Plan.handle(context('POST', `${ROOT}/kolejka/reorder`, {
      queue_type: 'snucie', ids: JSON.stringify([secondQueued.id, queued.id]), return_week: '2026-12-28',
    }));
    assert.match(reordered.location, /od=2026-12-28/);
    assert.deepEqual(db.prepare('SELECT id FROM test_plan_queue WHERE queue_type=? AND assigned_block_id IS NULL ORDER BY sort_order').all('snucie').map(item => item.id), [secondQueued.id, queued.id]);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/kolejka/reorder`, {
      queue_type: 'snucie', ids: JSON.stringify([queued.id]), return_week: '2026-12-28',
    })), { status: 409 });
    const assignPage = context('GET', ROOT, {}, `?widok=harmonogram&przypisz=${queued.id}`);
    Plan.handle(assignPage);
    assert.match(assignPage.output.body, new RegExp(`action="${ROOT}\\/kolejka\\/${queued.id}\\/przypisz"`));
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/kolejka/${queued.id}/przypisz`, { machine: 'M6', forecast_start: '2026-12-28' })), { status: 400 });
    const assign = Plan.handle(context('POST', `${ROOT}/kolejka/${queued.id}/przypisz`, { machine: 'S1', forecast_start: '2026-12-28' }));
    assert.match(assign.location, /maszyna=S1/);
    const saved = db.prepare('SELECT * FROM test_plan_blocks WHERE title=?').get(pesYarn);
    assert.ok(saved);
    assert.equal(saved.machine, 'S1');
    assert.equal(saved.kind, 'production');
    assert.equal(saved.forecast_start, '2026-12-28');
    assert.equal(saved.forecast_end, '2027-01-06');
    assert.equal(saved.planned_start, '2026-12-28');
    assert.equal(saved.planned_end, '2027-01-06');
    assert.equal(Plan.workingDaysInclusive(saved.forecast_start, saved.forecast_end), 8);
    assert.equal(db.prepare('SELECT assigned_block_id FROM test_plan_queue WHERE id=?').get(queued.id).assigned_block_id, saved.id);
    assert.doesNotMatch(assign.location, /blok=/);
    const afterAssign = context('GET', ROOT, {}, '?widok=harmonogram&od=2026-12-28');
    Plan.handle(afterAssign);
    assert.match(afterAssign.output.body, new RegExp(pesYarn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(afterAssign.output.body, /tp-production tp-snucie/);
    assert.doesNotMatch(afterAssign.output.body, new RegExp(`data-queue-id="${queued.id}"`));
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('kafelek z kolejki dziewiarskiej można usunąć do kosza lub przyciskiem', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const queued = Plan.handle(context('POST', `${ROOT}/kolejka`, { title: 'PA 44/10', duration_days: '6', queue_type: 'dziewiarska' }));
    assert.match(queued.message, /kolejki dziewiarskiej/);
    const item = db.prepare("SELECT * FROM test_plan_queue WHERE title='PA 44/10'").get();
    const page = context('GET', ROOT);
    Plan.handle(page);
    assert.match(page.output.body, new RegExp(`data-plan-queue-delete[^>]*data-queue-id="${item.id}"`));
    assert.match(page.output.body, /class="panel padded tp-queue-trash-panel"/);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/kolejka/${item.id}/usun`, { confirm_delete: '0' })), { status: 400 });
    const result = Plan.handle(context('POST', `${ROOT}/kolejka/${item.id}/usun`, { confirm_delete: '1', return_week: '2026-12-28' }));
    assert.match(result.message, /Usunięto „PA 44\/10” z kolejki/);
    assert.ok(db.prepare('SELECT archived_at FROM test_plan_queue WHERE id=?').get(item.id).archived_at);
    assert.equal(db.prepare('SELECT count(*) n FROM test_plan_queue WHERE id=? AND archived_at IS NULL').get(item.id).n, 0);
    const script = fs.readFileSync(path.join(__dirname, '..', 'static', 'test-production-plan.js'), 'utf8');
    assert.match(script, /querySelectorAll\('\[data-queue-trash\]'\)/);
    assert.match(script, /plan-produkcji\/kolejka\/\$\{encodeURIComponent\(payload.id\)\}\/usun/);
    assert.match(script, /syncPlanDialogScrollLock/);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('zaplanowane kafelki można przeciągać na inną maszynę i datę, zachowując czas pracy', () => withNormalMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    let block = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Przykład produkcji'").get();
    const next = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Następne zlecenie · przykład'").get();
    const article = db.prepare('SELECT symbol FROM articles WHERE id=?').get(block.article_id);
    YarnOrders.addYarn(db, article.symbol);
    db.prepare('UPDATE test_plan_blocks SET title=? WHERE id=?').run(article.symbol, block.id);
    block = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(block.id);
    const duration = Plan.workingDaysInclusive(block.forecast_start, block.forecast_end);
    const start = Plan.addWorkingDays(block.forecast_start, 5);
    const moved = Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/przesun`, {
      version: String(block.version), machine: 'S1', forecast_start: start,
    }));
    assert.match(moved.message, /Przeniesiono/);
    const saved = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(block.id);
    assert.equal(saved.machine, 'S1');
    assert.equal(saved.forecast_start, start);
    assert.equal(saved.forecast_end, Plan.addWorkingDays(start, duration));
    assert.equal(saved.planned_start, block.planned_start);
    assert.equal(saved.planned_end, block.planned_end);
    assert.equal(db.prepare('SELECT forecast_start,forecast_end FROM test_plan_blocks WHERE id=?').get(next.id).forecast_start, next.forecast_start);
    assert.equal(db.prepare("SELECT event_kind FROM test_plan_block_history WHERE block_id=? ORDER BY id DESC LIMIT 1").get(block.id).event_kind, 'Przesunięto kafelek');

    const page = context('GET', ROOT, {}, `?widok=harmonogram&od=${start}&maszyna=S1`);
    Plan.handle(page);
    assert.match(page.output.body, new RegExp(`draggable="true" data-plan-block-card data-block-id="${block.id}" data-block-version="${saved.version}"`));
    assert.match(page.output.body, /draggable="true" data-plan-block-card/);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/przesun`, {
      version: String(block.version), machine: 'S2', forecast_start: start,
    })), { status: 409 });
    Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/przesun`, {
      version: String(saved.version), machine: 'M6', forecast_start: next.forecast_start,
    }));
    const collided = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(block.id);
    assert.equal(collided.machine, 'M6');
    assert.equal(collided.forecast_start, next.forecast_start);
    const pushed = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(next.id);
    assert.ok(pushed.forecast_start > next.forecast_start, 'the following article should move automatically to make room');
    assert.equal(Plan.workingDaysInclusive(pushed.forecast_start, pushed.forecast_end), Plan.workingDaysInclusive(next.forecast_start, next.forecast_end));
    assert.equal(Plan.collisionPairs([collided, pushed]).length, 0);
    assert.equal(db.prepare("SELECT event_kind FROM test_plan_block_history WHERE block_id=? ORDER BY id DESC LIMIT 1").get(next.id).event_kind, 'Przesunięto, aby zrobić miejsce');
    const collisionPage = context('GET', ROOT, {}, `?widok=harmonogram&od=${pushed.forecast_start}&maszyna=M6`);
    Plan.handle(collisionPage);
    assert.doesNotMatch(collisionPage.output.body, /class="tp-block[^\"]*tp-conflict/);
    db.prepare('UPDATE test_plan_blocks SET actual_end=?,version=version+1 WHERE id=?').run(collided.forecast_end, block.id);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/przesun`, {
      version: String(collided.version + 1), machine: 'S2', forecast_start: start,
    })), { status: 409 });
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('harmonogram pokazuje przewijaną oś do najdalszej produkcji i usuwa dodatkowe podpisy', () => withNormalMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    db.prepare("UPDATE test_plan_blocks SET forecast_end='2027-01-15' WHERE title='Przykład produkcji'").run();
    const page = context('GET', ROOT);
    Plan.handle(page);
    const html = page.output.body;
    assert.doesNotMatch(html, /data-plan-date="2026-12-18"/);
    assert.match(html, /data-plan-date="2026-12-28"/);
    assert.match(html, /data-plan-date="2027-01-15"/);
    assert.match(html, /style="width:max-content;min-width:calc\(132px \+ \d+ \* 112px\)"/);
    assert.doesNotMatch(html, /data-plan-week-max|Widok od bieżącego tygodnia|Wykres przewija się poziomo/);
    const script = fs.readFileSync(path.join(__dirname, '..', 'static', 'test-production-plan.js'), 'utf8');
    assert.match(script, /scrollGridToWeek/);
    assert.match(script, /scroller\.scrollTo\(\{ left, behavior \}\)/);
    assert.match(script, /data-plan-scroll-to-week/);
    assert.match(script, /scrollLeft = gridScrollLeft/);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('usunięcie kafelka wymaga potwierdzenia, zachowuje historię i nie odświeża strony', () => withNormalMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    const block = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Przykład produkcji'").get();
    const editPage = context('GET', ROOT, {}, `?widok=harmonogram&blok=${block.id}`);
    Plan.handle(editPage);
    assert.match(editPage.output.body, /data-open-dialog="tp-delete-block-dialog"/);
    assert.match(editPage.output.body, /id="tp-delete-block-dialog"/);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/archiwizuj`, {
      version: String(block.version), confirm_archive: '0',
    })), error => error.status === 400);
    const result = Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/archiwizuj`, {
      version: String(block.version), confirm_archive: '1',
    }));
    assert.match(result.message, /historia pozostały w archiwum/);
    assert.equal(db.prepare('SELECT archived_at FROM test_plan_blocks WHERE id=?').get(block.id).archived_at, '2026-12-23T12:00:00Z');
    assert.equal(db.prepare("SELECT event_kind FROM test_plan_block_history WHERE block_id=? ORDER BY id DESC LIMIT 1").get(block.id).event_kind, 'Przeniesiono do archiwum');
    const script = fs.readFileSync(path.join(__dirname, '..', 'static', 'test-production-plan.js'), 'utf8');
    assert.match(script, /\[data-plan-delete-form\]/);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('kafelek można cofnąć do jego kolejki z zachowaniem wpisu, nazwy i czasu produkcji', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const yarn = YarnOrders.addYarn(db, 'PES 22f1').label;
    const queuedResult = Plan.handle(context('POST', `${ROOT}/kolejka`, { title: yarn, duration_days: '5', queue_type: 'snucie' }));
    assert.match(queuedResult.message, /kolejki snucia/);
    const queueItem = db.prepare('SELECT * FROM test_plan_queue WHERE title=?').get(yarn);
    Plan.handle(context('POST', `${ROOT}/kolejka/${queueItem.id}/przypisz`, { machine: 'S1', forecast_start: '2026-12-28' }));
    const block = db.prepare('SELECT * FROM test_plan_blocks WHERE title=?').get(yarn);
    const edit = context('GET', ROOT, {}, `?widok=harmonogram&blok=${block.id}`);
    Plan.handle(edit);
    assert.match(edit.output.body, /data-open-dialog="tp-return-block-dialog"/);
    assert.match(edit.output.body, /data-plan-return-form/);

    const returned = Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/do-kolejki`, {
      version: String(block.version), return_week: '2026-12-28',
    }));
    assert.match(returned.message, /Zachowano 5 dni roboczych/);
    const restored = db.prepare('SELECT * FROM test_plan_queue WHERE id=?').get(queueItem.id);
    assert.equal(restored.assigned_block_id, null);
    assert.equal(restored.assigned_at, null);
    assert.equal(restored.title, yarn);
    assert.equal(restored.queue_type, 'snucie');
    assert.equal(restored.duration_days, 5);
    assert.ok(db.prepare('SELECT archived_at FROM test_plan_blocks WHERE id=?').get(block.id).archived_at);
    assert.equal(db.prepare("SELECT event_kind FROM test_plan_block_history WHERE block_id=? ORDER BY id DESC LIMIT 1").get(block.id).event_kind, 'Cofnięto do kolejki');
    const queuePage = context('GET', ROOT);
    Plan.handle(queuePage);
    assert.match(queuePage.output.body, new RegExp(`data-queue-id="${queueItem.id}"`));
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('cofnięcie kafelka dodanego bezpośrednio tworzy pozycję kolejki, a zakończonych wpisów nie cofa', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const created = '2026-12-23T12:00:00Z';
    const symbol = 'PILOT-KOLEJKA-POWROT';
    db.prepare(`INSERT INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by)
      VALUES(?,?, 'Artykuł testowy',?,?,1,1)`).run(symbol, symbol, created, created);
    Plan.handle(context('POST', `${ROOT}/bloki`, { machine: 'M1', kind: 'production', title: symbol, forecast_start: '2026-12-28', duration_days: '3' }));
    const block = db.prepare('SELECT * FROM test_plan_blocks WHERE title=?').get(symbol);
    Plan.handle(context('POST', `${ROOT}/bloki/${block.id}/do-kolejki`, { version: String(block.version), return_week: '2026-12-28' }));
    const queued = db.prepare('SELECT * FROM test_plan_queue WHERE title=?').get(symbol);
    assert.equal(queued.queue_type, 'dziewiarska');
    assert.equal(queued.article_id, block.article_id);
    assert.equal(queued.duration_days, 3);

    Plan.handle(context('POST', `${ROOT}/kolejka/${queued.id}/przypisz`, { machine: 'M1', forecast_start: '2026-12-28' }));
    const activeBlock = db.prepare('SELECT * FROM test_plan_blocks WHERE title=? AND archived_at IS NULL').get(symbol);
    db.prepare('UPDATE test_plan_blocks SET actual_end=?,version=version+1 WHERE id=?').run('2026-12-30', activeBlock.id);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki/${activeBlock.id}/do-kolejki`, { version: String(activeBlock.version + 1) })), error => error.status === 409 && /Zakończonego kafelka/.test(error.message));
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('nie można wstawić nowego kafelka w termin nachodzący na już zaplanowany blok', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const created = '2026-12-23T12:00:00Z';
    const symbol = 'PILOT-BEZ-KOLIZJI';
    db.prepare(`INSERT INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by)
      VALUES(?,?, 'Artykuł testowy',?,?,1,1)`).run(symbol, symbol, created, created);
    Plan.handle(context('POST', `${ROOT}/bloki`, { machine: 'M1', kind: 'production', title: symbol, forecast_start: '2026-12-29', duration_days: '1' }));
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki`, {
      machine: 'M1', kind: 'production', title: symbol, forecast_start: '2026-12-28', duration_days: '2',
    })), error => error.status === 409 && /Na M1 jest już/.test(error.message));
    const queued = Plan.handle(context('POST', `${ROOT}/kolejka`, { title: symbol, duration_days: '2', queue_type: 'dziewiarska' }));
    assert.match(queued.message, /kolejki dziewiarskiej/);
    const queueItem = db.prepare('SELECT * FROM test_plan_queue WHERE title=?').get(symbol);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/kolejka/${queueItem.id}/przypisz`, {
      machine: 'M1', forecast_start: '2026-12-28',
    })), error => error.status === 409 && /Na M1 jest już/.test(error.message));
    assert.equal(db.prepare('SELECT assigned_block_id FROM test_plan_queue WHERE id=?').get(queueItem.id).assigned_block_id, null);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('kolejka i maszyny snucia odrzucają artykuły dzianin, a kolejka dziewiarska je przyjmuje', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const created = '2026-12-23T12:00:00Z';
    const knitSymbol = 'PILOT-M3550-STRICT';
    const articleId = Number(db.prepare(`INSERT INTO articles(symbol,symbol_key,description,created_at,updated_at,created_by,updated_by)
      VALUES(?,?,'Dzianina testowa',?,?,1,1)`).run(knitSymbol, knitSymbol, created, created).lastInsertRowid);
    const yarn = YarnOrders.addYarn(db, 'PES 22f1').label;
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/kolejka`, { title: knitSymbol, duration_days: '2', queue_type: 'snucie' })), error => error.status === 400);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki`, {
      machine: 'S1', kind: 'production', title: knitSymbol, forecast_start: '2026-12-28', duration_days: '2',
    })), error => error.status === 400 && /katalogu zamówień przędzy/.test(error.message));
    const knit = Plan.handle(context('POST', `${ROOT}/kolejka`, { title: knitSymbol, duration_days: '2', queue_type: 'dziewiarska' }));
    assert.match(knit.message, /dziewiarskiej/);
    assert.equal(db.prepare('SELECT article_id FROM test_plan_queue WHERE title=?').get(knitSymbol).article_id, articleId);
    const yarnQueue = Plan.handle(context('POST', `${ROOT}/kolejka`, { title: 'pes22f1 dtex', duration_days: '2', queue_type: 'snucie' }));
    assert.match(yarnQueue.message, /snucia/);
    assert.equal(db.prepare('SELECT title FROM test_plan_queue WHERE queue_type=?').get('snucie').title, yarn);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('przesuwanie zapisuje zmianę przez fetch, podmienia tylko harmonogram i animuje ruch kafelków', () => {
  const script = fs.readFileSync(path.join(__dirname, '..', 'static', 'test-production-plan.js'), 'utf8');
  assert.match(script, /fetch\(url, \{ method: 'POST'/);
  assert.match(script, /current\.innerHTML = region\.innerHTML/);
  assert.match(script, /history\.replaceState/);
  assert.match(script, /card\.animate\(\[/);
  assert.match(script, /data-queue-return-drop/);
  assert.match(script, /\/do-kolejki/);
  assert.match(script, /data-plan-return-form/);
  assert.doesNotMatch(script, /location\.(?:reload|assign)\(/);
});

test('wydłużenie M6 z 3 do 8 dni roboczych zachowuje plan, pokazuje obie strony tygodnia i nie przenosi kolejnego bloku', () => withTestMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    const [first, next] = db.prepare("SELECT * FROM test_plan_blocks WHERE machine='M6' ORDER BY id").all();
    assert.ok(first && next);
    const start = first.planned_start;
    const eighthDay = Plan.addWorkingDays(start, 8);
    const save = context('POST', `${ROOT}/bloki/${first.id}`, {
      version: String(first.version), machine: first.machine, kind: first.kind, title: first.title,
      forecast_start: first.forecast_start, forecast_end: eighthDay, quantity: String(first.quantity), unit: first.unit,
      change_reason: 'Nieprzewidziana awaria wydłuża pracę', notes: first.notes, actual_end: '',
    });
    Plan.handle(save);

    const changed = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(first.id);
    const unchanged = db.prepare('SELECT * FROM test_plan_blocks WHERE id=?').get(next.id);
    assert.equal(changed.planned_end, first.planned_end);
    assert.equal(changed.forecast_end, eighthDay);
    assert.equal(Plan.workingDaysInclusive(changed.forecast_start, changed.forecast_end), 8);
    assert.equal(unchanged.forecast_start, next.forecast_start);
    assert.equal(unchanged.forecast_end, next.forecast_end);
    assert.equal(Plan.collisionPairs([changed, unchanged]).length, 1);

    const weekOne = context('GET', ROOT, {}, `?widok=harmonogram&od=${start}`); Plan.handle(weekOne);
    const weekTwo = context('GET', ROOT, {}, `?widok=harmonogram&od=${eighthDay}`); Plan.handle(weekTwo);
    assert.match(weekOne.output.body, /class="tp-block tp-production tp-dziewiarska/);
    assert.match(weekOne.output.body, /class="tp-block[^\"]*tp-conflict/);
    assert.match(weekOne.output.body, /class="panel padded tp-conflict-panel"/);
    assert.doesNotMatch(weekOne.output.body, /Kolizja na maszynie|Następny tydzień/);
    assert.ok(weekOne.output.body.includes(`plan ${require('../views').datepl(first.planned_start)} – ${require('../views').datepl(first.planned_end)} · 3 dni roboczych`), 'the compact card tooltip should retain planned dates');
    assert.match(weekOne.output.body, /12 szt\. · 8 dni rob\./);
    assert.match(weekOne.output.body, /Następne zlecenie · przykład/);
    assert.match(weekTwo.output.body, /Przykład produkcji/);
    assert.match(weekTwo.output.body, /data-plan-scroll-to-week="2027-01-04"/);

    const manualMove = context('POST', `${ROOT}/bloki/${next.id}`, {
      version: String(unchanged.version), machine: unchanged.machine, kind: unchanged.kind, title: unchanged.title,
      forecast_start: Plan.plusDays(eighthDay, 1), forecast_end: Plan.plusDays(eighthDay, 2), quantity: String(unchanged.quantity),
      unit: unchanged.unit, change_reason: 'Ręczne przełożenie po uzgodnieniu', notes: unchanged.notes, actual_end: '',
    });
    Plan.handle(manualMove);
    assert.equal(Plan.collisionPairs(db.prepare('SELECT * FROM test_plan_blocks WHERE archived_at IS NULL').all()).length, 0);
    assert.equal(db.prepare('SELECT forecast_start FROM test_plan_blocks WHERE id=?').get(next.id).forecast_start, Plan.plusDays(eighthDay, 1));
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('czas produkcji liczy poniedziałek–piątek, a weekendowy początek przechodzi na poniedziałek', () => {
  assert.equal(Plan.addWorkingDays('2026-12-28', 8), '2027-01-06');
  assert.equal(Plan.workingDaysInclusive('2026-12-28', '2027-01-06'), 8);
  assert.equal(Plan.nextWorkingDay('2027-01-02'), '2027-01-04');
  assert.equal(Plan.addWorkingDays('2027-01-02', 1), '2027-01-04');
  const holiday = [{ start_date: '2026-12-31', end_date: '2027-01-01' }];
  assert.equal(Plan.addWorkingDays('2026-12-28', 8, holiday), '2027-01-08');
  assert.equal(Plan.workingDaysInclusive('2026-12-28', '2027-01-08', holiday), 8);
});

test('oś pokazuje tylko dni robocze, a ręczny blok nie może trwać w weekend', () => withNormalMode(() => {
  const { db, context } = fixture();
  try {
    const page = context('GET', ROOT);
    Plan.handle(page);
    assert.match(page.output.body, /data-plan-date="2026-12-21"/);
    assert.match(page.output.body, /data-plan-date="2026-12-25"/);
    assert.doesNotMatch(page.output.body, /sob\.,|niedz\.,/);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/bloki`, {
      machine: 'M6', kind: 'production', title: 'Weekendowa praca', forecast_start: '2026-12-26',
      forecast_end: '2026-12-28', quantity: '', unit: '', notes: '',
    })), { status: 400 });
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('dni wolne wyłączają daty z osi, zachowują czas produkcji i pokazują kolizje', () => withNormalMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    const example = db.prepare("SELECT * FROM test_plan_blocks WHERE title='Przykład produkcji'").get();
    const vacationDay = Plan.plusDays(example.forecast_start, 1);
    const addBeforeExisting = Plan.handle(context('POST', `${ROOT}/dni-wolne`, {
      kind: 'vacation', label: 'Urlop zakładu', start_date: vacationDay, end_date: vacationDay, return_week: example.forecast_start,
    }));
    assert.match(addBeforeExisting.message, /Czas produkcji kafelków pozostał bez zmian/);
    const updated = db.prepare("SELECT forecast_end,duration_days FROM test_plan_blocks WHERE title='Przykład produkcji'").get();
    assert.equal(updated.duration_days, 3);
    assert.notEqual(updated.forecast_end, example.forecast_end);
    assert.equal(updated.forecast_end, Plan.addWorkingDays(example.forecast_start, example.duration_days, [
      { start_date: vacationDay, end_date: vacationDay },
    ]));

    Plan.handle(context('POST', `${ROOT}/dni-wolne`, {
      kind: 'holiday', label: 'Przerwa świąteczna', start_date: '2026-12-31', end_date: '2027-01-01', return_week: '2026-12-21',
    }));
    const holidayPage = context('GET', ROOT, {}, `?widok=harmonogram&od=${example.forecast_start}`);
    Plan.handle(holidayPage);
    assert.match(holidayPage.output.body, /Dni wolne i soboty robocze · dni wolne: 2 · soboty: 0/);
    assert.match(holidayPage.output.body, /Plan obejmuje wyłączone dni/);
    const vacationHeader = new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${vacationDay}T12:00:00Z`));
    assert.doesNotMatch(holidayPage.output.body, new RegExp(`data-plan-date="${vacationDay}"`));

    assert.throws(() => Plan.handle(context('POST', `${ROOT}/sobota-robocza`, {
      day: '2027-01-01', label: 'Nieprawidłowy dzień', return_week: '2026-12-28',
    })), { status: 400 });
    const enabled = Plan.handle(context('POST', `${ROOT}/sobota-robocza`, {
      day: '2027-01-02', label: 'Odrabianie postoju', return_week: '2026-12-28',
    }));
    assert.match(enabled.message, /Włączono sobotę/);
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/sobota-robocza`, {
      day: '2027-01-02', label: 'Drugi wpis', return_week: '2026-12-28',
    })), { status: 409 });

    Plan.handle(context('POST', `${ROOT}/kolejka`, { title: 'Artykuł na osiem dni', duration_days: '8', queue_type: 'dziewiarska' }));
    const queued = db.prepare('SELECT * FROM test_plan_queue WHERE title=?').get('Artykuł na osiem dni');
    Plan.handle(context('POST', `${ROOT}/kolejka/${queued.id}/przypisz`, { machine: 'M1', forecast_start: '2026-12-28' }));
    const scheduled = db.prepare('SELECT * FROM test_plan_blocks WHERE title=?').get('Artykuł na osiem dni');
    const activeDaysOff = db.prepare('SELECT start_date,end_date FROM test_plan_days_off WHERE archived_at IS NULL').all();
    const activeSaturdays = db.prepare('SELECT day FROM test_plan_workday_overrides WHERE archived_at IS NULL').all();
    assert.equal(scheduled.forecast_end, Plan.addWorkingDays('2026-12-28', 8, activeDaysOff, activeSaturdays));
    assert.ok(scheduled.forecast_end < Plan.addWorkingDays('2026-12-28', 8, activeDaysOff), 'enabled Saturday must shorten the schedule by one working day');
    assert.equal(Plan.workingDaysInclusive(scheduled.forecast_start, scheduled.forecast_end, activeDaysOff, activeSaturdays), 8);

    const plannedWeek = context('GET', ROOT, {}, '?widok=harmonogram&od=2026-12-28');
    Plan.handle(plannedWeek);
    assert.doesNotMatch(plannedWeek.output.body, /data-plan-date="2026-12-31"/);
    assert.doesNotMatch(plannedWeek.output.body, /data-plan-date="2027-01-01"/);
    assert.match(plannedWeek.output.body, /data-plan-date="2027-01-02"/);
    assert.doesNotMatch(plannedWeek.output.body, /niedz\.,/);
    const plannedCard = [...plannedWeek.output.body.matchAll(/<td colspan="(\d+)"[^>]*><a class="tp-block[^>]*>[\s\S]*?<\/a><\/td>/g)]
      .find(([cell]) => cell.includes('<strong>Artykuł na osiem dni'));
    assert.ok(plannedCard, 'planned queue entry should render as a calendar card');
    const cardWorkingDays = Plan.workingDaysInclusive(scheduled.forecast_start, scheduled.forecast_end, activeDaysOff, activeSaturdays);
    const cardWorkingDaysWithoutSaturday = Plan.workingDaysInclusive(scheduled.forecast_start, scheduled.forecast_end, activeDaysOff);
    assert.equal(cardWorkingDays, cardWorkingDaysWithoutSaturday + 1, 'the enabled Saturday should add a column to the card');
    assert.equal(Number(plannedCard[1]), cardWorkingDays, 'the calendar card should span every working date across the full production horizon');
    const activeSaturday = db.prepare("SELECT id FROM test_plan_workday_overrides WHERE day='2027-01-02' AND archived_at IS NULL").get();
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/sobota-robocza/${activeSaturday.id}/usun`, { return_week: '2026-12-28', confirm_delete: '1' })), { status: 409 });
    const vacation = db.prepare("SELECT id FROM test_plan_days_off WHERE label='Urlop zakładu'").get();
    const removed = Plan.handle(context('POST', `${ROOT}/dni-wolne/${vacation.id}/usun`, { return_week: '2026-12-21', confirm_delete: '1' }));
    assert.match(removed.message, /Usunięto wpis/);
    assert.equal(db.prepare("SELECT archived_at FROM test_plan_days_off WHERE id=?").get(vacation.id).archived_at, '2026-12-23T12:00:00Z');
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('zamówienie pokryte ze stanu nie wymaga planowania produkcji, a WZ liczy dokładnie przypisane sztuki', () => withTestMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    const article = db.prepare("SELECT id,symbol FROM articles WHERE symbol LIKE 'PILOT · SUROWCOWA PA44'").get();
    const orders = db.prepare('SELECT * FROM test_plan_orders ORDER BY quantity').all();
    const full = orders.find(order => order.quantity === 12);
    const shortage = orders.find(order => order.quantity === 42);
    assert.equal(Plan.orderCoverage(db, full).available, 32);
    assert.equal(Plan.orderCoverage(db, full).shortfall, 0);
    assert.equal(Plan.orderCoverage(db, full).status, 'ready');
    assert.equal(Plan.orderCoverage(db, shortage).shortfall, 10);
    assert.equal(db.prepare('SELECT count(*) n FROM test_plan_blocks WHERE machine=?').get('M6').n, 2);

    db.prepare("INSERT INTO shipments(shipment_year,sequence,status,shipment_date,created_at,created_by) VALUES(2026,1,'draft','2026-12-23','2026-12-23T12:00:00Z',1)").run();
    const shipmentId = Number(db.prepare('SELECT id FROM shipments WHERE shipment_year=2026 AND sequence=1').get().id);
    const itemId = Number(db.prepare('INSERT INTO shipment_articles(shipment_id,article_id,sequence) VALUES(?,?,1)').run(shipmentId, article.id).lastInsertRowid);
    const bales = db.prepare("SELECT local_id FROM production_bales WHERE article_id=? ORDER BY local_id LIMIT 3").all(article.id);
    const addBale = db.prepare('INSERT INTO shipment_bales(shipment_article_id,bale_local_id,added_at) VALUES(?,?,?)');
    for (const bale of bales) addBale.run(itemId, bale.local_id, '2026-12-23T12:00:00Z');

    Plan.handle(context('POST', `${ROOT}/zamowienia/${shortage.id}/wz`, { shipment_article_id: String(itemId) }));
    let updated = db.prepare('SELECT * FROM test_plan_orders WHERE id=?').get(shortage.id);
    let coverage = Plan.orderCoverage(db, updated);
    assert.equal(coverage.inPreparation, 3);
    assert.equal(coverage.available, 29);
    assert.equal(coverage.shortfall, 10);
    assert.equal(coverage.status, 'short');
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/zamowienia/${full.id}/wz`, { shipment_article_id: String(itemId) })), { status: 409 });

    db.prepare("UPDATE shipments SET status='closed',closed_at='2026-12-23T13:00:00Z',closed_by=1 WHERE id=?").run(shipmentId);
    coverage = Plan.orderCoverage(db, updated);
    assert.equal(coverage.fulfilled, 3);
    assert.equal(coverage.inPreparation, 0);
    assert.equal(coverage.available, 29);
    assert.equal(coverage.shortfall, 10);
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('ilości niepewne i artykuł WZ inny niż zamówienie wymagają sprawdzenia', () => withTestMode(() => {
  const { db, context } = fixture({ demo: true });
  try {
    const created = db.prepare("INSERT INTO articles(project_id,symbol,symbol_key,created_at,updated_at) VALUES(NULL,'PILOT · INNY ARTYKUŁ','PILOTINNYARTYKUL','2026-12-23','2026-12-23')").run();
    const otherId = Number(created.lastInsertRowid);
    const otherOrderId = Number(db.prepare(`INSERT INTO test_plan_orders(article_id,symbol,quantity,unit,client,priority,requested_at,created_by,updated_by,created_at,updated_at)
      VALUES(?, 'PILOT · INNY ARTYKUŁ', 1, 'kg', 'Test', 'Średni', '2026-12-23', 1, 1, '2026-12-23T12:00:00Z','2026-12-23T12:00:00Z')`).run(otherId).lastInsertRowid);
    const unknown = Plan.orderCoverage(db, db.prepare('SELECT * FROM test_plan_orders WHERE id=?').get(otherOrderId));
    assert.equal(unknown.available, null);
    assert.equal(unknown.status, 'unknown');

    const shipment = db.prepare("INSERT INTO shipments(shipment_year,sequence,status,shipment_date,created_at,created_by) VALUES(2026,2,'draft','2026-12-23','2026-12-23T12:00:00Z',1)").run();
    const shipmentId = Number(shipment.lastInsertRowid);
    const article = db.prepare("SELECT id FROM articles WHERE symbol LIKE 'PILOT · SUROWCOWA PA44'").get();
    const itemId = Number(db.prepare('INSERT INTO shipment_articles(shipment_id,article_id,sequence) VALUES(?,?,1)').run(shipmentId, article.id).lastInsertRowid);
    const bale = db.prepare('SELECT local_id FROM production_bales WHERE article_id=? LIMIT 1').get(article.id);
    db.prepare('INSERT INTO shipment_bales(shipment_article_id,bale_local_id,added_at) VALUES(?,?,?)').run(itemId, bale.local_id, '2026-12-23T12:00:00Z');
    assert.throws(() => Plan.handle(context('POST', `${ROOT}/zamowienia/${otherOrderId}/wz`, { shipment_article_id: String(itemId) })), { status: 409 });
  } finally { Views.setNavigationDb(null); db.close(); }
}));

test('pakiet aktualizacji zawiera zasoby modułu TEST', () => {
  const releaseBuilder = fs.readFileSync(path.join(__dirname, '..', 'tools', 'build-release.js'), 'utf8');
  const clientScript = fs.readFileSync(path.join(__dirname, '..', 'static', 'test-production-plan.js'), 'utf8');
  for (const file of ['static/test-production-plan.css', 'static/test-production-plan.js']) {
    assert.ok(releaseBuilder.includes(`'${file}'`), `${file} must be included in the release package`);
  }
  assert.match(clientScript, /source: 'block'/);
  assert.match(clientScript, /bloki\/\$\{encodeURIComponent\(payload\.id\)\}\/przesun/);
});
