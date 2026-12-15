const { openDatabase } = require('./db');
const { createMetrics } = require('./metrics');
const { createApp } = require('./app');

const db = openDatabase(process.env.DATABASE_PATH);
const metrics = createMetrics({
  enabled: process.env.METRICS_ENABLED === 'true',
  host: process.env.DD_AGENT_HOST || '127.0.0.1',
  port: Number(process.env.DD_DOGSTATSD_PORT || 8125),
  env: process.env.DD_ENV || 'local'
});
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);
const app = createApp({ db, metrics, demoMode: process.env.DEMO_MODE === 'true' });
const server = app.listen(port, host, () => console.log(`Tasks: http://${host}:${port} | Datadog metrics: ${process.env.METRICS_ENABLED === 'true' ? 'enabled' : 'disabled'}`));

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10000).unref();
  server.close(async () => {
    try { await metrics.close(); db.close(); clearTimeout(deadline); }
    catch (error) { console.error(error); process.exitCode = 1; }
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
