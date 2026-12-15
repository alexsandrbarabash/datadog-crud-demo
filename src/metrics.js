const StatsD = require('hot-shots');

function createMetrics({ enabled = false, host = '127.0.0.1', port = 8125, env = 'local' } = {}) {
  if (!/^[a-z][a-z0-9_-]{0,31}$/.test(env)) throw new Error('DD_ENV must use lowercase letters, numbers, _ or -');
  const client = new StatsD({
    host,
    port,
    mock: !enabled,
    prefix: 'crud_demo.',
    // Keep this demo's identity even when the host already has DD_SERVICE / DD_TAGS.
    includeDataDogTags: false,
    includeDatadogTelemetry: false,
    globalTags: { service: 'crud-demo', env },
    // A broken metrics connection must not turn working CRUD requests into 500s.
    errorHandler: error => console.error('DogStatsD delivery error:', error.message)
  });
  return {
    middleware(req, res, next) {
      const start = process.hrtime.bigint();
      res.once('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const method = ['GET', 'POST', 'PATCH', 'DELETE', 'PUT', 'OPTIONS', 'HEAD'].includes(req.method) ? req.method : 'OTHER';
        // Never tag a raw URL, query string, task title or task ID.
        const tags = [
          `method:${method}`,
          `route:${req.route?.path || '/api/unmatched'}`,
          `status_class:${Math.floor(res.statusCode / 100)}xx`
        ];
        client.increment('http.requests', 1, tags);
        // Explicit zeroes prevent an absent numerator from hiding a healthy error rate.
        client.increment('http.server_errors', res.statusCode >= 500 ? 1 : 0, tags);
        client.distribution('http.duration_ms', durationMs, tags);
      });
      next();
    },
    close: () => new Promise((resolve, reject) => client.close(error => error ? reject(error) : resolve()))
  };
}

module.exports = { createMetrics };
