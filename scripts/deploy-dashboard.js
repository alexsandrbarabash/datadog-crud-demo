// Built-in Node.js APIs only: no npm install or Terraform state required.
const { readFileSync, appendFileSync } = require('node:fs');
const path = require('node:path');

const dashboardPath = 'datadog/dashboard.json';
const sites = new Set([
  'datadoghq.eu', 'datadoghq.com', 'us3.datadoghq.com', 'us5.datadoghq.com',
  'ap1.datadoghq.com', 'ap2.datadoghq.com', 'uk1.datadoghq.com',
  'ddog-gov.com', 'us2.ddog-gov.com'
]);

function validateDashboard(dashboard) {
  if (!dashboard || typeof dashboard.title !== 'string' || !dashboard.title.trim()) {
    throw new Error('Dashboard must have a non-empty title');
  }
  if (!['ordered', 'free'].includes(dashboard.layout_type) || !Array.isArray(dashboard.widgets) || !dashboard.widgets.length) {
    throw new Error('Dashboard must have a layout_type and at least one widget');
  }
  if (dashboard.description !== undefined && typeof dashboard.description !== 'string') {
    throw new Error('Dashboard description must be a string');
  }
  for (const widget of dashboard.widgets) {
    const definition = widget?.definition;
    if (!definition || typeof definition.type !== 'string' || !definition.type) {
      throw new Error('Each widget must have a definition.type');
    }
    if (definition.type === 'query_value') {
      if (!Array.isArray(definition.requests) || !definition.requests.length) throw new Error('Query Value requires a request');
      for (const request of definition.requests) {
        if (request.response_format !== 'scalar' || !Array.isArray(request.queries) || !request.queries.length) {
          throw new Error('Query Value requires scalar queries');
        }
        for (const query of request.queries) {
          if (query.data_source === 'logs' && (!query.search?.query || !query.compute?.aggregation)) {
            throw new Error('Log queries require a search query and compute aggregation');
          }
        }
      }
    }
  }
  return dashboard;
}

async function syncDashboard({ dashboard, apiKey, appKey, site = 'datadoghq.eu', repository = 'alexsandrbarabash/datadog-crud-demo', fetchImpl = fetch }) {
  validateDashboard(dashboard);
  if (!sites.has(site)) throw new Error('DD_SITE must be a Datadog site domain, for example datadoghq.eu');
  if (!apiKey?.trim() || !appKey?.trim()) throw new Error('Set GitHub Actions secrets DD_API_KEY and DD_APP_KEY (application key) before deploying');
  if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(repository)) throw new Error('GITHUB_REPOSITORY must be owner/repo');

  // This stable identity survives title changes and avoids a separate state store.
  const marker = `[managed-by:github-actions ${repository}/${dashboardPath}]`;
  const payload = { ...dashboard, description: `${dashboard.description || ''}\n\n${marker}`.trim() };
  const headers = { Accept: 'application/json', 'Content-Type': 'application/json', 'DD-API-KEY': apiKey, 'DD-APPLICATION-KEY': appKey };

  async function request(method, route, body) {
    let response;
    try {
      response = await fetchImpl(`https://api.${site}/api/v1/dashboard${route}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error', signal: AbortSignal.timeout(20000)
      });
    } catch {
      // Do not automatically retry POST: its outcome may be unknown after a timeout.
      throw new Error(`Datadog ${method} failed before its result could be confirmed. Check Datadog before rerunning; the next run searches for the managed dashboard again.`);
    }
    if (!response.ok) {
      let detail = '';
      try { detail = JSON.stringify((await response.json()).errors || ''); } catch { /* Status remains useful for non-JSON errors. */ }
      detail = detail.replaceAll(apiKey, '[redacted]').replaceAll(appKey, '[redacted]').slice(0, 1500);
      throw new Error(`Datadog ${method} returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`);
    }
    return response.json();
  }

  const matches = [];
  for (let start = 0; ; start += 100) {
    const page = await request('GET', `?count=100&start=${start}`);
    if (!Array.isArray(page.dashboards)) throw new Error('Datadog returned an invalid dashboard list; no changes made');
    matches.push(...page.dashboards.filter(item => item.description?.split('\n').includes(marker)));
    if (page.dashboards.length < 100) break;
  }
  if (matches.length > 1) throw new Error('Multiple dashboards have this management marker. Resolve the duplicate markers in Datadog before deploying.');
  const existing = matches[0];
  if (existing && !/^[a-zA-Z0-9-]+$/.test(existing.id)) throw new Error('Datadog returned an invalid dashboard ID');
  const result = await request(existing ? 'PUT' : 'POST', existing ? `/${existing.id}` : '', payload);
  if (typeof result.id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(result.id)) throw new Error('Datadog did not return a dashboard ID. Check Datadog before rerunning.');
  const appHost = ['datadoghq.eu', 'datadoghq.com', 'ddog-gov.com'].includes(site) ? `app.${site}` : site;
  return { action: existing ? 'Updated' : 'Created', id: result.id, url: `https://${appHost}/dashboard/${result.id}` };
}

async function main() {
  if (process.argv.slice(2).some(arg => arg !== '--check')) throw new Error('Usage: node scripts/deploy-dashboard.js [--check]');
  const dashboard = validateDashboard(JSON.parse(readFileSync(path.join(__dirname, '..', dashboardPath), 'utf8')));
  if (process.argv.includes('--check')) {
    console.log(`Dashboard JSON valid: ${dashboard.title} (${dashboard.widgets.length} widgets). Datadog validates the full schema on deployment.`);
    return;
  }
  const result = await syncDashboard({ dashboard, apiKey: process.env.DD_API_KEY, appKey: process.env.DD_APP_KEY, site: process.env.DD_SITE || 'datadoghq.eu', repository: process.env.GITHUB_REPOSITORY });
  console.log(`${result.action} dashboard: ${result.url}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${result.action} Datadog dashboard: ${result.url}\n`);
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { syncDashboard, validateDashboard };
