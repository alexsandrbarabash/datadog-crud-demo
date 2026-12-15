const { test } = require('node:test');
const assert = require('node:assert/strict');
const dashboard = require('../datadog/dashboard.json');
const { syncDashboard, validateDashboard } = require('../scripts/deploy-dashboard');

const repository = 'example/demo';
const marker = `[managed-by:github-actions ${repository}/datadog/dashboard.json]`;
const credentials = { apiKey: 'api-key-test', appKey: 'app-key-test', repository };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

test('Dashboard counts GET, POST and all completed requests, including server errors', () => {
  validateDashboard(dashboard);
  assert.equal(dashboard.widgets.length, 3);
  const filters = dashboard.widgets.map(widget => widget.definition.requests[0].queries[0]);
  assert.deepEqual(filters.map(query => query.search.query.match(/@req.method:(\S+)/)[1]), ['GET', 'POST', '*']);
  for (const query of filters) {
    assert.equal(query.data_source, 'logs');
    assert.equal(query.compute.aggregation, 'count');
    assert.match(query.search.query, /service:crud-demo-backend/);
    assert.match(query.search.query, /"request completed" OR "request errored"/);
    assert.deepEqual(query.group_by, []);
  }
});

test('First deployment creates one dashboard; rerun updates the same ID even after a title change', async () => {
  const saved = [];
  const writes = [];
  const fetchImpl = async (url, options) => {
    assert.match(url, /^https:\/\/api.datadoghq.eu\/api\/v1\/dashboard/);
    assert.equal(options.headers['DD-API-KEY'], credentials.apiKey);
    assert.equal(options.headers['DD-APPLICATION-KEY'], credentials.appKey);
    assert.equal(options.redirect, 'error');
    if (options.method === 'GET') return json({ dashboards: saved });
    const payload = JSON.parse(options.body);
    writes.push({ url, method: options.method, payload });
    saved[0] = { ...payload, id: 'abc-def-123' };
    return json(saved[0]);
  };
  const first = await syncDashboard({ ...credentials, dashboard, fetchImpl });
  const second = await syncDashboard({ ...credentials, dashboard: { ...dashboard, title: 'Renamed dashboard' }, fetchImpl });
  assert.equal(first.action, 'Created');
  assert.equal(second.action, 'Updated');
  assert.equal(second.id, first.id);
  assert.equal(second.url, 'https://app.datadoghq.eu/dashboard/abc-def-123');
  assert.deepEqual(writes.map(write => write.method), ['POST', 'PUT']);
  assert.ok(writes[1].url.endsWith('/abc-def-123'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].title, 'Renamed dashboard');
});

test('Same title without a management marker is left alone', async () => {
  let method;
  const fetchImpl = async (_url, options) => {
    if (options.method === 'GET') return json({ dashboards: [{ title: dashboard.title, id: 'manual-123', description: 'Created manually' }] });
    method = options.method;
    return json({ id: 'new-123' });
  };
  await syncDashboard({ ...credentials, dashboard, fetchImpl });
  assert.equal(method, 'POST');
});

test('Pagination finds the managed dashboard after the first 100 results', async () => {
  const urls = [];
  const fetchImpl = async (url, options) => {
    urls.push(url);
    if (options.method === 'PUT') return json({ id: 'managed-123' });
    if (url.endsWith('start=0')) return json({ dashboards: Array.from({ length: 100 }, (_, i) => ({ id: `other-${i}`, description: 'Unrelated' })) });
    return json({ dashboards: [{ id: 'managed-123', description: `Human description\n\n${marker}` }] });
  };
  const result = await syncDashboard({ ...credentials, dashboard, fetchImpl });
  assert.equal(result.action, 'Updated');
  assert.equal(urls.length, 3);
  assert.ok(urls[1].endsWith('start=100'));
});

test('Duplicate management markers fail before any dashboard is changed', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return json({ dashboards: [{ id: 'a', description: marker }, { id: 'b', description: marker }] }); };
  await assert.rejects(syncDashboard({ ...credentials, dashboard, fetchImpl }), /Multiple dashboards/);
  assert.equal(calls, 1);
});

test('Read failures never fall back to creating a duplicate, and credentials are redacted from errors', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return json({ errors: [`Denied ${credentials.apiKey} ${credentials.appKey}`] }, 403); };
  await assert.rejects(syncDashboard({ ...credentials, dashboard, fetchImpl }), error => {
    assert.match(error.message, /HTTP 403/);
    assert.ok(!error.message.includes(credentials.apiKey) && !error.message.includes(credentials.appKey));
    return true;
  });
  assert.equal(calls, 1);
});

test('Unconfirmed POST result is not retried automatically', async () => {
  let writes = 0;
  const fetchImpl = async (_url, options) => {
    if (options.method === 'GET') return json({ dashboards: [] });
    writes++; throw new Error('Connection closed');
  };
  await assert.rejects(syncDashboard({ ...credentials, dashboard, fetchImpl }), /result could be confirmed/);
  assert.equal(writes, 1);
});

test('Missing keys, invalid sites and malformed definitions fail without making network requests', async () => {
  const fetchImpl = () => { throw new Error('Must not call network'); };
  await assert.rejects(syncDashboard({ dashboard, fetchImpl }), /DD_API_KEY and DD_APP_KEY/);
  await assert.rejects(syncDashboard({ ...credentials, dashboard, site: 'example.com', fetchImpl }), /DD_SITE/);
  await assert.rejects(syncDashboard({ ...credentials, dashboard: { widgets: [] }, fetchImpl }), /title/);
});
