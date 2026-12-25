'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const AI = require('../modules/marand-ai');

test('AI sends the current question once and reports API authorization errors', async () => {
  const db = new DatabaseSync(':memory:');
  const oldKey = process.env.OPENAI_API_KEY;
  const oldFetch = global.fetch;
  try {
    db.exec('CREATE TABLE users(id INTEGER PRIMARY KEY); INSERT INTO users VALUES(1);');
    AI.init(db);
    db.prepare('INSERT INTO ai_threads(id,user_id,title,updated_at) VALUES(1,1,?,?)').run('Test','now');
    db.prepare('INSERT INTO ai_messages(thread_id,role,content,created_at) VALUES(1,?,?,?)').run('user','Pytanie testowe','now');
    process.env.OPENAI_API_KEY = 'test-key';
    global.fetch = async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'gpt-6-luna');
      assert.equal(body.input.length, 1);
      assert.match(body.input[0].content[0].text, /Pytanie testowe/);
      return new Response(JSON.stringify({output:[{content:[{type:'output_text',text:'Odpowiedź'}]}]}));
    };
    assert.equal(await AI.answer(db,1,'Pytanie testowe',null,false), 'Odpowiedź');
    global.fetch = async () => new Response('{}', {status:401});
    await assert.rejects(AI.answer(db,1,'Pytanie testowe',null,false), /HTTP 401.*klucz/);
    delete process.env.OPENAI_API_KEY;
    await assert.rejects(AI.answer(db,1,'Pytanie testowe',null,false), /OPENAI_API_KEY/);
  } finally {
    global.fetch = oldFetch;
    if (oldKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = oldKey;
    db.close();
  }
});
