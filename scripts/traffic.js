// No external load-testing tool required. These requests only read the tasks table.
const { setTimeout: delay } = require('node:timers/promises');
const mode = process.argv[2] || 'normal';
const seconds = Number(process.argv[3] || 60);
const base = process.env.BASE_URL || 'http://127.0.0.1:3000';
if (!['normal', 'slow', 'errors'].includes(mode) || !Number.isFinite(seconds) || seconds <= 0 || seconds > 3600) {
  console.error('Usage: npm run traffic -- normal|slow|errors [seconds: 1..3600]');
  process.exit(1);
}
const headers = mode === 'slow' ? { 'x-demo-delay-ms': '1200' } : mode === 'errors' ? { 'x-demo-fail': 'true' } : {};
const until = Date.now() + seconds * 1000;
const statuses = {};
let failed = 0;
console.log(`Sending ${mode} GET requests to ${base}/api/tasks for ${seconds}s (5 workers)`);
async function worker() {
  while (Date.now() < until) {
    try {
      const response = await fetch(`${base}/api/tasks`, { headers, signal: AbortSignal.timeout(5000) });
      await response.arrayBuffer();
      statuses[response.status] = (statuses[response.status] || 0) + 1;
    } catch (error) { failed++; console.error(error.message); }
    await delay(200);
  }
}
Promise.all(Array.from({ length: 5 }, worker)).then(() => {
  console.log({ statuses, networkErrors: failed });
  if (failed) process.exitCode = 1;
  if (mode === 'errors' && !statuses[500]) { console.error('Expected HTTP 500; enable DEMO_MODE=true and restart the app.'); process.exitCode = 1; }
});
