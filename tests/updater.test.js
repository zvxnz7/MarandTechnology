'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { checkHealth, applyFileChanges, restoreFileChanges, retryWindowsLock } = require('../administracja/updater');

test('aktualizacja plików i cofnięcie bez zmiany nazwy katalogu', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'marand-update-test-'));
  const program = path.join(root, 'program'), stage = path.join(root, 'stage'), backup = path.join(root, 'backup');
  try {
    for (const dir of [program,stage,backup]) await fs.mkdir(dir);
    for (const dir of [program,backup]) {
      await fs.writeFile(path.join(dir,'server.js'),'old');
      await fs.writeFile(path.join(dir,'obsolete.js'),'old');
      await fs.writeFile(path.join(dir,'release.json'),'old manifest');
      await fs.writeFile(path.join(dir,'local.txt'),'keep');
    }
    await fs.writeFile(path.join(stage,'server.js'),'new');
    await fs.writeFile(path.join(stage,'new.js'),'new file');
    await fs.writeFile(path.join(stage,'release.json'),'new manifest');
    const journal = [];
    await applyFileChanges(stage,program,{files:{'server.js':'','obsolete.js':''}},
      {files:{'server.js':'','new.js':''}},journal);
    assert.equal(await fs.readFile(path.join(program,'server.js'),'utf8'),'new');
    await assert.rejects(fs.access(path.join(program,'obsolete.js')));
    assert.equal(await fs.readFile(path.join(program,'local.txt'),'utf8'),'keep');
    await restoreFileChanges(program,backup,journal);
    assert.equal(await fs.readFile(path.join(program,'server.js'),'utf8'),'old');
    assert.equal(await fs.readFile(path.join(program,'obsolete.js'),'utf8'),'old');
    await assert.rejects(fs.access(path.join(program,'new.js')));
    assert.equal(await fs.readFile(path.join(program,'release.json'),'utf8'),'old manifest');
    await assert.rejects(applyFileChanges(stage,program,{files:{}},{files:{'../escape':''}},[]), /Nieprawidłowa/);
  } finally { await fs.rm(root,{recursive:true,force:true}); }
});

test('ponawia operację po chwilowej blokadzie Windows', async () => {
  let attempts = 0;
  const result = await retryWindowsLock(async () => {
    if (++attempts === 1) throw Object.assign(new Error('locked'),{code:'EPERM'});
    return 'ok';
  });
  assert.equal(result,'ok');
  assert.equal(attempts,2);
});

test('przykładowa konfiguracja wskazuje zadanie Windows', () => {
  const config = require('../administracja/konfiguracja.przyklad.json');
  assert.equal(config.service_type, 'scheduled-task');
  assert.equal(config.service_name, 'MarandTechnologia');
});

test('kontrola uruchomienia podaje ostatni błąd /healthz', async () => {
  let clock=0;
  await assert.rejects(
    checkHealth({health_url:'http://127.0.0.1:8765/healthz',data_dir:'C:\\Marand\\Technologia\\dane'},'0.4.55',{
      timeoutMs:2,
      now:()=>clock++,
      sleep:async()=>{},
      fetchImpl:async()=>({
        status:503,
        ok:false,
        text:async()=>JSON.stringify({ok:false,error:'Database health check failed.'}),
      }),
    }),
    /Nowa wersja 0\.4\.55 nie przeszła kontroli uruchomienia\. Lokalne \/healthz zwraca HTTP 503 lub status niezdrowy: Database health check failed\./,
  );
});
