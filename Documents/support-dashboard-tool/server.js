require('dotenv').config();
const express = require('express');
const path = require('path');
const https = require('https');
const http = require('http');

const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8 });
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 8 });

const app = express();
const PORT = process.env.PORT || 3000;

const JIRA_BASE_URL = (process.env.JIRA_BASE_URL || '').replace(/\/$/, '');
const JIRA_EMAIL = process.env.JIRA_EMAIL || '';
const JIRA_API_TOKEN = process.env.JIRA_API_TOKEN || '';

function parseJsonEnv(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

const TOOL_LINKS = parseJsonEnv(process.env.TOOL_LINKS_JSON, []);
const DASHBOARD_LINKS = parseJsonEnv(process.env.DASHBOARD_LINKS_JSON, []);
const QUICK_LINKS = parseJsonEnv(process.env.QUICK_LINKS_JSON, []);

const PROJECT_KEYS = String(process.env.JIRA_PROJECT_KEYS || 'L10,CUS,SUP,CS')
  .split(',')
  .map(v => v.trim())
  .filter(Boolean);

const TEAM_ASSIGNEES = String(process.env.TEAM_ASSIGNEES || '')
  .split(',')
  .map(v => v.trim())
  .filter(Boolean);

const APP_TITLE = process.env.APP_TITLE || 'Support Dashboard';
const REFRESH_INTERVAL_MS = Number.parseInt(process.env.REFRESH_INTERVAL_MS || '60000', 10) || 60000;

const CACHE_TTL_MS = 20000;
const TOKEN_TTL_MS = 45000; // Jira nextPageToken expires; keep shorter than Jira's actual TTL
const cache = new Map();

const pagedTokenStores = {
  unassigned: new Map(),
  assigned: new Map(),
  cusAll: new Map(),
  collab: new Map(),
  my: new Map(),
  shift: new Map()
};

const DEFAULT_PAGE_SIZE = 5;
const MAX_PAGE_SIZE = 200;
const SUMMARY_COUNT_PAGE_SIZE = 100;

// Server-side cluster mutes (shared across all browser sessions)
const serverMutes = new Map(); // cluster → { expiresAt, mutedBy }

function getActiveMutes() {
  const now = Date.now();
  for (const [cluster, entry] of serverMutes) {
    if (entry.expiresAt <= now) serverMutes.delete(cluster);
  }
  return Object.fromEntries(serverMutes);
}

const sseClients = new Set();
let lastSummarySnapshot = '';

function broadcastSse(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try { client.write(payload); } catch {}
  }
}

app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function getBasicAuthHeader() {
  const token = Buffer.from(`${JIRA_EMAIL}:${JIRA_API_TOKEN}`).toString('base64');
  return `Basic ${token}`;
}

function normalizeSearchResponse(json) {
  if (!json || typeof json !== 'object') {
    return { issues: [], total: 0, nextPageToken: '', raw: json };
  }

  if (Array.isArray(json.issues)) {
    return {
      issues: json.issues,
      total: typeof json.total === 'number' ? json.total : json.issues.length,
      nextPageToken: json.nextPageToken || '',
      raw: json
    };
  }

  if (Array.isArray(json.values)) {
    return {
      issues: json.values,
      total: typeof json.total === 'number' ? json.total : json.values.length,
      nextPageToken: json.nextPageToken || '',
      raw: json
    };
  }

  return {
    issues: [],
    total: typeof json.total === 'number' ? json.total : 0,
    nextPageToken: json.nextPageToken || '',
    raw: json
  };
}

function jiraSearch(jql, fields = [], maxResults = 50, nextPageToken = '') {
  const url = new URL('/rest/api/3/search/jql', JIRA_BASE_URL);
  url.searchParams.set('jql', jql);
  url.searchParams.set('maxResults', String(maxResults));

  if (Array.isArray(fields) && fields.length) {
    url.searchParams.set('fields', fields.join(','));
  }

  if (nextPageToken) {
    url.searchParams.set('nextPageToken', nextPageToken);
  }

  const mod = url.protocol === 'https:' ? https : http;

  return new Promise((resolve, reject) => {
    const startedAt = Date.now();

    const req = mod.request(
      {
        agent: url.protocol === 'https:' ? httpsAgent : httpAgent,
        hostname: url.hostname,
        port: url.port || (url.protocol === 'https:' ? 443 : 80),
        path: url.pathname + url.search,
        method: 'GET',
        timeout: 20000,
        headers: {
          'Authorization': getBasicAuthHeader(),
          'Accept': 'application/json'
        }
      },
      (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => {
          try {
            const json = JSON.parse(data || '{}');
            if (res.statusCode >= 200 && res.statusCode < 300) {
              console.log('jiraSearch ok', {
                status: res.statusCode,
                durationMs: Date.now() - startedAt,
                maxResults,
                hasNextPageToken: !!json.nextPageToken
              });
              resolve(normalizeSearchResponse(json));
            } else {
              reject(
                new Error(
                  json.errorMessages?.join(', ') ||
                  json.errors?.jql ||
                  json.message ||
                  data ||
                  `HTTP ${res.statusCode}`
                )
              );
            }
          } catch (err) {
            reject(new Error(data || err.message));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Jira request timed out'));
    });

    req.on('error', reject);
    req.end();
  });
}

function jiraRequest(method, urlPath, body) {
  const url = new URL(urlPath.startsWith('http') ? urlPath : (JIRA_BASE_URL + urlPath));
  const mod = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const bodyStr = body ? JSON.stringify(body) : null;
    const headers = { Authorization: getBasicAuthHeader(), Accept: 'application/json' };
    if (bodyStr) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(bodyStr);
    }
    const req = mod.request({
      agent: url.protocol === 'https:' ? httpsAgent : httpAgent,
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method,
      timeout: 20000,
      headers
    }, (res) => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        if (res.statusCode === 204 || (res.statusCode >= 200 && res.statusCode < 300 && !data)) {
          resolve(null);
          return;
        }
        try {
          const json = JSON.parse(data || '{}');
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(json);
          } else {
            reject(new Error(
              (Array.isArray(json.errorMessages) ? json.errorMessages.join(', ') : '') ||
              json.message || data || `HTTP ${res.statusCode}`
            ));
          }
        } catch (err) {
          reject(new Error(data || err.message));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Jira request timed out')));
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

// Extract email from JWT payload (no signature verify — we trust the proxy upstream)
function emailFromJwt(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return payload.email || payload.preferred_username || '';
  } catch {
    return '';
  }
}

function getUserEmail(req) {
  // keycloak-gatekeeper injects x-auth-email, x-auth-userid, x-auth-username
  // (addClaims generates x-auth-{claim}, NOT x-forwarded-{claim})
  return (
    req.headers['x-auth-email'] ||
    req.headers['x-auth-userid'] ||
    req.headers['x-auth-username'] ||
    req.headers['x-forwarded-email'] ||
    req.headers['x-auth-request-email'] ||
    req.headers['x-auth-request-user'] ||
    req.headers['x-forwarded-user'] ||
    emailFromJwt(req.headers['x-auth-token'] || '') ||
    emailFromJwt((req.headers['authorization'] || '').replace(/^Bearer\s+/i, '')) ||
    ''
  );
}

const userAccountCache = new Map();
const USER_ACCOUNT_CACHE_TTL_MS = 3600000;

async function findJiraAccountId(email) {
  const cached = userAccountCache.get(email);
  if (cached && Date.now() - cached.ts < USER_ACCOUNT_CACHE_TTL_MS) return cached.accountId;
  const searchPath = `/rest/api/3/user/search?query=${encodeURIComponent(email)}&maxResults=5`;
  const results = await jiraRequest('GET', searchPath);
  const users = Array.isArray(results) ? results : [];
  const user = users.find(u => u.emailAddress === email) || users[0];
  if (!user?.accountId) throw new Error(`No Jira account found for ${email}`);
  userAccountCache.set(email, { accountId: user.accountId, ts: Date.now() });
  return user.accountId;
}

function getCached(key) {
  const value = cache.get(key);
  if (!value) return null;
  if (Date.now() - value.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return value.data;
}

function setCached(key, data) {
  cache.set(key, { ts: Date.now(), data });
}

function clearCacheByPrefixes(...prefixes) {
  for (const key of cache.keys()) {
    if (prefixes.some(p => key.startsWith(p))) cache.delete(key);
  }
}

function formatDate(value) {
  if (!value) return '-';
  return new Date(value).toLocaleString('en-GB');
}

function detectCusSeverityFromText(text) {
  const value = String(text || '').toLowerCase();
  if (value.includes('critical priority')) return 'critical';
  if (value.includes('warning priority')) return 'warning';
  if (value.includes('info priority')) return 'info';
  return '';
}

function mapIssue(issue) {
  const f = issue.fields || {};
  const descriptionText =
    typeof f.description === 'string'
      ? f.description
      : JSON.stringify(f.description || '');

  return {
    key: issue.key,
    summary: f.summary || '',
    project: f.project?.key || '',
    status: f.status?.name || '',
    priority: f.priority?.name || '',
    assignee: f.assignee?.displayName || '',
    created: formatDate(f.created),
    updated: formatDate(f.updated),
    createdRaw: f.created || '',
    updatedRaw: f.updated || '',
    severity: detectCusSeverityFromText(descriptionText),
    descriptionText,
    url: `${JIRA_BASE_URL}/browse/${issue.key}`
  };
}

function projectClause(keys = PROJECT_KEYS) {
  return `project in (${keys.map(k => `"${k}"`).join(',')})`;
}

function teamAssigneeClause() {
  if (!TEAM_ASSIGNEES.length) return '';
  return ` AND assignee in (${TEAM_ASSIGNEES.map(a => `"${a}"`).join(',')})`;
}

function sanitizePositiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function sanitizeSimpleValue(value) {
  return String(value || '').trim();
}

function escapeJqlValue(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function buildOptionalProjectClause(project) {
  const clean = sanitizeSimpleValue(project);
  return clean ? ` AND project = "${escapeJqlValue(clean)}"` : '';
}

function buildOptionalStatusClause(status) {
  const clean = sanitizeSimpleValue(status);
  return clean ? ` AND status = "${escapeJqlValue(clean)}"` : '';
}

function sanitizeBoolean(value) {
  return value === true || value === 'true' || value === '1';
}

function buildCusSeverityClause(severity) {
  const clean = sanitizeSimpleValue(severity).toLowerCase();

  if (clean === 'critical') {
    return ` AND description ~ "critical Priority"`;
  }

  if (clean === 'warning') {
    return ` AND description ~ "warning Priority"`;
  }

  if (clean === 'info') {
    return ` AND description ~ "info Priority"`;
  }

  if (clean === 'all-low') {
    return ` AND (description ~ "warning Priority" OR description ~ "info Priority")`;
  }

  return '';
}

async function countJiraResults(jql) {
  // /rest/api/3/search/jql (cursor API) does not return `total`.
  // Fetch with fields=key only (minimal payload) and paginate until done.
  let total = 0;
  let nextToken = '';
  do {
    const data = await jiraSearch(jql, ['key'], 500, nextToken);
    total += data.issues.length;
    nextToken = data.nextPageToken || '';
  } while (nextToken);
  return total;
}

async function runPagedSearch(storeName, jql, fields, page, pageSize, cachePrefix) {
  const safePage = sanitizePositiveInt(page, 1);
  const safePageSize = Math.min(sanitizePositiveInt(pageSize, DEFAULT_PAGE_SIZE), MAX_PAGE_SIZE);

  const signature = `${jql}__${safePageSize}`;
  const cacheKey = `${cachePrefix}:${safePage}:${safePageSize}:${signature}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  const jqlSummary = jql.length > 80 ? jql.substring(0, 80) + '...' : jql;

  if (!pagedTokenStores[storeName].has(signature)) {
    pagedTokenStores[storeName].set(signature, new Map());
  }
  const tokenMap = pagedTokenStores[storeName].get(signature);

  // Returns the token string for page p, or null if expired/missing.
  // Page 1 always uses '' (no token needed).
  function getValidToken(p) {
    if (p === 1) return '';
    const entry = tokenMap.get(p);
    if (!entry) return null;
    if (Date.now() - entry.storedAt > TOKEN_TTL_MS) {
      tokenMap.delete(p);
      return null;
    }
    return entry.token;
  }

  function storeToken(p, token) {
    tokenMap.set(p, { token, storedAt: Date.now() });
  }

  if (safePage > 1 && getValidToken(safePage) === null) {
    for (let p = 1; p < safePage; p += 1) {
      if (getValidToken(p + 1) === null) {
        const prevToken = getValidToken(p) || '';
        try {
          const warmup = await jiraSearch(jql, fields, safePageSize, prevToken);
          console.log('runPagedSearch warmup ok', { storeName, page: p, jqlSummary, hasNextPageToken: !!warmup.nextPageToken });
          if (!warmup.nextPageToken) break;
          storeToken(p + 1, warmup.nextPageToken);
        } catch (err) {
          console.error('runPagedSearch warmup error', { storeName, page: p, jqlSummary, error: err.message });
          break;
        }
      }
    }
  }

  const pageToken = getValidToken(safePage) || '';
  let data;
  try {
    data = await jiraSearch(jql, fields, safePageSize, pageToken);
    console.log('runPagedSearch ok', { storeName, page: safePage, jqlSummary, hasNextPageToken: !!data.nextPageToken });
  } catch (err) {
    const isExpiredToken = pageToken && /next page token is invalid|expired/i.test(err.message);
    if (isExpiredToken) {
      console.warn('runPagedSearch: token expired, clearing tokenMap and retrying', { storeName, page: safePage, jqlSummary });
      pagedTokenStores[storeName].delete(signature);
      if (safePage === 1) {
        data = await jiraSearch(jql, fields, safePageSize, '');
      } else {
        throw new Error(`Page ${safePage} token expired — please go back to page 1 to reload.`);
      }
    } else {
      throw err;
    }
  }

  if (data.nextPageToken) {
    storeToken(safePage + 1, data.nextPageToken);
  }

  const result = {
    items: (data.issues || []).map(mapIssue),
    page: safePage,
    pageSize: safePageSize,
    hasPrev: safePage > 1,
    hasNext: !!data.nextPageToken
  };

  setCached(cacheKey, result);
  return result;
}

function buildUnassignedJql(options = {}) {
  const hideCus = sanitizeBoolean(options.hideCus);
  const project = sanitizeSimpleValue(options.project);
  const status = sanitizeSimpleValue(options.status);

  const nonCusKeys = PROJECT_KEYS.filter(k => k !== 'CUS');
  const nonCusBaseClause = `
    ${projectClause(nonCusKeys)}
    AND assignee is EMPTY
    AND statusCategory != Done
    AND status NOT IN ("AdminTask", "Planned")
  `.replace(/\s+/g, ' ').trim();

  const nonCusClause = `
    (
      ${nonCusBaseClause}
      ${buildOptionalProjectClause(project)}
      ${buildOptionalStatusClause(status)}
    )
  `.replace(/\s+/g, ' ').trim();

  if (hideCus) {
    return `
      ${nonCusClause}
      ORDER BY created DESC
    `.replace(/\s+/g, ' ').trim();
  }

  const cusClause = `
    (
      project = "CUS"
      AND assignee is EMPTY
      AND statusCategory != Done
      ${buildOptionalProjectClause(project)}
      ${buildOptionalStatusClause(status)}
      ${buildCusSeverityClause('critical')}
    )
  `.replace(/\s+/g, ' ').trim();

  return `
    (${nonCusClause} OR ${cusClause})
    ORDER BY created DESC
  `.replace(/\s+/g, ' ').trim();
}

function buildAssignedJql(options = {}) {
  const project = sanitizeSimpleValue(options.project);
  const status = sanitizeSimpleValue(options.status);
  const assignee = sanitizeSimpleValue(options.assignee);

  return `
    ${projectClause()}
    AND assignee is not EMPTY
    AND statusCategory != Done
    ${teamAssigneeClause()}
    ${buildOptionalProjectClause(project)}
    ${buildOptionalStatusClause(status)}
    ${assignee ? ` AND assignee = "${escapeJqlValue(assignee)}"` : ''}
    ORDER BY updated DESC
  `.replace(/\s+/g, ' ').trim();
}

function buildCusAllJql(options = {}) {
  const status = sanitizeSimpleValue(options.status);
  return `
    project = "CUS"
    AND assignee is EMPTY
    AND statusCategory != Done
    AND NOT summary ~ "[RESOLVED]"
    ${buildOptionalStatusClause(status)}
    ORDER BY created DESC
  `.replace(/\s+/g, ' ').trim();
}

function buildCollabJql(options = {}) {
  const status = sanitizeSimpleValue(options.status);
  return `
    labels = "platform_ops_collaboration"
    AND assignee is EMPTY
    AND statusCategory != Done
    ${buildOptionalStatusClause(status)}
    ORDER BY created DESC
  `.replace(/\s+/g, ' ').trim();
}

async function getUnassignedTickets(options = {}) {
  const jql = buildUnassignedJql(options);
  return runPagedSearch(
    'unassigned',
    jql,
    ['summary', 'project', 'status', 'priority', 'created', 'assignee', 'description'],
    options.page,
    options.pageSize,
    'unassigned'
  );
}

async function getAssignedTickets(options = {}) {
  const jql = buildAssignedJql(options);
  return runPagedSearch(
    'assigned',
    jql,
    ['summary', 'project', 'status', 'assignee', 'updated', 'created'],
    options.page,
    options.pageSize,
    'assigned'
  );
}

async function getCusAllTickets(options = {}) {
  const jql = buildCusAllJql(options);
  return runPagedSearch(
    'cusAll',
    jql,
    ['summary', 'project', 'status', 'priority', 'created', 'updated', 'assignee', 'description'],
    options.page,
    options.pageSize,
    'cus-all'
  );
}

async function getCollabTickets(options = {}) {
  const jql = buildCollabJql(options);
  return runPagedSearch(
    'collab',
    jql,
    ['summary', 'project', 'status', 'priority', 'created', 'updated', 'assignee', 'labels'],
    options.page,
    options.pageSize,
    'collab'
  );
}

async function getSummary() {
  const cached = getCached('summary');
  if (cached) return cached;

  const unassignedJql = `
    (
      (
        ${projectClause(PROJECT_KEYS.filter(k => k !== 'CUS'))}
        AND assignee is EMPTY
        AND statusCategory != Done
        AND status NOT IN ("AdminTask", "Planned")
      )
      OR
      (
        project = "CUS"
        AND assignee is EMPTY
        AND statusCategory != Done
        ${buildCusSeverityClause('critical')}
      )
    )
  `.replace(/\s+/g, ' ').trim();

  const assignedJql = `
    ${projectClause()}
    AND assignee is not EMPTY
    AND statusCategory != Done
    ${teamAssigneeClause()}
  `.replace(/\s+/g, ' ').trim();

  const cusJql = `
    project = "CUS"
    AND assignee is EMPTY
    AND statusCategory != Done
    AND NOT summary ~ "[RESOLVED]"
    ${buildCusSeverityClause('critical')}
  `.replace(/\s+/g, ' ').trim();

  const l10Jql = `
    project = "L10"
    AND assignee is EMPTY
    AND statusCategory != Done
  `.replace(/\s+/g, ' ').trim();

  const [unassignedTotal, assignedTotal, cusUnassigned, l10Unassigned] = await Promise.all([
    countJiraResults(unassignedJql),
    countJiraResults(assignedJql),
    countJiraResults(cusJql),
    countJiraResults(l10Jql)
  ]);

  const result = {
    unassignedTotal,
    assignedTotal,
    cusUnassigned,
    l10Unassigned
  };

  setCached('summary', result);
  return result;
}

async function getProjectStats() {
  const cached = getCached('stats:projects');
  if (cached) return cached;

  const counts = {};
  await Promise.all(
    PROJECT_KEYS.map(async (projectKey) => {
      const jql = `
        project = "${escapeJqlValue(projectKey)}"
        AND statusCategory != Done
      `.replace(/\s+/g, ' ').trim();
      counts[projectKey] = await countJiraResults(jql);
    })
  );

  const result = { counts };
  setCached('stats:projects', result);
  return result;
}

async function getStatusStats() {
  const cached = getCached('stats:statuses');
  if (cached) return cached;

  const statusNames = ['To Do', 'In Progress', 'Blocked', 'Backlog'];
  const counts = {};

  await Promise.all(
    statusNames.map(async (statusName) => {
      const jql = `
        ${projectClause()}
        AND statusCategory != Done
        AND status = "${escapeJqlValue(statusName)}"
      `.replace(/\s+/g, ' ').trim();
      counts[statusName] = await countJiraResults(jql);
    })
  );

  const result = { counts };
  setCached('stats:statuses', result);
  return result;
}

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    appTitle: APP_TITLE,
    jiraConfigured: !!(JIRA_BASE_URL && JIRA_EMAIL && JIRA_API_TOKEN),
    cacheEntries: cache.size,
    refreshIntervalMs: REFRESH_INTERVAL_MS
  });
});

app.get('/api/meta', (req, res) => {
  res.json({
    appTitle: APP_TITLE,
    refreshIntervalMs: REFRESH_INTERVAL_MS,
    projectKeys: PROJECT_KEYS,
    pageSizeDefault: DEFAULT_PAGE_SIZE,
    jiraBaseUrl: JIRA_BASE_URL
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    appTitle: APP_TITLE,
    refreshIntervalMs: REFRESH_INTERVAL_MS,
    projectKeys: PROJECT_KEYS,
    dashboards: DASHBOARD_LINKS,
    quickLinks: QUICK_LINKS,
    tools: TOOL_LINKS,
    availableStatuses: ['To Do', 'In Progress', 'Blocked', 'Backlog']
  });
});

app.get('/api/summary', async (req, res) => {
  try {
    res.json(await getSummary());
  } catch (err) {
    console.error('/api/summary error', err.message);
    res.status(502).json({ error: err.message || 'Could not load summary.' });
  }
});

app.get('/api/stats/projects', async (req, res) => {
  try {
    res.json(await getProjectStats());
  } catch (err) {
    console.error('/api/stats/projects error', err.message);
    res.status(502).json({ error: err.message || 'Could not load project stats.' });
  }
});

app.get('/api/stats/statuses', async (req, res) => {
  try {
    res.json(await getStatusStats());
  } catch (err) {
    console.error('/api/stats/statuses error', err.message);
    res.status(502).json({ error: err.message || 'Could not load status stats.' });
  }
});

app.get('/api/tickets/unassigned', async (req, res) => {
  try {
    const result = await getUnassignedTickets({
      page: req.query.page,
      pageSize: req.query.pageSize,
      project: req.query.project,
      status: req.query.status,
      hideCus: req.query.hideCus
    });
    res.json(result);
  } catch (err) {
    console.error('/api/tickets/unassigned error', err.message);
    res.status(502).json({ error: err.message || 'Could not load unassigned tickets.' });
  }
});

app.get('/api/tickets/assigned', async (req, res) => {
  try {
    const result = await getAssignedTickets({
      page: req.query.page,
      pageSize: req.query.pageSize,
      project: req.query.project,
      status: req.query.status,
      assignee: req.query.assignee
    });
    res.json(result);
  } catch (err) {
    console.error('/api/tickets/assigned error', err.message);
    res.status(502).json({ error: err.message || 'Could not load assigned tickets.' });
  }
});


function isoToJqlDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Push SSE 'refresh' event when summary changes (checked every 30s)
setInterval(async () => {
  if (!sseClients.size) return;
  try {
    // Force fresh fetch by clearing cache key
    cache.delete('summary');
    const result = await getSummary();
    const snap = JSON.stringify(result);
    if (snap !== lastSummarySnapshot) {
      lastSummarySnapshot = snap;
      broadcastSse('refresh', { ts: Date.now() });
    }
  } catch {}
}, 30000);

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
  sseClients.add(res);
  req.on('close', () => { sseClients.delete(res); });
});

// SSE ping every 15s — keeps connections alive and lets client detect stale connections
setInterval(() => {
  const payload = `event: ping\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}, 15000);


app.get('/api/tickets/my', async (req, res) => {
  const userHeader = getUserEmail(req);

  if (!userHeader) {
    return res.json({ items: [], page: 1, pageSize: 10, hasPrev: false, hasNext: false, user: '', stats: { criticalCount: 0, inProgressCount: 0, oldestCreated: null } });
  }

  try {
    const baseJql = `${projectClause()} AND assignee = "${escapeJqlValue(userHeader)}" AND statusCategory != Done`;
    const [result, criticalCount, inProgressCount, oldestResult] = await Promise.all([
      runPagedSearch(
        'my',
        `${baseJql} ORDER BY updated DESC`,
        ['summary', 'project', 'status', 'assignee', 'updated', 'created', 'priority'],
        req.query.page,
        req.query.pageSize,
        'my'
      ),
      countJiraResults(`${baseJql} AND priority = Critical`),
      countJiraResults(`${baseJql} AND status in ("In Progress", "In Review", "In Progreso")`),
      jiraSearch(`${baseJql} ORDER BY created ASC`, ['created'], 1),
    ]);
    const oldestCreated = oldestResult.issues[0]?.fields?.created || null;
    res.json({ ...result, user: userHeader, stats: { criticalCount, inProgressCount, oldestCreated } });
  } catch (err) {
    console.error('/api/tickets/my error', err.message);
    res.status(502).json({ error: err.message || 'Could not load my tickets.' });
  }
});

app.get('/api/tickets/cus-all', async (req, res) => {
  try {
    const result = await getCusAllTickets({
      page: req.query.page,
      pageSize: req.query.pageSize,
      status: req.query.status
    });
    res.json({ ...result, mutedClusters: getActiveMutes() });
  } catch (err) {
    console.error('/api/tickets/cus-all error', err.message);
    res.status(502).json({ error: err.message || 'Could not load CUS tickets.' });
  }
});

app.get('/api/clusters/:name/toggle-mute', (req, res) => {
  const cluster = sanitizeSimpleValue(req.params.name);
  if (!cluster) return res.status(400).json({ error: 'Cluster name required' });
  const now = Date.now();
  const mutedBy = getUserEmail(req) || 'unknown';
  if (serverMutes.has(cluster) && serverMutes.get(cluster).expiresAt > now) {
    serverMutes.delete(cluster);
  } else {
    serverMutes.set(cluster, { expiresAt: now + 30 * 60 * 1000, mutedBy });
  }
  const activeMutes = getActiveMutes();
  broadcastSse('mutes-updated', { mutedClusters: activeMutes });
  console.log('/api/clusters/:name/toggle-mute', { cluster, activeMutes });
  res.json({ mutedClusters: activeMutes });
});

app.get('/api/tickets/collab', async (req, res) => {
  try {
    const result = await getCollabTickets({
      page: req.query.page,
      pageSize: req.query.pageSize,
      status: req.query.status
    });
    res.json(result);
  } catch (err) {
    console.error('/api/tickets/collab error', err.message);
    res.status(502).json({ error: err.message || 'Could not load collaboration tickets.' });
  }
});

app.get('/api/tickets/:key/assign', async (req, res) => {
  const issueKey = sanitizeSimpleValue(req.params.key);
  if (!issueKey) return res.status(400).json({ error: 'Issue key required.' });

  const userEmail = getUserEmail(req);

  if (!userEmail) {
    return res.status(401).json({ error: 'No user identity in request headers.' });
  }

  try {
    const accountId = await findJiraAccountId(userEmail);
    await jiraRequest('PUT', `/rest/api/3/issue/${encodeURIComponent(issueKey)}/assignee`, { accountId });
    cache.delete('summary');
    clearCacheByPrefixes('unassigned', 'cus-all', 'collab', 'assigned', 'my');
    broadcastSse('ticket-taken', { key: issueKey, assignee: userEmail });
    console.log('/api/tickets/:key/assign ok', { key: issueKey, email: userEmail });
    res.json({ success: true, key: issueKey, assignee: userEmail });
  } catch (err) {
    console.error('/api/tickets/:key/assign error', { key: issueKey, email: userEmail, error: err.message });
    res.status(502).json({ error: err.message || 'Could not assign ticket.' });
  }
});

app.get('/api/tickets/shift', async (req, res) => {
  const sinceIso = sanitizeSimpleValue(req.query.since);
  if (!sinceIso) {
    return res.status(400).json({ error: 'since parameter required (ISO date string)' });
  }

  const sinceJql = isoToJqlDate(sinceIso);
  if (!sinceJql) {
    return res.status(400).json({ error: 'Invalid since date format' });
  }

  try {
    const jql = `${projectClause()} AND updated >= "${escapeJqlValue(sinceJql)}" AND statusCategory != Done ORDER BY updated DESC`;
    const result = await runPagedSearch(
      'shift',
      jql,
      ['summary', 'project', 'status', 'assignee', 'created', 'updated', 'priority'],
      req.query.page,
      req.query.pageSize,
      'shift'
    );
    res.json(result);
  } catch (err) {
    console.error('/api/tickets/shift error', err.message);
    res.status(502).json({ error: err.message || 'Could not load shift view.' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Periodic cleanup — every 5 min prune expired cache entries and stale token maps
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of cache) {
    if (now - value.ts > CACHE_TTL_MS) cache.delete(key);
  }
  for (const store of Object.values(pagedTokenStores)) {
    for (const [sig, tokenMap] of store) {
      for (const [page, entry] of tokenMap) {
        if (now - entry.storedAt > TOKEN_TTL_MS) tokenMap.delete(page);
      }
      if (!tokenMap.size) store.delete(sig);
    }
  }
  for (const [cluster, entry] of serverMutes) {
    if (entry.expiresAt <= now) serverMutes.delete(cluster);
  }
}, 5 * 60 * 1000);

app.listen(PORT, '0.0.0.0', () => {
  console.log(`${APP_TITLE} listening on port ${PORT}`);
});