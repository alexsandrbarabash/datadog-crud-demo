const { test } = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { once } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { openDatabase } = require('../src/db');
const { createMetrics } = require('../src/metrics');
const { createApp } = require('../src/app');

async function fixture(t, { demoMode = true } = {}) {
  const udp = dgram.createSocket('udp4');
  const packets = [];
  udp.on('message', data => packets.push(...data.toString().trim().split('\n')));
  udp.bind(0, '127.0.0.1');
  await once(udp, 'listening');
  const db = openDatabase(':memory:');
  const metrics = createMetrics({ enabled: true, port: udp.address().port });
  const app = createApp({ db, metrics, demoMode });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await metrics.close();
    db.close();
    udp.close();
  });
  return {
    packets,
    async request(path, { method = 'GET', body, rawBody, headers = {} } = {}) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
        method,
        headers: { ...headers, ...(body === undefined && rawBody === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body))
      });
      const text = await response.text();
      return { status: response.status, data: text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text, headers: response.headers };
    }
  };
}

async function waitFor(predicate) {
  const until = Date.now() + 2000;
  while (!predicate() && Date.now() < until) await delay(10);
  assert.ok(predicate(), 'Expected UDP metrics were not delivered');
}

test('Full CRUD over HTTP: create, list, read, update, delete, then 404', async t => {
  const { request } = await fixture(t);
  assert.deepEqual((await request('/api/tasks')).data, []);
  const created = await request('/api/tasks', { method: 'POST', body: { title: '  Learn Datadog  ' } });
  assert.equal(created.status, 201);
  assert.equal(created.headers.get('location'), `/api/tasks/${created.data.id}`);
  assert.equal(created.data.title, 'Learn Datadog');
  assert.equal(created.data.completed, false);
  assert.equal((await request('/api/tasks')).data.length, 1);
  assert.equal((await request(`/api/tasks/${created.data.id}`)).data.title, 'Learn Datadog');
  const updated = await request(`/api/tasks/${created.data.id}`, { method: 'PATCH', body: { title: 'Dashboard ready', completed: true } });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.title, 'Dashboard ready');
  assert.equal(updated.data.completed, true);
  const titleOnly = await request(`/api/tasks/${created.data.id}`, { method: 'PATCH', body: { title: 'Still completed' } });
  assert.equal(titleOnly.data.completed, true);
  assert.equal((await request(`/api/tasks/${created.data.id}`, { method: 'DELETE' })).status, 204);
  assert.equal((await request(`/api/tasks/${created.data.id}`)).status, 404);
  assert.deepEqual((await request('/api/tasks')).data, []);
});

test('Invalid inputs and missing tasks produce 400 / 404 without corrupting data', async t => {
  const { request } = await fixture(t);
  for (const body of [{ title: ' ' }, { title: 'x'.repeat(201) }, { title: 42 }, { title: 'x', unknown: true }, [], null]) {
    assert.equal((await request('/api/tasks', { method: 'POST', body })).status, 400);
  }
  const created = await request('/api/tasks', { method: 'POST', body: { title: "<script>alert('x')</script>" } });
  const path = `/api/tasks/${created.data.id}`;
  for (const body of [{}, { completed: 'true' }, { completed: 1 }, { title: '' }]) {
    assert.equal((await request(path, { method: 'PATCH', body })).status, 400);
  }
  for (const id of ['-1', '0', '1.5', 'abc', '9007199254740993']) assert.equal((await request(`/api/tasks/${id}`)).status, 400);
  assert.equal((await request('/api/tasks/99999', { method: 'DELETE' })).status, 404);
  assert.equal((await request('/api/tasks/99999', { method: 'PATCH', body: { title: 'x' } })).status, 404);
  assert.equal((await request('/api/tasks')).data.length, 1);
});

test('Malformed and oversized JSON are rejected and do not cause 500 responses', async t => {
  const { request } = await fixture(t);
  assert.equal((await request('/api/tasks', { method: 'POST', rawBody: '{bad' })).status, 400);
  assert.equal((await request('/api/tasks', { method: 'POST', body: { title: 'x'.repeat(20000) } })).status, 413);
});

test('Real DogStatsD UDP packets contain request counts and distribution timings, grouped by route template', async t => {
  const { request, packets } = await fixture(t);
  for (let i = 0; i < 2; i++) await request('/api/tasks', { method: 'POST', body: { title: `task-${i}` } });
  await request('/api/tasks/1?private=query-value');
  await request('/api/tasks/2');
  await waitFor(() => packets.filter(p => p.startsWith('crud_demo.http.duration_ms:')).length === 4);
  const counts = packets.filter(p => p.startsWith('crud_demo.http.requests:'));
  assert.equal(counts.length, 4);
  assert.ok(counts.every(p => p.includes(':1|c|#')));
  const detail = counts.filter(p => p.includes('method:GET'));
  assert.equal(detail.length, 2);
  assert.ok(detail.every(p => p.includes('route:/api/tasks/:id')));
  assert.ok(detail.every(p => p.includes('service:crud-demo') && p.includes('env:local') && p.includes('status_class:2xx')));
  assert.ok(packets.every(p => !p.includes('private') && !p.includes('query-value') && !p.includes('task-')));
  assert.ok(packets.filter(p => p.startsWith('crud_demo.http.duration_ms:')).every(p => /:[0-9.]+\|d\|#/.test(p)));
  assert.ok(packets.some(p => p.startsWith('crud_demo.http.server_errors:0|c')));
});

test('Demo delay is included in server latency and simulated failures increment 5xx count', async t => {
  const { request, packets } = await fixture(t);
  assert.equal((await request('/api/tasks', { headers: { 'x-demo-delay-ms': '70' } })).status, 200);
  assert.equal((await request('/api/tasks', { headers: { 'x-demo-fail': 'true' } })).status, 500);
  await waitFor(() => packets.filter(p => p.startsWith('crud_demo.http.duration_ms:')).length === 2);
  const slow = packets.find(p => p.startsWith('crud_demo.http.duration_ms:') && p.includes('status_class:2xx'));
  assert.ok(Number(slow.split(':')[1].split('|')[0]) >= 60);
  assert.ok(packets.some(p => p.startsWith('crud_demo.http.server_errors:1|c') && p.includes('route:/api/tasks') && p.includes('status_class:5xx')));
});

test('Demo mode off ignores fault-injection headers', async t => {
  const { request } = await fixture(t, { demoMode: false });
  assert.equal((await request('/api/config')).data.demoMode, false);
  assert.equal((await request('/api/tasks', { headers: { 'x-demo-fail': 'true' } })).status, 200);
});

test('Health checks and static assets are excluded; unknown API routes use one bounded tag', async t => {
  const { request, packets } = await fixture(t);
  assert.equal((await request('/health')).status, 200);
  assert.equal((await request('/')).status, 200);
  assert.equal((await request('/style.css')).status, 200);
  await request('/api/private-random-path');
  await waitFor(() => packets.length >= 3);
  assert.equal(packets.filter(p => p.startsWith('crud_demo.http.requests:')).length, 1);
  assert.ok(packets.every(p => p.includes('route:/api/unmatched') && !p.includes('private-random-path')));
});

test('SQLite file keeps tasks after closing and reopening the database', t => {
  const folder = mkdtempSync(join(tmpdir(), 'crud-demo-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const filename = join(folder, 'tasks.sqlite');
  const first = openDatabase(filename);
  const task = first.create('Persistent task');
  first.close();
  const second = openDatabase(filename);
  try { assert.equal(second.find(task.id).title, 'Persistent task'); }
  finally { second.close(); }
});
