'use strict';
// Unit/integration tests that run without AWS or MySQL: the DB pool is replaced by a fake.
const test = require('node:test');
const assert = require('node:assert');
const request = require('supertest');

process.env.API_KEY = 'test-key-123';
const db = require('../src/db');
const { createApp } = require('../src/app');
const { validateTask } = require('../src/validation');

// Tiny in-memory fake that understands the handful of queries the app runs.
function fakePool() {
  const rows = [];
  let nextId = 1;
  return {
    rows,
    async query(sql, params = []) {
      if (sql.startsWith('SELECT 1')) return [[{ 1: 1 }]];
      if (sql.startsWith('INSERT INTO tasks')) {
        const [title, description, status, priority, due_date] = params;
        rows.push({ id: nextId, title, description, status, priority, due_date, attachment_key: null, attachment_name: null, has_attachment: 0 });
        return [{ insertId: nextId++ }];
      }
      if (sql.startsWith('SELECT') && sql.includes('FROM tasks WHERE id = ?')) return [rows.filter((r) => r.id === params[0]).map((r) => ({ ...r }))];
      if (sql.startsWith('UPDATE tasks SET')) {
        const id = params[params.length - 1];
        const row = rows.find((r) => r.id === id);
        if (!row) return [{ affectedRows: 0 }];
        const fields = sql.match(/SET (.*) WHERE/)[1].split(', ').map((f) => f.split(' = ')[0]);
        fields.forEach((f, i) => { row[f] = params[i]; });
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('DELETE FROM tasks')) {
        const i = rows.findIndex((r) => r.id === params[0]);
        if (i >= 0) rows.splice(i, 1);
        return [{ affectedRows: i >= 0 ? 1 : 0 }];
      }
      if (sql.includes('GROUP BY status')) {
        const counts = {};
        rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
        return [Object.entries(counts).map(([status, total]) => ({ status, total }))];
      }
      if (sql.includes('FROM tasks')) return [[...rows].reverse()];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };
}

const KEY = { 'x-api-key': 'test-key-123' };
let app;
test.beforeEach(() => { db.setPool(fakePool()); app = createApp(); });

test('GET /health reports ok when DB answers', async () => {
  const res = await request(app).get('/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.database, 'up');
});

test('GET /health returns 503 when DB is down', async () => {
  db.setPool({ query: async () => { const e = new Error('down'); e.code = 'ECONNREFUSED'; throw e; } });
  const res = await request(app).get('/health');
  assert.equal(res.status, 503);
});

test('full CRUD flow', async () => {
  const created = await request(app).post('/api/tasks').set(KEY).send({ title: 'Write README', priority: 'high' });
  assert.equal(created.status, 201);
  assert.equal(created.body.title, 'Write README');
  assert.equal(created.body.attachment_key, undefined, 'internal S3 key must not leak');

  const list = await request(app).get('/api/tasks');
  assert.equal(list.body.count, 1);

  const updated = await request(app).put(`/api/tasks/${created.body.id}`).set(KEY).send({ status: 'done' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.status, 'done');

  const stats = await request(app).get('/api/tasks/stats');
  assert.deepEqual(stats.body, { todo: 0, in_progress: 0, done: 1, total: 1 });

  const del = await request(app).delete(`/api/tasks/${created.body.id}`).set(KEY);
  assert.equal(del.status, 204);
  const gone = await request(app).get(`/api/tasks/${created.body.id}`);
  assert.equal(gone.status, 404);
});

test('writes without or with a wrong API key are rejected (401)', async () => {
  assert.equal((await request(app).post('/api/tasks').send({ title: 'x' })).status, 401);
  assert.equal((await request(app).post('/api/tasks').set('x-api-key', 'wrong').send({ title: 'x' })).status, 401);
  assert.equal((await request(app).delete('/api/tasks/1')).status, 401);
});

test('invalid input is rejected with 400', async () => {
  assert.equal((await request(app).post('/api/tasks').set(KEY).send({})).status, 400);
  assert.equal((await request(app).post('/api/tasks').set(KEY).send({ title: 'a', status: 'bogus' })).status, 400);
  assert.equal((await request(app).get('/api/tasks/abc')).status, 400);
  const bad = await request(app).post('/api/tasks').set(KEY).set('Content-Type', 'application/json').send('{bad json');
  assert.equal(bad.status, 400);
});

test('SQL-injection-looking input is stored as plain text', async () => {
  const evil = "x'); DROP TABLE tasks; --";
  const res = await request(app).post('/api/tasks').set(KEY).send({ title: evil });
  assert.equal(res.status, 201);
  assert.equal(res.body.title, evil);
});

test('unknown API routes return JSON 404 and security headers are set', async () => {
  const res = await request(app).get('/api/nope');
  assert.equal(res.status, 404);
  assert.equal(res.headers['x-powered-by'], undefined);
  assert.ok(res.headers['x-content-type-options']);
});

test('validator handles partial updates', () => {
  assert.deepEqual(validateTask({ status: 'done' }, { partial: true }).errors, []);
  assert.ok(validateTask({}, { partial: true }).errors.length > 0);
  assert.ok(validateTask({ title: 'a', due_date: '2026-13-45' }).errors.length > 0);
});
