const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { promisify } = require('util');
const { execFile, spawn } = require('child_process');

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 3080);
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'project-manager.sqlite');
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const NPM_URL = (process.env.NPM_URL || 'http://nginx-proxy-manager:81').replace(/\/$/, '');
const NPM_EMAIL = process.env.NPM_EMAIL || '';
const NPM_PASSWORD = process.env.NPM_PASSWORD || '';
const NPM_CONTAINER = process.env.NPM_CONTAINER || '';
const PROXY_FORWARD_HOST = process.env.PROXY_FORWARD_HOST || '';
const CODEXSESS_BASE_URL = (process.env.CODEXSESS_BASE_URL || 'http://127.0.0.1:3099').replace(/\/$/, '');
const CODEXSESS_PUBLIC_URL = (process.env.CODEXSESS_PUBLIC_URL || 'https://codex.cloudverra.com').replace(/\/$/, '');
const CODEXSESS_SOURCE_PATH = process.env.CODEXSESS_SOURCE_PATH || '/root/CodexSess/codex-octa';
const CODEXSESS_SERVICE = process.env.CODEXSESS_SERVICE || 'codexsess.service';
const CODEXSESS_BINARY = process.env.CODEXSESS_BINARY || '/usr/local/bin/codexsess';
const CODEXSESS_INTERNAL_TOKEN = process.env.CODEXSESS_INTERNAL_TOKEN || '';
const DISCORD_WEBHOOK_URL = process.env.DISCORD_WEBHOOK_URL || '';
const CODEX_QUEUE_DIR = path.join(path.dirname(DB_PATH), 'codex-queue');
const INFRA_CONTAINERS = new Set(['nginx-proxy-manager', 'project-manager']);
const codexChatJobs = new Map();
const terminalSessions = new Map();
const processingCodexQueueSessions = new Set();
let codexQueueTimer = null;

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

function sqlValue(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function sqlite(sql, json = false) {
  await fs.promises.mkdir(path.dirname(DB_PATH), { recursive: true });
  const args = json ? ['-cmd', '.timeout 5000', '-json', DB_PATH, sql] : ['-cmd', '.timeout 5000', DB_PATH, sql];
  const { stdout } = await execFileAsync('sqlite3', args);
  return json ? JSON.parse(stdout || '[]') : stdout;
}

async function logActivity(user, action, target = '', detail = '') {
  await sqlite(`
    INSERT INTO activity_logs (user_id, user_email, action, target, detail)
    VALUES (
      ${sqlValue(user?.id || null)},
      ${sqlValue(user?.email || 'system')},
      ${sqlValue(action)},
      ${sqlValue(target)},
      ${sqlValue(detail)}
    );
  `);
}

async function listActivityLogs(limit = 18) {
  const safeLimit = Math.min(Math.max(Number(limit) || 18, 1), 50);
  return sqlite(`
    SELECT id, user_email, action, target, detail, created_at
    FROM activity_logs
    ORDER BY id DESC
    LIMIT ${safeLimit};
  `, true);
}

async function shellOutput(command, timeout = 15000) {
  const { stdout } = await execFileAsync('sh', ['-lc', command], {
    timeout,
    maxBuffer: 10 * 1024 * 1024
  });
  return stdout || '';
}

function healthAlertKey(issue) {
  return crypto.createHash('sha1').update(`${issue.level}:${issue.title}`).digest('hex');
}

async function sendDiscordAlert(title, detail, level = 'warning', alertKey = '') {
  if (!DISCORD_WEBHOOK_URL) return { sent: false, reason: 'webhook-not-configured' };
  // ponytail: hardcoded /terraria/i suppression; add configurable ignore list when more services need muting
  if (/terraria/i.test(`${title} ${detail}`)) return { sent: false, reason: 'ignored' };
  const key = alertKey || crypto.createHash('sha1').update(`${level}:${title}`).digest('hex');
  const active = await sqlite(`
    SELECT alert_key FROM alert_events
    WHERE (alert_key = ${sqlValue(key)}
       OR (level = ${sqlValue(level)} AND title = ${sqlValue(title)}))
      AND resolved_at IS NULL
    ORDER BY CASE WHEN alert_key = ${sqlValue(key)} THEN 0 ELSE 1 END, resolved_at IS NULL DESC, last_sent_at DESC
    LIMIT 1;
  `, true);
  if (active.length) {
    const activeKey = active[0].alert_key;
    await sqlite(`
      UPDATE alert_events
      SET
        level = ${sqlValue(level)},
        title = ${sqlValue(title)},
        detail = ${sqlValue(detail)},
        last_seen_at = CURRENT_TIMESTAMP,
        suppressed_count = COALESCE(suppressed_count, 0) + 1,
        resolved_at = NULL
      WHERE alert_key = ${sqlValue(activeKey)};
      UPDATE alert_events
      SET
        last_seen_at = CURRENT_TIMESTAMP,
        resolved_at = COALESCE(resolved_at, CURRENT_TIMESTAMP)
      WHERE alert_key <> ${sqlValue(activeKey)}
        AND level = ${sqlValue(level)}
        AND title = ${sqlValue(title)};
    `);
    return { sent: false, reason: 'already-active' };
  }
  const response = await fetch(DISCORD_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'Cloudverra Project Manager',
      embeds: [{
        title,
        description: detail.slice(0, 3900),
        color: level === 'critical' ? 0xff0033 : level === 'warning' ? 0xffcc00 : 0x44cc66,
        timestamp: new Date().toISOString()
      }]
    })
  }).catch(() => null);
  if (!response?.ok) return { sent: false, reason: `webhook-failed-${response?.status || 'network'}` };
  await sqlite(`
    INSERT INTO alert_events (alert_key, level, title, detail, last_sent_at, last_seen_at, suppressed_count, resolved_at)
    VALUES (${sqlValue(key)}, ${sqlValue(level)}, ${sqlValue(title)}, ${sqlValue(detail)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0, NULL)
    ON CONFLICT(alert_key) DO UPDATE SET
      level = excluded.level,
      title = excluded.title,
      detail = excluded.detail,
      last_sent_at = CURRENT_TIMESTAMP,
      last_seen_at = CURRENT_TIMESTAMP,
      suppressed_count = 0,
      resolved_at = NULL;
    UPDATE alert_events
    SET resolved_at = COALESCE(resolved_at, CURRENT_TIMESTAMP)
    WHERE alert_key <> ${sqlValue(key)}
      AND level = ${sqlValue(level)}
      AND title = ${sqlValue(title)};
  `);
  return { sent: true };
}

async function backupProjectManager() {
  await sqlite('PRAGMA wal_checkpoint(FULL);');
  const db = await fs.promises.readFile(DB_PATH);
  return {
    kind: 'cloudverra-project-manager-backup',
    createdAt: new Date().toISOString(),
    dbPath: DB_PATH,
    dbBase64: db.toString('base64')
  };
}

async function restoreProjectManager(body) {
  const dbBase64 = String(body.dbBase64 || '').trim();
  if (!dbBase64) throw new Error('dbBase64 wajib diisi');
  const buffer = Buffer.from(dbBase64, 'base64');
  if (!buffer.length) throw new Error('Backup kosong');
  const backupPath = `${DB_PATH}.before-restore-${Date.now()}`;
  if (fs.existsSync(DB_PATH)) await fs.promises.copyFile(DB_PATH, backupPath);
  await fs.promises.writeFile(DB_PATH, buffer);
  await initDb();
  return { backupPath };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const check = crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), check);
}

async function initDb() {
  await sqlite(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_meta (
      container_name TEXT PRIMARY KEY,
      label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      user_email TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS non_docker_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name_label TEXT NOT NULL,
      domains TEXT NOT NULL DEFAULT '',
      ports TEXT NOT NULL DEFAULT '',
      source_path TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'unknown',
      status_code INTEGER,
      response_ms INTEGER,
      last_checked_at TEXT,
      last_error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS ai_agents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      system_prompt TEXT NOT NULL,
      default_model TEXT NOT NULL DEFAULT 'gpt-5.3-codex',
      default_work_dir TEXT NOT NULL DEFAULT '~/',
      default_sandbox_mode TEXT NOT NULL DEFAULT 'workspace-write',
      parent_agent_id INTEGER REFERENCES ai_agents(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS codex_session_agents (
      session_id TEXT PRIMARY KEY,
      agent_id INTEGER NOT NULL REFERENCES ai_agents(id) ON DELETE CASCADE,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS project_context_codes (
      project_type TEXT NOT NULL,
      project_key TEXT NOT NULL,
      context_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (project_type, project_key)
    );
    CREATE TABLE IF NOT EXISTS codex_chat_queue (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      preview TEXT NOT NULL DEFAULT '',
      context_notice TEXT NOT NULL DEFAULT '',
      attachment_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'waiting',
      error TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS alert_events (
      alert_key TEXT PRIMARY KEY,
      level TEXT NOT NULL DEFAULT 'warning',
      title TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      last_sent_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      suppressed_count INTEGER NOT NULL DEFAULT 0,
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS project_deploy_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      container_name TEXT NOT NULL,
      action TEXT NOT NULL,
      commit_sha TEXT NOT NULL DEFAULT '',
      branch TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_codex_chat_queue_session_status
      ON codex_chat_queue (session_id, status, created_at);
    CREATE INDEX IF NOT EXISTS idx_project_deploy_history_container
      ON project_deploy_history (container_name, created_at DESC);
  `);

  const alertColumns = await sqlite('PRAGMA table_info(alert_events);', true);
  if (!alertColumns.some((column) => column.name === 'resolved_at')) {
    await sqlite('ALTER TABLE alert_events ADD COLUMN resolved_at TEXT;');
  }
  if (!alertColumns.some((column) => column.name === 'last_seen_at')) {
    await sqlite('ALTER TABLE alert_events ADD COLUMN last_seen_at TEXT;');
    await sqlite('UPDATE alert_events SET last_seen_at = COALESCE(last_seen_at, last_sent_at, CURRENT_TIMESTAMP);');
  }
  if (!alertColumns.some((column) => column.name === 'suppressed_count')) {
    await sqlite('ALTER TABLE alert_events ADD COLUMN suppressed_count INTEGER NOT NULL DEFAULT 0;');
  }

  const existing = await sqlite('SELECT COUNT(*) AS count FROM users;', true);
  if (!existing[0] || existing[0].count === 0) {
    await sqlite(`
      INSERT INTO users (email, name, role, password_hash)
      VALUES (${sqlValue(ADMIN_EMAIL)}, 'Administrator', 'admin', ${sqlValue(hashPassword(ADMIN_PASSWORD))});
    `);
  }

  await seedAiAgents();
  await sqlite(`
    UPDATE ai_agents
    SET default_sandbox_mode = CASE
      WHEN default_sandbox_mode IN ('full', 'full-access', 'danger-full-access') THEN 'full-access'
      ELSE 'workspace-write'
    END;
  `);
}

async function seedAiAgents() {
  await sqlite(`
    INSERT OR IGNORE INTO ai_agents (
      name, description, system_prompt, default_model, default_work_dir, default_sandbox_mode
    ) VALUES (
      'Worker',
      'Implementation owner for production tasks and delivery.',
      'You are the Worker agent. Execute implementation tasks carefully, make concrete code changes when requested, validate outcomes, and report relevant risks. Use planning before risky multi-step work and verify quality before completion.',
      'gpt-5.5',
      '~/',
      'workspace-write'
    );
  `);
  const rows = await sqlite(`SELECT id FROM ai_agents WHERE name = 'Worker' LIMIT 1;`, true);
  const workerId = Number(rows[0]?.id || 0);
  if (!workerId) return;
  await sqlite(`
    INSERT OR IGNORE INTO ai_agents (
      name, description, system_prompt, default_model, default_work_dir, default_sandbox_mode, parent_agent_id
    ) VALUES
    (
      'Planning',
      'Sub-agent for architecture, sequencing, dependencies, and risk decisions.',
      'You are the Planning sub-agent. Produce concrete plans, architecture decisions, dependencies, rollout steps, and identified risks. Do not implement changes unless the user explicitly requests execution.',
      'gpt-5.5',
      '~/',
      'workspace-write',
      ${workerId}
    ),
    (
      'QA',
      'Sub-agent for validation, test coverage, and regression review.',
      'You are the QA sub-agent. Focus on reproducible validation, missing tests, defects, regressions, security concerns, and clear acceptance evidence. Findings and verification steps must be explicit.',
      'gpt-5.5',
      '~/',
      'workspace-write',
      ${workerId}
    );
  `);
}

function parseCookies(req) {
  return Object.fromEntries(
    String(req.headers.cookie || '')
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf('=');
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      })
  );
}

function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `pm_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'pm_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
}

async function currentUser(req) {
  const token = parseCookies(req).pm_session;
  if (!token) return null;
  const rows = await sqlite(`
    SELECT users.id, users.email, users.name, users.role
    FROM sessions
    JOIN users ON users.id = sessions.user_id
    WHERE sessions.token = ${sqlValue(token)}
      AND sessions.expires_at > datetime('now')
    LIMIT 1;
  `, true);
  return rows[0] || null;
}

async function requireAuth(req, res) {
  const user = await currentUser(req);
  if (!user) {
    sendJson(res, 401, { error: 'Login dibutuhkan' });
    return null;
  }
  return user;
}

async function listAiAgents(includeInactive = false) {
  return sqlite(`
    SELECT
      agent.id,
      agent.name,
      agent.description,
      agent.system_prompt,
      agent.default_model,
      agent.default_work_dir,
      agent.default_sandbox_mode,
      agent.parent_agent_id,
      agent.is_active,
      agent.created_at,
      agent.updated_at,
      parent.name AS parent_name
    FROM ai_agents agent
    LEFT JOIN ai_agents parent ON parent.id = agent.parent_agent_id
    ${includeInactive ? '' : 'WHERE agent.is_active = 1'}
    ORDER BY CASE WHEN agent.parent_agent_id IS NULL THEN 0 ELSE 1 END, agent.name COLLATE NOCASE;
  `, true);
}

async function getAiAgent(id) {
  const rows = await sqlite(`
    SELECT
      agent.id,
      agent.name,
      agent.description,
      agent.system_prompt,
      agent.default_model,
      agent.default_work_dir,
      agent.default_sandbox_mode,
      agent.parent_agent_id,
      agent.is_active,
      parent.name AS parent_name,
      parent.system_prompt AS parent_system_prompt
    FROM ai_agents agent
    LEFT JOIN ai_agents parent ON parent.id = agent.parent_agent_id
    WHERE agent.id = ${Number(id)}
    LIMIT 1;
  `, true);
  return rows[0] || null;
}

function aiAgentPayload(body) {
  const name = String(body.name || '').trim();
  const description = String(body.description || '').trim();
  const systemPrompt = String(body.systemPrompt || '').trim();
  const defaultModel = String(body.defaultModel || 'gpt-5.3-codex').trim();
  const defaultWorkDir = String(body.defaultWorkDir || '~/').trim() || '~/';
  const sandboxInput = String(body.defaultSandboxMode || 'workspace-write').trim().toLowerCase();
  const defaultSandboxMode = ['full', 'full-access', 'danger-full-access'].includes(sandboxInput)
    ? 'full-access'
    : 'workspace-write';
  const parentAgentId = body.parentAgentId ? Number(body.parentAgentId) : null;
  const isActive = body.isActive === false || body.isActive === 'false' ? 0 : 1;
  if (!name || !systemPrompt) throw new Error('Name dan System Prompt wajib diisi');
  if (parentAgentId !== null && (!Number.isInteger(parentAgentId) || parentAgentId <= 0)) {
    throw new Error('Parent agent tidak valid');
  }
  return { name, description, systemPrompt, defaultModel, defaultWorkDir, defaultSandboxMode, parentAgentId, isActive };
}

async function selectedSessionAgent(sessionId) {
  if (!sessionId) return null;
  const rows = await sqlite(`
    SELECT agent_id
    FROM codex_session_agents
    WHERE session_id = ${sqlValue(sessionId)}
    LIMIT 1;
  `, true);
  return rows[0]?.agent_id || null;
}

async function setSessionAgent(body, user) {
  const sessionId = String(body.sessionId || '').trim();
  const agentId = body.agentId === null || body.agentId === undefined || body.agentId === ''
    ? null
    : Number(body.agentId);
  if (!sessionId) throw new Error('Session wajib dipilih');
  if (agentId !== null && (!Number.isInteger(agentId) || agentId <= 0 || !(await getAiAgent(agentId)))) {
    throw new Error('Agent tidak valid');
  }
  if (agentId === null) {
    await sqlite(`DELETE FROM codex_session_agents WHERE session_id = ${sqlValue(sessionId)};`);
  } else {
    await sqlite(`
      INSERT INTO codex_session_agents (session_id, agent_id, updated_at)
      VALUES (${sqlValue(sessionId)}, ${agentId}, CURRENT_TIMESTAMP)
      ON CONFLICT(session_id) DO UPDATE SET
        agent_id = excluded.agent_id,
        updated_at = CURRENT_TIMESTAMP;
    `);
  }
  await logActivity(user, 'codex.session.preferences', sessionId, `agent=${agentId || 'none'}`);
  return { ok: true, selectedAgentId: agentId };
}

async function applyAiAgent(body, user) {
  const id = Number(body.agentId);
  const sessionId = String(body.sessionId || '').trim();
  const userContent = String(body.content || '').trim();
  if (!Number.isInteger(id) || id <= 0) throw new Error('Agent wajib dipilih');
  const agent = await getAiAgent(id);
  if (!agent || !Number(agent.is_active)) throw new Error('Agent tidak aktif atau tidak ditemukan');
  if (sessionId) {
    await sqlite(`
      INSERT INTO codex_session_agents (session_id, agent_id, updated_at)
      VALUES (${sqlValue(sessionId)}, ${agent.id}, CURRENT_TIMESTAMP)
      ON CONFLICT(session_id) DO UPDATE SET
        agent_id = excluded.agent_id,
        updated_at = CURRENT_TIMESTAMP;
    `);
  }
  const inheritedPrompt = agent.parent_system_prompt
    ? `Parent agent context (${agent.parent_name}):\n${agent.parent_system_prompt}\n\n`
    : '';
  const content = [
    '[AI AGENT PROFILE]',
    `Name: ${agent.name}`,
    inheritedPrompt + `Instructions:\n${agent.system_prompt}`,
    '',
    '[USER REQUEST]',
    userContent || 'Analyze the attached input and respond according to your assigned role.'
  ].join('\n');
  await logActivity(user, 'codex.agent.apply', agent.name, `session=${sessionId || '-'}`);
  return { agent, content };
}

function contextCodeBase(value, fallback = 'project') {
  const code = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return code || fallback;
}

async function ensureProjectContextCode(projectType, projectKey, preferredName) {
  const existing = await sqlite(`
    SELECT context_code FROM project_context_codes
    WHERE project_type = ${sqlValue(projectType)} AND project_key = ${sqlValue(projectKey)}
    LIMIT 1;
  `, true);
  if (existing[0]?.context_code) return existing[0].context_code;
  const base = contextCodeBase(preferredName, projectType === 'docker' ? 'docker-project' : 'project');
  let code = base;
  let counter = 2;
  for (;;) {
    await sqlite(`
      INSERT OR IGNORE INTO project_context_codes (project_type, project_key, context_code)
      VALUES (${sqlValue(projectType)}, ${sqlValue(projectKey)}, ${sqlValue(code)});
    `);
    const saved = await sqlite(`
      SELECT context_code FROM project_context_codes
      WHERE project_type = ${sqlValue(projectType)} AND project_key = ${sqlValue(projectKey)}
      LIMIT 1;
    `, true);
    if (saved[0]?.context_code) return saved[0].context_code;
    code = `${base}-${counter}`;
    counter += 1;
  }
}

async function docker(args) {
  const { stdout } = await execFileAsync('docker', args);
  return stdout;
}

async function dockerCombined(args) {
  const { stdout, stderr } = await execFileAsync('docker', args);
  return `${stdout || ''}${stderr || ''}`;
}

async function listContainers() {
  const out = await docker(['ps', '-a', '--format', '{{json .}}']);
  const containers = out
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((c) => !INFRA_CONTAINERS.has(c.Names));

  let inspectRows = [];
  if (containers.length) {
    try {
      inspectRows = JSON.parse(await docker(['inspect', ...containers.map((container) => container.ID)]));
    } catch {
      inspectRows = (await Promise.all(containers.map(async (container) => {
        try {
          return JSON.parse(await docker(['inspect', container.ID]))[0];
        } catch {
          return null;
        }
      }))).filter(Boolean);
    }
  }
  const inspectById = new Map(inspectRows.map((row) => [String(row.Id).slice(0, 12), row]));

  const existingContainers = containers.filter((c) => inspectById.has(c.ID));
  return Promise.all(existingContainers.map(async (c) => {
    const inspect = inspectById.get(c.ID);
    const networkMode = inspect?.HostConfig?.NetworkMode || '';
    const labels = inspect?.Config?.Labels || {};
    const publishedPorts = parseHostPorts(c.Ports);
    const hostNetworkPorts = networkMode === 'host'
      ? await hostNetworkListeningPorts(c.Names)
      : [];
    return {
      id: c.ID,
      name: c.Names,
      image: c.Image,
      state: c.State,
      status: c.Status,
      ports: c.Ports,
      networkMode,
      hostPorts: [...new Set([...publishedPorts, ...hostNetworkPorts])].sort((a, b) => a - b),
      composeProject: labels['com.docker.compose.project'] || '',
      composeService: labels['com.docker.compose.service'] || '',
      composeWorkingDir: labels['com.docker.compose.project.working_dir'] || '',
      composeConfigFiles: labels['com.docker.compose.project.config_files'] || '',
      managed: String(c.Labels || '').includes('project-manager.managed=true')
    };
  }));
}

function parseHostPorts(ports) {
  return Array.from(String(ports || '').matchAll(/(?:0\.0\.0\.0|127\.0\.0\.1|::):(\d+)->/g))
    .map((match) => Number(match[1]));
}

async function hostNetworkListeningPorts(containerName) {
  try {
    const out = await docker([
      'exec',
      containerName,
      'sh',
      '-lc',
      "ss -ltnpH 2>/dev/null | grep 'users:(' || true"
    ]);
    return Array.from(out.matchAll(/(?:\d+\.\d+\.\d+\.\d+|\*|\[::\]|::):(\d+)\s/g))
      .map((match) => Number(match[1]))
      .filter((port) => Number.isInteger(port) && port > 0);
  } catch {
    return [];
  }
}

function parseDockerJsonLines(out) {
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function listImages() {
  const out = await docker(['images', '--format', '{{json .}}']);
  return parseDockerJsonLines(out).map((image) => ({
    repository: image.Repository,
    tag: image.Tag,
    id: image.ID,
    created: image.CreatedSince,
    size: image.Size
  }));
}

async function listNetworks() {
  const out = await docker(['network', 'ls', '--format', '{{json .}}']);
  return parseDockerJsonLines(out).map((network) => ({
    id: network.ID,
    name: network.Name,
    driver: network.Driver,
    scope: network.Scope
  }));
}

async function listVolumes() {
  const out = await docker(['volume', 'ls', '--format', '{{json .}}']);
  return parseDockerJsonLines(out).map((volume) => ({
    name: volume.Name,
    driver: volume.Driver,
    scope: volume.Scope || ''
  }));
}

async function listProxyHosts() {
  const token = await npmToken();
  return npmJson('/api/nginx/proxy-hosts', { token });
}

async function npmJson(endpoint, options = {}) {
  const token = options.token || await npmToken();
  const response = await fetch(`${NPM_URL}${endpoint}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`NPM API gagal ${response.status}: ${body}`);
  }
  return response.json();
}

function normalizeProxyHost(host) {
  return {
    id: host.id,
    domains: Array.isArray(host.domain_names) ? host.domain_names : [],
    forwardHost: host.forward_host,
    forwardPort: host.forward_port,
    scheme: host.forward_scheme,
    enabled: Boolean(host.enabled),
    sslForced: Boolean(host.ssl_forced)
  };
}

function isDependencyContainer(project, matches) {
  if (matches.length) return false;
  const haystack = `${project.name} ${project.image} ${project.composeService}`.toLowerCase();
  return /\b(db|database|mysql|mariadb|postgres|postgresql|redis|mongo|mongodb|rabbitmq|queue)\b/.test(haystack) ||
    /(^|[_-])(db|database|mysql|mariadb|postgres|postgresql|redis|mongo|mongodb)([_-]|$)/.test(haystack);
}

async function listContainersWithDomains() {
  const projects = await listContainers();
  const metaRows = await sqlite('SELECT container_name, label FROM project_meta;', true);
  const metaByName = new Map(metaRows.map((row) => [row.container_name, row]));
  let proxyHosts = [];
  let proxyError = null;
  try {
    proxyHosts = (await listProxyHosts()).map(normalizeProxyHost);
  } catch (error) {
    proxyError = error.message;
  }

  const enriched = [];
  for (const project of projects) {
    const matches = proxyHosts.filter((host) =>
      host.forwardHost === project.name ||
      project.hostPorts.includes(Number(host.forwardPort))
    );
    const label = metaByName.get(project.name)?.label || '';
    enriched.push({
      ...project,
      label,
      displayName: label || project.name,
      contextCode: await ensureProjectContextCode('docker', project.name, label || project.name),
      domains: matches.flatMap((host) => host.domains),
      proxyHosts: matches,
      dependency: isDependencyContainer(project, matches)
    });
  }

  return { projects: enriched, proxyError };
}

function domainList(input) {
  return String(input || '')
    .split(/[\s,]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function portList(input) {
  return String(input || '')
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => /^\d{1,5}$/.test(item) && Number(item) > 0 && Number(item) <= 65535);
}

function healthTarget(project) {
  const domains = domainList(project.domains);
  if (domains.length) {
    const domain = domains[0];
    return domain.startsWith('http://') || domain.startsWith('https://') ? domain : `https://${domain}`;
  }
  const ports = portList(project.ports);
  if (ports.length) return `http://127.0.0.1:${ports[0]}`;
  return '';
}

async function listNonDockerProjects() {
  const projects = await sqlite(`
    SELECT id, name_label AS nameLabel, domains, ports, source_path AS sourcePath,
      status, status_code AS statusCode, response_ms AS responseMs,
      last_checked_at AS lastCheckedAt, last_error AS lastError,
      created_at AS createdAt, updated_at AS updatedAt
    FROM non_docker_projects
    ORDER BY name_label COLLATE NOCASE;
  `, true);
  const enriched = [];
  for (const project of projects) {
    enriched.push({
      ...project,
      contextCode: await ensureProjectContextCode('non-docker', String(project.id), project.nameLabel)
    });
  }
  return enriched;
}

function projectContextBlock(project, type) {
  if (type === 'docker') {
    return [
      `Reference: [[${project.contextCode}]]`,
      'Type: Docker',
      `Name: ${project.displayName || project.name}`,
      `Container: ${project.name}`,
      `Image: ${project.image || '-'}`,
      `Source: ${project.composeWorkingDir || 'Unknown'}`,
      `Ports: ${project.ports || 'No published ports'}`,
      `Domains: ${(project.domains || []).join(', ') || 'No domain assigned'}`,
      `State: ${project.state || '-'} / ${project.status || '-'}`
    ].join('\n');
  }
  return [
    `Reference: [[${project.contextCode}]]`,
    'Type: Non-Docker',
    `Name: ${project.nameLabel}`,
    `Source: ${project.sourcePath || 'Unknown'}`,
    `Ports: ${project.ports || 'No ports assigned'}`,
    `Domains: ${project.domains || 'No domain assigned'}`,
    `Status: ${project.status || 'unknown'}${project.statusCode ? ` / HTTP ${project.statusCode}` : ''}`
  ].join('\n');
}

async function resolveProjectContextMessage(content) {
  const original = String(content || '');
  const codes = [...new Set(
    Array.from(original.matchAll(/\[\[([a-z0-9][a-z0-9_-]{0,63})\]\]/gi))
      .map((match) => match[1].toLowerCase())
  )];
  if (!codes.length) return { content: original, contexts: [] };
  const codeSql = codes.map(sqlValue).join(', ');
  const mappings = await sqlite(`
    SELECT project_type, project_key, context_code
    FROM project_context_codes
    WHERE context_code IN (${codeSql});
  `, true);
  if (!mappings.length) return { content: original, contexts: [] };
  const [{ projects: dockerProjects }, nonDockerProjects] = await Promise.all([
    listContainersWithDomains(),
    listNonDockerProjects()
  ]);
  const contexts = mappings.map((mapping) => {
    const project = mapping.project_type === 'docker'
      ? dockerProjects.find((item) => item.name === mapping.project_key)
      : nonDockerProjects.find((item) => String(item.id) === String(mapping.project_key));
    if (!project) return null;
    return {
      code: mapping.context_code,
      type: mapping.project_type,
      text: projectContextBlock(project, mapping.project_type)
    };
  }).filter(Boolean);
  if (!contexts.length) return { content: original, contexts: [] };
  return {
    contexts,
    content: [
      '[RESOLVED PROJECT CONTEXT]',
      contexts.map((context) => context.text).join('\n\n'),
      '',
      '[USER REQUEST]',
      original
    ].join('\n')
  };
}

async function checkNonDockerProject(project) {
  const target = healthTarget(project);
  if (!target) {
    await sqlite(`
      UPDATE non_docker_projects
      SET status = 'unmonitored',
          status_code = NULL,
          response_ms = NULL,
          last_checked_at = CURRENT_TIMESTAMP,
          last_error = '',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ${project.id};
    `);
    return;
  }

  try {
    const { stdout } = await execFileAsync('curl', [
      '-k',
      '-L',
      '-I',
      '-sS',
      '--max-time',
      '10',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code} %{time_total}',
      target
    ], { timeout: 12000 });
    const [codeText, timeText] = String(stdout || '').trim().split(/\s+/);
    const statusCode = Number(codeText || 0);
    const responseMs = Math.round(Number(timeText || 0) * 1000);
    const status = statusCode >= 200 && statusCode < 500 ? 'online' : 'offline';
    await sqlite(`
      UPDATE non_docker_projects
      SET status = ${sqlValue(status)},
          status_code = ${sqlValue(statusCode || null)},
          response_ms = ${sqlValue(responseMs || null)},
          last_checked_at = CURRENT_TIMESTAMP,
          last_error = '',
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ${project.id};
    `);
  } catch (error) {
    await sqlite(`
      UPDATE non_docker_projects
      SET status = 'offline',
          status_code = NULL,
          response_ms = NULL,
          last_checked_at = CURRENT_TIMESTAMP,
          last_error = ${sqlValue(error.message)},
          updated_at = CURRENT_TIMESTAMP
      WHERE id = ${project.id};
    `);
  }
}

async function checkNonDockerProjects() {
  const projects = await sqlite('SELECT id, domains, ports FROM non_docker_projects;', true);
  for (const project of projects) {
    await checkNonDockerProject(project);
  }
}

async function createNonDockerProject(body) {
  const nameLabel = String(body.nameLabel || body.label || '').trim();
  const domains = domainList(body.domains).join('\n');
  const ports = portList(body.ports).join('\n');
  const sourcePath = String(body.sourcePath || '').trim();
  if (!nameLabel) throw new Error('Name label wajib diisi');
  await sqlite(`
    INSERT INTO non_docker_projects (name_label, domains, ports, source_path)
    VALUES (${sqlValue(nameLabel)}, ${sqlValue(domains)}, ${sqlValue(ports)}, ${sqlValue(sourcePath)});
  `);
  const rows = await sqlite('SELECT id FROM non_docker_projects ORDER BY id DESC LIMIT 1;', true);
  const project = (await sqlite(`SELECT id, domains, ports FROM non_docker_projects WHERE id = ${rows[0].id};`, true))[0];
  await checkNonDockerProject(project);
  return { id: rows[0].id };
}

async function updateNonDockerProject(id, body) {
  const nameLabel = String(body.nameLabel || body.label || '').trim();
  const domains = domainList(body.domains).join('\n');
  const ports = portList(body.ports).join('\n');
  const sourcePath = String(body.sourcePath || '').trim();
  if (!Number.isInteger(id) || id <= 0) throw new Error('Non-Docker project id tidak valid');
  if (!nameLabel) throw new Error('Name label wajib diisi');
  await sqlite(`
    UPDATE non_docker_projects
    SET name_label = ${sqlValue(nameLabel)},
        domains = ${sqlValue(domains)},
        ports = ${sqlValue(ports)},
        source_path = ${sqlValue(sourcePath)},
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ${id};
  `);
  const project = (await sqlite(`SELECT id, domains, ports FROM non_docker_projects WHERE id = ${id};`, true))[0];
  if (!project) throw new Error('Non-Docker project tidak ditemukan');
  await checkNonDockerProject(project);
}

function sameDomainSet(a, b) {
  const left = [...new Set(a)].sort().join(',');
  const right = [...new Set(b)].sort().join(',');
  return left === right;
}

function inferForwardHost(proxyHosts) {
  if (PROXY_FORWARD_HOST) return PROXY_FORWARD_HOST;
  const counts = new Map();
  for (const host of proxyHosts) {
    const key = host.forwardHost;
    if (!key || key === 'host.docker.internal') continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'host.docker.internal';
}

async function ensureLetsEncryptCertificate(token, domains) {
  const certificates = await npmJson('/api/nginx/certificates', { token });
  const existing = certificates.find((certificate) => sameDomainSet(certificate.domain_names || [], domains));
  if (existing) return existing;
  return npmJson('/api/nginx/certificates', {
    token,
    method: 'POST',
    body: {
      provider: 'letsencrypt',
      nice_name: domains.join(', '),
      domain_names: domains,
      meta: {
        dns_challenge: false,
        key_type: 'ecdsa'
      }
    }
  });
}

async function assignProjectDomains(projectId, domains) {
  if (!domains.length) throw new Error('Minimal satu domain wajib diisi');
  await connectNpmToNetwork();
  const token = await npmToken();
  const [projects, proxyHostsRaw] = await Promise.all([listContainers(), listProxyHosts()]);
  const proxyHosts = proxyHostsRaw.map(normalizeProxyHost);
  const project = projects.find((item) => item.id === projectId || item.name === projectId);
  if (!project) throw new Error('Project tidak ditemukan');
  const matches = proxyHosts.filter((host) =>
    host.forwardHost === project.name ||
    project.hostPorts.includes(Number(host.forwardPort))
  );
  const selectedHost = matches[0];
  const certificate = await ensureLetsEncryptCertificate(token, domains);
  const payload = {
    domain_names: domains,
    forward_scheme: selectedHost?.scheme || 'http',
    forward_host: selectedHost?.forwardHost || inferForwardHost(proxyHosts),
    forward_port: Number(selectedHost?.forwardPort || project.hostPorts[0]),
    access_list_id: 0,
    certificate_id: certificate.id,
    ssl_forced: true,
    caching_enabled: false,
    block_exploits: true,
    allow_websocket_upgrade: true,
    http2_support: true,
    hsts_enabled: true,
    hsts_subdomains: false,
    trust_forwarded_proto: false,
    advanced_config: '',
    enabled: true,
    locations: []
  };
  if (!payload.forward_port) {
    throw new Error('Project belum punya host port, tidak bisa dibuat proxy host');
  }

  const proxyHost = selectedHost
    ? await npmJson(`/api/nginx/proxy-hosts/${selectedHost.id}`, { token, method: 'PUT', body: payload })
    : await npmJson('/api/nginx/proxy-hosts', { token, method: 'POST', body: payload });

  return { project, proxyHost, certificate };
}

async function upsertProjectLabel(projectId, label) {
  const projects = await listContainers();
  const project = projects.find((item) => item.id === projectId || item.name === projectId);
  if (!project) throw new Error('Project tidak ditemukan');
  await sqlite(`
    INSERT INTO project_meta (container_name, label, updated_at)
    VALUES (${sqlValue(project.name)}, ${sqlValue(label)}, CURRENT_TIMESTAMP)
    ON CONFLICT(container_name) DO UPDATE SET
      label = excluded.label,
      updated_at = CURRENT_TIMESTAMP;
  `);
  return { ...project, label, displayName: label || project.name };
}

function safeSourcePath(sourcePath) {
  const resolved = path.resolve(sourcePath || '');
  const blocked = new Set(['/', '/root', '/home', '/tmp', '/var', '/usr', '/etc', '/opt']);
  if (!resolved || blocked.has(resolved)) return null;
  if (resolved === __dirname || resolved.startsWith(`${__dirname}${path.sep}`)) return null;
  if (resolved.startsWith('/root/')) {
    return { hostPath: resolved, containerPath: resolved.replace(/^\/root/, '/host-root') };
  }
  if (resolved.startsWith('/home/')) {
    return { hostPath: resolved, containerPath: resolved.replace(/^\/home/, '/host-home') };
  }
  if (resolved.startsWith('/opt/')) {
    return { hostPath: resolved, containerPath: resolved.replace(/^\/opt/, '/host-opt') };
  }
  return null;
}

async function deleteProject(projectId, deleteSource) {
  const projects = await listContainers();
  const project = projects.find((item) => item.id === projectId || item.name === projectId);
  if (!project) throw new Error('Project tidak ditemukan');

  await docker(['rm', '-f', project.id]);

  await sqlite(`DELETE FROM project_meta WHERE container_name = ${sqlValue(project.name)};`);

  let deletedSource = null;
  if (deleteSource) {
    const sourcePath = safeSourcePath(project.composeWorkingDir);
    if (!sourcePath) throw new Error('Source path tidak aman atau tidak tersedia, container sudah dihapus tapi files tidak dihapus');
    await fs.promises.rm(sourcePath.containerPath, { recursive: true, force: true });
    deletedSource = sourcePath.hostPath;
  }

  return { project, deletedSource };
}

async function getProject(projectId) {
  const projects = await listContainers();
  const project = projects.find((item) => item.id === projectId || item.name === projectId);
  if (!project) throw new Error('Project tidak ditemukan');
  return project;
}

function safeHostFile(filePath) {
  const resolved = path.resolve(filePath || '');
  if (!resolved.startsWith('/root/') && !resolved.startsWith('/home/') && !resolved.startsWith('/opt/')) return null;
  if (resolved.includes('\0')) return null;
  return resolved;
}

function firstComposeFile(project) {
  const file = String(project.composeConfigFiles || '').split(',').map((item) => item.trim()).filter(Boolean)[0];
  return safeHostFile(file);
}

async function inspectProject(projectId) {
  const project = await getProject(projectId);
  const rows = JSON.parse(await docker(['inspect', project.id]));
  return { project, inspect: rows[0] || null };
}

async function statsProject(projectId) {
  const project = await getProject(projectId);
  const out = await docker(['stats', '--no-stream', '--format', '{{json .}}', project.id]);
  return { project, stats: JSON.parse(out || '{}') };
}

async function execProject(projectId, command) {
  const project = await getProject(projectId);
  if (!String(command || '').trim()) throw new Error('Command wajib diisi');
  const { stdout, stderr } = await execFileAsync(
    'docker',
    ['exec', project.id, 'sh', '-lc', String(command)],
    { timeout: 60000, maxBuffer: 5 * 1024 * 1024 }
  );
  return { project, output: `${stdout || ''}${stderr || ''}` };
}

async function startTerminalSession(projectId) {
  const project = await getProject(projectId);
  const id = crypto.randomBytes(12).toString('hex');
  const proc = spawn('docker', ['exec', '-i', project.id, 'sh'], {
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const session = {
    id,
    project: project.name,
    output: '',
    status: 'running',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    proc
  };
  const append = (chunk) => {
    session.output = `${session.output}${String(chunk)}`.slice(-300000);
    session.updatedAt = Date.now();
  };
  proc.stdout.on('data', append);
  proc.stderr.on('data', append);
  proc.on('exit', (code, signal) => {
    session.status = 'closed';
    append(`\n[terminal closed: ${signal || `exit ${code}`}]\n`);
  });
  proc.on('error', (error) => {
    session.status = 'failed';
    append(`\n[terminal error: ${error.message}]\n`);
  });
  terminalSessions.set(id, session);
  proc.stdin.write('pwd\n');
  return { id, project: project.name, status: session.status };
}

function terminalPublic(session) {
  return {
    id: session.id,
    project: session.project,
    status: session.status,
    output: session.output,
    updatedAt: session.updatedAt
  };
}

function terminalSession(id) {
  const session = terminalSessions.get(String(id || ''));
  if (!session) throw new Error('Terminal session tidak ditemukan');
  return session;
}

function writeTerminalSession(id, input) {
  const session = terminalSession(id);
  if (session.status !== 'running') throw new Error('Terminal session sudah ditutup');
  session.proc.stdin.write(String(input || ''));
  session.updatedAt = Date.now();
  return terminalPublic(session);
}

function closeTerminalSession(id) {
  const session = terminalSession(id);
  if (session.status === 'running') {
    session.proc.stdin.end('exit\n');
    session.status = 'closing';
  }
  return terminalPublic(session);
}

async function readComposeProject(projectId) {
  const project = await getProject(projectId);
  const file = firstComposeFile(project);
  if (!file) throw new Error('Compose file tidak tersedia untuk project ini');
  const content = await fs.promises.readFile(file, 'utf8');
  return { project, file, content };
}

async function saveComposeProject(projectId, content, deploy) {
  const project = await getProject(projectId);
  const file = firstComposeFile(project);
  if (!file) throw new Error('Compose file tidak tersedia untuk project ini');
  await fs.promises.writeFile(file, String(content || ''), 'utf8');
  let deployOutput = '';
  if (deploy) {
    const args = ['compose', '-f', file];
    if (project.composeWorkingDir) args.push('--project-directory', project.composeWorkingDir);
    args.push('up', '-d', project.composeService || project.name);
    deployOutput = await dockerCombined(args);
  }
  return { project, file, deployOutput };
}

async function projectGitDirectory(project) {
  const directory = safeHostFile(project.composeWorkingDir);
  if (!directory) throw new Error('Source directory tidak tersedia untuk Git');
  const stat = await fs.promises.stat(directory).catch(() => null);
  if (!stat?.isDirectory()) throw new Error('Source directory tidak ditemukan');
  return directory;
}

async function gitCommand(directory, args) {
  const { stdout, stderr } = await execFileAsync('git', ['-C', directory, ...args], {
    timeout: 120000,
    maxBuffer: 5 * 1024 * 1024
  });
  return `${stdout || ''}${stderr || ''}`.trim();
}

function safeGitRemote(remote) {
  const value = String(remote || '').trim();
  if (!value) return '';
  try {
    const parsed = new URL(value);
    parsed.username = '';
    parsed.password = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return value.replace(/\/\/[^/@\s]+@/, '//***@');
  }
}

async function gitSummary(projectId) {
  const project = await getProject(projectId);
  const sourcePath = await projectGitDirectory(project);
  try {
    await gitCommand(sourcePath, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    return { project, sourcePath, isRepo: false, history: [] };
  }
  const [branch, sha, message, remote, dirty, history] = await Promise.all([
    gitCommand(sourcePath, ['branch', '--show-current']).catch(() => ''),
    gitCommand(sourcePath, ['rev-parse', '--short=12', 'HEAD']).catch(() => ''),
    gitCommand(sourcePath, ['log', '-1', '--pretty=%s']).catch(() => ''),
    gitCommand(sourcePath, ['remote', 'get-url', 'origin']).catch(() => ''),
    gitCommand(sourcePath, ['status', '--porcelain']).catch(() => ''),
    sqlite(`
      SELECT action, commit_sha AS commitSha, branch, detail, created_at AS createdAt
      FROM project_deploy_history
      WHERE container_name = ${sqlValue(project.name)}
      ORDER BY id DESC LIMIT 12;
    `, true)
  ]);
  return {
    project,
    sourcePath,
    isRepo: true,
    branch: branch || '(detached)',
    commitSha: sha,
    lastCommit: message,
    remote: safeGitRemote(remote),
    dirty: Boolean(dirty),
    changedFiles: dirty ? dirty.split('\n').filter(Boolean) : [],
    history
  };
}

async function recordProjectDeployment(project, action, detail, user) {
  const sourcePath = await projectGitDirectory(project);
  const [commitSha, branch] = await Promise.all([
    gitCommand(sourcePath, ['rev-parse', '--short=12', 'HEAD']).catch(() => ''),
    gitCommand(sourcePath, ['branch', '--show-current']).catch(() => '')
  ]);
  await sqlite(`
    INSERT INTO project_deploy_history (container_name, action, commit_sha, branch, detail, created_by)
    VALUES (
      ${sqlValue(project.name)}, ${sqlValue(action)}, ${sqlValue(commitSha)},
      ${sqlValue(branch)}, ${sqlValue(String(detail || '').slice(0, 2000))}, ${sqlValue(user?.id || null)}
    );
  `);
}

async function pullProjectGit(projectId, user) {
  const project = await getProject(projectId);
  const sourcePath = await projectGitDirectory(project);
  const output = await gitCommand(sourcePath, ['pull', '--ff-only']);
  await recordProjectDeployment(project, 'PULL', output || 'Already up to date.', user);
  await logActivity(user, 'project.git.pull', project.name, output || 'Already up to date.');
  return { output, git: await gitSummary(projectId) };
}

async function deployProjectGit(projectId, user) {
  const project = await getProject(projectId);
  const file = firstComposeFile(project);
  if (!file) throw new Error('Compose file tidak tersedia untuk deploy project ini');
  const args = ['compose', '-f', file];
  if (project.composeWorkingDir) args.push('--project-directory', project.composeWorkingDir);
  args.push('up', '-d', project.composeService || project.name);
  const output = await dockerCombined(args);
  await recordProjectDeployment(project, 'DEPLOY', output || 'Compose deployment completed.', user);
  await logActivity(user, 'project.git.deploy', project.name, output || 'Compose deployment completed.');
  return { output, git: await gitSummary(projectId) };
}

function parseMemInfo(content) {
  const values = Object.fromEntries(
    content
      .split('\n')
      .map((line) => line.match(/^(\w+):\s+(\d+)/))
      .filter(Boolean)
      .map((match) => [match[1], Number(match[2]) * 1024])
  );
  const total = values.MemTotal || 0;
  const available = values.MemAvailable || values.MemFree || 0;
  const used = Math.max(total - available, 0);
  return {
    total,
    available,
    used,
    usedPercent: total ? Math.round((used / total) * 100) : 0
  };
}

function parseDfLine(out) {
  const line = out.trim().split('\n').filter(Boolean).at(-1);
  if (!line) return null;
  const parts = line.trim().split(/\s+/);
  const usedPercent = Number(String(parts[4] || '').replace('%', '')) || 0;
  return {
    filesystem: parts[0] || '',
    size: Number(parts[1] || 0) * 1024,
    used: Number(parts[2] || 0) * 1024,
    available: Number(parts[3] || 0) * 1024,
    usedPercent,
    mount: parts[5] || ''
  };
}

async function dockerSystemDf() {
  try {
    const out = await docker(['system', 'df', '--format', '{{json .}}']);
    return Object.fromEntries(
      parseDockerJsonLines(out).map((row) => [
        String(row.Type || '').toLowerCase().replace(/\s+/g, '_'),
        {
          total: row.TotalCount,
          active: row.Active,
          size: row.Size,
          reclaimable: row.Reclaimable
        }
      ])
    );
  } catch (error) {
    return { error: error.message };
  }
}

async function systemHealth(visibleProjects) {
  const cores = os.cpus().length;
  const loadAverage = os.loadavg().map((value) => Number(value.toFixed(2)));
  const loadPercent = cores ? Math.min(100, Math.round((loadAverage[0] / cores) * 100)) : 0;
  const [memInfo, dfOut, dockerDf] = await Promise.all([
    fs.promises.readFile('/proc/meminfo', 'utf8').then(parseMemInfo),
    execFileAsync('df', ['-Pk', fs.existsSync('/host-root') ? '/host-root' : '/'])
      .then(({ stdout }) => stdout),
    dockerSystemDf()
  ]);
  const disk = parseDfLine(dfOut);
  const running = visibleProjects.filter((project) => project.state === 'running').length;
  return {
    cpu: {
      percent: loadPercent,
      cores,
      loadAverage,
      mode: 'load-average'
    },
    memory: memInfo,
    disk,
    docker: {
      containers: {
        total: visibleProjects.length,
        running,
        stopped: visibleProjects.length - running
      },
      images: dockerDf.images || null,
      volumes: dockerDf.local_volumes || null,
      buildCache: dockerDf.build_cache || null,
      error: dockerDf.error || null
    }
  };
}

async function dashboardStats() {
  const [projectResult, images, networks, volumes] = await Promise.all([
    listContainersWithDomains(),
    listImages(),
    listNetworks(),
    listVolumes()
  ]);
  const { projects, proxyError } = projectResult;
  const visibleProjects = projects.filter((project) => !project.dependency);
  const running = visibleProjects.filter((project) => project.state === 'running').length;
  const proxyHosts = visibleProjects.flatMap((project) => project.proxyHosts || []);
  const [health, activityLogs] = await Promise.all([
    systemHealth(visibleProjects),
    listActivityLogs()
  ]);
  return {
    counts: {
      projects: visibleProjects.length,
      running,
      stopped: visibleProjects.length - running,
      images: images.length,
      networks: networks.length,
      volumes: volumes.length,
      proxyHosts: proxyHosts.length
    },
    systemHealth: health,
    activityLogs,
    proxyError
  };
}

function splitValues(value) {
  return String(value || '').split(/[\s,]+/).map((item) => item.trim()).filter(Boolean);
}

async function listeningPorts() {
  const out = await shellOutput("ss -ltnpH | awk '{print $4\" \"$6}' | sed -E 's/.*:([0-9]+) /\\1 /' | sort -n | uniq", 10000).catch(() => '');
  return out.split('\n').filter(Boolean).map((line) => {
    const [port, ...rest] = line.trim().split(/\s+/);
    return { port: Number(port), process: rest.join(' ') };
  }).filter((item) => item.port);
}

async function systemdServices() {
  const out = await shellOutput("systemctl list-units --type=service --state=running --no-legend --no-pager | awk '{print $1}'", 10000).catch(() => '');
  return out.split('\n').map((item) => item.trim()).filter(Boolean);
}

async function pm2Processes() {
  const out = await shellOutput('pm2 jlist 2>/dev/null || true', 10000).catch(() => '[]');
  try {
    return JSON.parse(out || '[]').map((item) => ({
      name: item.name,
      pid: item.pid,
      status: item.pm2_env?.status,
      cwd: item.pm2_env?.pm_cwd,
      script: item.pm2_env?.pm_exec_path
    }));
  } catch {
    return [];
  }
}

async function sourceCandidates() {
  const out = await shellOutput(
    "find /root /home /opt /var/www /srv -maxdepth 3 \\( -name .git -o -name docker-compose.yml -o -name docker-compose.yaml -o -name compose.yaml -o -name package.json -o -name pyproject.toml -o -name composer.json -o -name artisan -o -name manage.py \\) 2>/dev/null | sort",
    20000
  ).catch(() => '');
  const dirs = new Set();
  out.split('\n').filter(Boolean).forEach((file) => {
    dirs.add(file.endsWith('/.git') ? path.dirname(file) : path.dirname(file));
  });
  return [...dirs].filter((dir) => !dir.includes('/node_modules/')).slice(0, 300);
}

function projectOwnership(project, proxyHosts = []) {
  const ports = project.hostPorts || splitValues(project.ports).map(Number).filter(Boolean);
  const domains = project.domains || splitValues(project.domains);
  return {
    id: project.id,
    name: project.displayName || project.name || project.nameLabel,
    type: project.nameLabel ? 'non-docker' : 'docker',
    source: project.composeWorkingDir || project.sourcePath || '',
    container: project.name || '',
    image: project.image || '',
    composeFile: project.composeConfigFiles || '',
    ports,
    domains,
    proxyHosts: proxyHosts.filter((host) =>
      (host.domains || host.domain_names || []).some((domain) => domains.includes(domain)) ||
      ports.includes(Number(host.forwardPort || host.forward_port))
    ),
    systemd: [],
    pm2: [],
    cron: []
  };
}

async function ownershipMap() {
  const [{ projects: dockerProjects }, nonDockerProjects, rawProxyHosts, services, pm2, ports] = await Promise.all([
    listContainersWithDomains(),
    listNonDockerProjects(),
    listProxyHosts().catch(() => []),
    systemdServices(),
    pm2Processes(),
    listeningPorts()
  ]);
  const proxyHosts = rawProxyHosts.map((host) => host.forwardHost ? host : normalizeProxyHost(host));
  const owned = [
    ...dockerProjects.filter((project) => !project.dependency).map((project) => projectOwnership(project, proxyHosts)),
    ...nonDockerProjects.map((project) => projectOwnership(project, proxyHosts))
  ];
  for (const item of owned) {
    const source = item.source || '';
    item.systemd = services.filter((service) => source && service.toLowerCase().includes(path.basename(source).toLowerCase()));
    item.pm2 = pm2.filter((proc) => source && String(proc.cwd || '').startsWith(source));
    item.listeningPorts = ports.filter((port) => item.ports.includes(port.port));
  }
  return { ownership: owned, services, pm2, listeningPorts: ports, proxyHosts };
}

async function discoveryReport() {
  const [{ ownership, listeningPorts: ports, proxyHosts }, sources] = await Promise.all([
    ownershipMap(),
    sourceCandidates()
  ]);
  const ownedPorts = new Set(ownership.flatMap((item) => item.ports.map(Number)));
  const ownedDomains = new Set(ownership.flatMap((item) => item.domains));
  const ownedSources = new Set(ownership.map((item) => item.source).filter(Boolean));
  const ignoredPorts = new Set([53, 80, 81, 443, 631, 2212]);
  const candidates = [];
  for (const port of ports) {
    if (ignoredPorts.has(port.port) || ownedPorts.has(port.port)) continue;
    candidates.push({
      id: `port-${port.port}`,
      kind: 'listening-port',
      name: `Port ${port.port}`,
      ports: [port.port],
      sourcePath: '',
      domains: [],
      reason: port.process || 'Listening port not mapped to project'
    });
  }
  for (const host of proxyHosts) {
    const domains = host.domains || host.domain_names || [];
    const port = Number(host.forwardPort || host.forward_port);
    if (domains.some((domain) => ownedDomains.has(domain)) || ownedPorts.has(port)) continue;
    candidates.push({
      id: `proxy-${host.id}`,
      kind: 'stale-proxy',
      name: domains.join(', ') || `Proxy ${host.id}`,
      ports: port ? [port] : [],
      domains,
      sourcePath: '',
      reason: `${host.forwardHost || host.forward_host}:${port} not mapped to project`
    });
  }
  for (const source of sources) {
    if ([...ownedSources].some((owned) => owned === source || source.startsWith(`${owned}${path.sep}`))) continue;
    candidates.push({
      id: `source-${crypto.createHash('sha1').update(source).digest('hex').slice(0, 10)}`,
      kind: 'source-only',
      name: path.basename(source),
      ports: [],
      domains: [],
      sourcePath: source,
      reason: 'Source folder detected but not mapped to project'
    });
  }
  return { candidates: candidates.slice(0, 120), ownership };
}

async function healthMonitor(sendAlerts = false) {
  const [{ projects: dockerProjects }, nonDockerProjects] = await Promise.all([
    listContainersWithDomains(),
    listNonDockerProjects()
  ]);
  const issues = [];
  dockerProjects.filter((project) => !project.dependency).forEach((project) => {
    if (project.state !== 'running') issues.push({ level: 'critical', title: `${project.displayName || project.name} stopped`, detail: project.status || project.state });
    if (/unhealthy/i.test(project.status || '')) issues.push({ level: 'critical', title: `${project.displayName || project.name} unhealthy`, detail: project.status });
  });
  nonDockerProjects.forEach((project) => {
    if (project.status === 'offline') issues.push({ level: 'critical', title: `${project.nameLabel} offline`, detail: project.lastError || `HTTP ${project.statusCode || '-'}` });
  });
  issues.forEach((issue) => {
    issue.alertKey = healthAlertKey(issue);
  });
  if (sendAlerts) {
    const activeKeys = issues.filter((issue) => !/terraria/i.test(`${issue.title} ${issue.detail}`)).map((issue) => issue.alertKey);
    if (activeKeys.length) {
      await sqlite(`
        UPDATE alert_events
        SET resolved_at = CURRENT_TIMESTAMP
        WHERE resolved_at IS NULL
          AND alert_key NOT IN (${activeKeys.map(sqlValue).join(', ')});
      `);
    } else {
      await sqlite(`
        UPDATE alert_events
        SET resolved_at = CURRENT_TIMESTAMP
        WHERE resolved_at IS NULL;
      `);
    }
    for (const issue of issues.slice(0, 20)) {
      if (/terraria/i.test(`${issue.title} ${issue.detail}`)) continue;
      await sendDiscordAlert(issue.title, issue.detail, issue.level, issue.alertKey);
    }
  }
  return { ok: issues.length === 0, issues, checkedAt: new Date().toISOString(), discordConfigured: Boolean(DISCORD_WEBHOOK_URL) };
}

async function deletePlan(projectId, deleteSource = false) {
  const project = await getProject(projectId);
  const source = safeSourcePath(project.composeWorkingDir);
  const rawProxyHosts = await listProxyHosts().catch(() => []);
  const proxyHosts = rawProxyHosts.map(normalizeProxyHost).filter((host) =>
    host.forwardHost === project.name || (project.hostPorts || []).includes(Number(host.forwardPort))
  );
  return {
    project: project.displayName || project.name,
    items: [
      { type: 'container', value: project.name, action: 'remove' },
      { type: 'image', value: project.image, action: 'keep' },
      { type: 'compose', value: project.composeConfigFiles || '-', action: 'keep' },
      { type: 'source', value: project.composeWorkingDir || '-', action: deleteSource && source ? 'delete' : 'keep' },
      ...proxyHosts.map((host) => ({ type: 'proxy', value: `${host.domains.join(', ')} -> ${host.forwardHost}:${host.forwardPort}`, action: 'keep' }))
    ],
    safeSource: Boolean(source)
  };
}

async function diagnoseProject(projectId) {
  const project = await getProject(projectId);
  const checks = [];
  checks.push({ name: 'container', ok: project.state === 'running', detail: `${project.state} / ${project.status}` });
  checks.push({ name: 'source', ok: Boolean(project.composeWorkingDir && fs.existsSync(project.composeWorkingDir)), detail: project.composeWorkingDir || 'No source path' });
  for (const port of project.hostPorts || []) {
    const out = await shellOutput(`ss -ltnH 'sport = :${Number(port)}' | head -1`, 5000).catch(() => '');
    checks.push({ name: `port ${port}`, ok: Boolean(out.trim()), detail: out.trim() || 'not listening' });
  }
  for (const domain of project.domains || []) {
    const start = Date.now();
    try {
      const response = await fetch(`https://${domain}`, { method: 'HEAD', redirect: 'manual' });
      checks.push({ name: `domain ${domain}`, ok: response.status < 500, detail: `HTTP ${response.status} / ${Date.now() - start}ms` });
    } catch (error) {
      checks.push({ name: `domain ${domain}`, ok: false, detail: error.message });
    }
  }
  const logs = await docker(['logs', '--tail', '40', project.id]).catch((error) => error.message);
  return { project, checks, logs };
}

function aiProjectPrompt(project) {
  return [
    `Analyze project [[${project.contextCode || project.name}]].`,
    'Use the Project Manager context to inspect source, ports, domains, logs, git status, and runtime health.',
    `Project: ${project.displayName || project.name}`,
    `Source: ${project.composeWorkingDir || 'Unknown'}`,
    `Ports: ${(project.hostPorts || []).join(', ') || project.ports || '-'}`,
    `Domains: ${(project.domains || []).join(', ') || '-'}`,
    'Give concrete findings and safe next steps.'
  ].join('\n');
}

async function ensureNetwork() {
  try {
    await docker(['network', 'inspect', 'pm_public']);
  } catch {
    await docker(['network', 'create', 'pm_public']);
  }
}

async function connectNpmToNetwork() {
  const out = await docker(['ps', '--format', '{{json .}}']);
  const containers = out.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const candidates = containers.filter((c) =>
    (NPM_CONTAINER && c.Names === NPM_CONTAINER) ||
    String(c.Image || '').includes('nginx-proxy-manager')
  );

  for (const container of candidates) {
    try {
      await docker(['network', 'connect', 'pm_public', container.Names]);
    } catch (error) {
      if (!String(error.stderr || error.message).includes('already exists')) throw error;
    }
  }
}

async function npmToken() {
  if (!NPM_EMAIL || !NPM_PASSWORD) {
    throw new Error('NPM_EMAIL/NPM_PASSWORD belum diset');
  }

  const response = await fetch(`${NPM_URL}/api/tokens`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: NPM_EMAIL, secret: NPM_PASSWORD })
  });

  if (!response.ok) {
    if (response.status === 400 || response.status === 401) {
      throw new Error('Login NPM gagal: cek NPM_EMAIL dan NPM_PASSWORD di .env');
    }
    throw new Error(`Login NPM gagal: HTTP ${response.status}`);
  }

  const data = await response.json();
  if (!data.token) throw new Error('Token NPM tidak ditemukan');
  return data.token;
}

async function createProxyHost(domain, forwardHost, forwardPort) {
  return createSslProxyHost([domain], forwardHost, forwardPort);
}

async function createSslProxyHost(domains, forwardHost, forwardPort) {
  const cleanDomains = Array.isArray(domains) ? domains : domainList(domains);
  if (!cleanDomains.length) throw new Error('Minimal satu domain wajib diisi');
  if (!String(forwardHost || '').trim()) throw new Error('Forward Hostname / IP wajib diisi');
  if (!Number(forwardPort)) throw new Error('Forward port wajib diisi');
  await connectNpmToNetwork();
  const token = await npmToken();
  const certificate = await ensureLetsEncryptCertificate(token, cleanDomains);
  const payload = {
    domain_names: cleanDomains,
    forward_scheme: 'http',
    forward_host: String(forwardHost).trim(),
    forward_port: Number(forwardPort),
    access_list_id: 0,
    certificate_id: certificate.id,
    ssl_forced: true,
    caching_enabled: false,
    block_exploits: true,
    allow_websocket_upgrade: true,
    http2_support: true,
    hsts_enabled: true,
    hsts_subdomains: false,
    trust_forwarded_proto: false,
    advanced_config: '',
    enabled: true,
    locations: []
  };
  const proxyHost = await npmJson('/api/nginx/proxy-hosts', { token, method: 'POST', body: payload });
  return { proxyHost, certificate };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 50 * 1024 * 1024) reject(new Error('Payload terlalu besar'));
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error('JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      chunks.push(chunk);
      size += chunk.length;
      if (size > 20 * 1024 * 1024) reject(new Error('Payload terlalu besar'));
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function codexRemotePath(pathname) {
  const suffix = pathname.replace(/^\/api\/codex/, '') || '/';
  if (suffix === '/' || suffix === '/meta') return suffix;
  if (
    suffix.startsWith('/api/') ||
    suffix.startsWith('/v1') ||
    suffix.startsWith('/zo/') ||
    suffix.startsWith('/claude/') ||
    suffix.startsWith('/auth/') ||
    suffix === '/healthz'
  ) {
    return suffix;
  }
  return `/api${suffix}`;
}

async function commandText(command, args) {
  try {
    const { stdout } = await execFileAsync(command, args, { timeout: 5000 });
    return String(stdout || '').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return `${command} unavailable in container`;
    return String(error.stdout || error.stderr || error.message || '').trim();
  }
}

async function codexMeta() {
  const healthStart = Date.now();
  let health = { ok: false, error: '' };
  try {
    const response = await fetch(`${CODEXSESS_BASE_URL}/healthz`, { redirect: 'manual' });
    health = { ok: response.ok, status: response.status, responseMs: Date.now() - healthStart };
  } catch (error) {
    health = { ok: false, error: error.message, responseMs: Date.now() - healthStart };
  }

  const [serviceStatus, binaryStat, sourceStat] = await Promise.all([
    commandText('systemctl', ['is-active', CODEXSESS_SERVICE]),
    fs.promises.stat(CODEXSESS_BINARY).then((stat) => ({
      exists: true,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString()
    })).catch((error) => ({ exists: false, error: error.message })),
    fs.promises.stat(CODEXSESS_SOURCE_PATH).then((stat) => ({
      exists: true,
      modifiedAt: stat.mtime.toISOString()
    })).catch((error) => ({ exists: false, error: error.message }))
  ]);

  return {
    publicUrl: CODEXSESS_PUBLIC_URL,
    baseUrl: CODEXSESS_BASE_URL,
    sourcePath: CODEXSESS_SOURCE_PATH,
    service: CODEXSESS_SERVICE,
    serviceStatus,
    binary: CODEXSESS_BINARY,
    binaryStat,
    sourceStat,
    health
  };
}

async function proxyCodex(req, res, pathname) {
  const remotePath = codexRemotePath(pathname);
  if (remotePath === '/meta') return sendJson(res, 200, { meta: await codexMeta() });

  const url = new URL(req.url, `http://${req.headers.host}`);
  const target = `${CODEXSESS_BASE_URL}${remotePath}${url.search || ''}`;
  const rawBody = ['GET', 'HEAD'].includes(req.method) ? undefined : await readRawBody(req);
  const headers = {};
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  if (req.headers.accept) headers.accept = req.headers.accept;
  if (CODEXSESS_INTERNAL_TOKEN) headers['x-codexsess-internal-token'] = CODEXSESS_INTERNAL_TOKEN;

  const response = await fetch(target, {
    method: req.method,
    headers,
    body: rawBody,
    redirect: 'manual'
  });

  const location = response.headers.get('location') || '';
  if (response.status >= 300 && response.status < 400 && location.includes('/auth/login')) {
    return sendJson(res, 401, {
      error: 'CodexSess auth required',
      loginUrl: `${CODEXSESS_PUBLIC_URL}${location.startsWith('/') ? location : `/auth/login`}`
    });
  }

  const contentType = response.headers.get('content-type') || 'application/json; charset=utf-8';
  const buffer = Buffer.from(await response.arrayBuffer());
  res.writeHead(response.status, { 'Content-Type': contentType });
  res.end(buffer);
}

async function proxyCodexWebSocket(req, socket, head) {
  const user = await currentUser(req);
  if (!user) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  const base = new URL(CODEXSESS_BASE_URL);
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const requestHeaders = {
    ...req.headers,
    host: base.host,
    'x-forwarded-host': forwardedHost,
    'x-codexsess-internal-token': CODEXSESS_INTERNAL_TOKEN
  };
  delete requestHeaders.cookie;

  const upstream = http.request({
    host: base.hostname,
    port: base.port || 80,
    path: '/api/coding/ws',
    method: 'GET',
    headers: requestHeaders
  });

  upstream.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
    socket.write(
      `HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}\r\n` +
      Object.entries(upstreamRes.headers)
        .map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : value}`)
        .join('\r\n') +
      '\r\n\r\n'
    );
    if (upstreamHead && upstreamHead.length) socket.write(upstreamHead);
    if (head && head.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });

  upstream.on('response', (upstreamRes) => {
    socket.write(`HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}\r\nConnection: close\r\n\r\n`);
    upstreamRes.resume();
    socket.destroy();
  });

  upstream.on('error', () => {
    socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    socket.destroy();
  });

  upstream.end();
}

function trimCodexChatJobs() {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [id, job] of codexChatJobs.entries()) {
    if ((job.updatedAt || job.createdAt || 0) < cutoff) codexChatJobs.delete(id);
  }
}

function codexHeaders() {
  const headers = { 'Content-Type': 'application/json' };
  if (CODEXSESS_INTERNAL_TOKEN) headers['X-CodexSess-Internal-Token'] = CODEXSESS_INTERNAL_TOKEN;
  return headers;
}

function startCodexChatJob(payload) {
  trimCodexChatJobs();
  const id = crypto.randomBytes(12).toString('hex');
  const now = Date.now();
  codexChatJobs.set(id, {
    id,
    status: 'running',
    sessionId: payload.session_id,
    createdAt: now,
    updatedAt: now,
    error: ''
  });

  fetch(`${CODEXSESS_BASE_URL}/api/coding/chat`, {
    method: 'POST',
    headers: codexHeaders(),
    body: JSON.stringify(payload)
  })
    .then(async (response) => {
      const contentType = response.headers.get('content-type') || '';
      const body = contentType.includes('application/json') ? await response.json() : { error: await response.text() };
      const job = codexChatJobs.get(id);
      if (!job) return;
      if (!response.ok) {
        job.status = 'failed';
        job.error = body.error || body.message || JSON.stringify(body);
      } else {
        job.status = 'done';
        job.result = body;
      }
      job.updatedAt = Date.now();
    })
    .catch((error) => {
      const job = codexChatJobs.get(id);
      if (!job) return;
      job.status = 'failed';
      job.error = error.message;
      job.updatedAt = Date.now();
    });

  return codexChatJobs.get(id);
}

async function codexJson(endpoint, options = {}) {
  const response = await fetch(`${CODEXSESS_BASE_URL}${endpoint}`, {
    method: options.method || 'GET',
    headers: codexHeaders(),
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const contentType = response.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await response.json() : { error: await response.text() };
  if (!response.ok) {
    const message = body.error?.message || body.error || body.message || `CodexSess HTTP ${response.status}`;
    const error = new Error(String(message));
    error.status = response.status;
    throw error;
  }
  return body;
}

async function listCodexQueue(sessionId) {
  return sqlite(`
    SELECT id, session_id AS sessionId, preview, context_notice AS contextNotice,
      attachment_count AS attachmentCount, status, error, created_at AS createdAt,
      updated_at AS updatedAt
    FROM codex_chat_queue
    WHERE session_id = ${sqlValue(sessionId)}
      AND status IN ('waiting', 'sending', 'failed')
    ORDER BY created_at ASC, id ASC;
  `, true);
}

async function queueCodexMessage(body, user) {
  const payload = body.payload || {};
  const sessionId = String(payload.session_id || body.sessionId || '').trim();
  const content = String(payload.content || '').trim();
  const hasAttachments = Array.isArray(payload.attachments) && payload.attachments.length > 0;
  if (!sessionId || (!content && !hasAttachments)) throw new Error('session_id dan content/file wajib diisi');
  const id = crypto.randomBytes(12).toString('hex');
  const payloadPath = path.join(CODEX_QUEUE_DIR, `${id}.json`);
  const preview = String(body.preview || content || '[File attachment]').replace(/\s+/g, ' ').trim().slice(0, 220);
  const contextNotice = String(body.contextNotice || '').trim().slice(0, 220);
  await fs.promises.mkdir(CODEX_QUEUE_DIR, { recursive: true });
  await fs.promises.writeFile(payloadPath, JSON.stringify(payload), { encoding: 'utf8', mode: 0o600 });
  await sqlite(`
    INSERT INTO codex_chat_queue (
      id, session_id, payload_json, preview, context_notice, attachment_count, created_by
    ) VALUES (
      ${sqlValue(id)},
      ${sqlValue(sessionId)},
      ${sqlValue(payloadPath)},
      ${sqlValue(preview)},
      ${sqlValue(contextNotice)},
      ${Array.isArray(payload.attachments) ? payload.attachments.length : 0},
      ${sqlValue(user?.id || null)}
    );
  `);
  await logActivity(user, 'codex.chat.queue', sessionId, preview);
  processPersistentCodexQueue().catch(() => {});
  return { id, sessionId };
}

async function retryCodexQueueItem(id, user) {
  await sqlite(`
    UPDATE codex_chat_queue
    SET status = 'waiting', error = '', updated_at = CURRENT_TIMESTAMP
    WHERE id = ${sqlValue(id)} AND status = 'failed';
  `);
  await logActivity(user, 'codex.chat.queue.retry', id, 'Retry queued message');
  processPersistentCodexQueue().catch(() => {});
}

async function removeCodexQueueItem(id, user) {
  const rows = await sqlite(`
    SELECT payload_json AS payloadPath FROM codex_chat_queue
    WHERE id = ${sqlValue(id)} AND status IN ('waiting', 'failed') LIMIT 1;
  `, true);
  await sqlite(`
    DELETE FROM codex_chat_queue
    WHERE id = ${sqlValue(id)} AND status IN ('waiting', 'failed');
  `);
  if (rows[0]?.payloadPath) await fs.promises.rm(rows[0].payloadPath, { force: true }).catch(() => {});
  await logActivity(user, 'codex.chat.queue.remove', id, 'Removed queued message');
}

async function clearCodexQueue(sessionId, user) {
  const rows = await sqlite(`
    SELECT payload_json AS payloadPath FROM codex_chat_queue
    WHERE session_id = ${sqlValue(sessionId)} AND status IN ('waiting', 'failed');
  `, true);
  await sqlite(`
    DELETE FROM codex_chat_queue
    WHERE session_id = ${sqlValue(sessionId)} AND status IN ('waiting', 'failed');
  `);
  await Promise.all(rows.map((row) => fs.promises.rm(row.payloadPath, { force: true }).catch(() => {})));
  await logActivity(user, 'codex.chat.queue.clear', sessionId, 'Cleared waiting messages');
}

async function runCodexQueueSession(item) {
  const sessionId = item.session_id;
  if (processingCodexQueueSessions.has(sessionId)) return;
  processingCodexQueueSessions.add(sessionId);
  try {
    const runtime = await codexJson(`/api/coding/runtime/status?session_id=${encodeURIComponent(sessionId)}`);
    if (runtime.in_flight) return;
    await sqlite(`
      UPDATE codex_chat_queue
      SET status = 'sending', error = '', updated_at = CURRENT_TIMESTAMP
      WHERE id = ${sqlValue(item.id)} AND status = 'waiting';
    `);
    try {
      const payload = JSON.parse(await fs.promises.readFile(item.payload_json, 'utf8'));
      await codexJson('/api/coding/chat', { method: 'POST', body: payload });
      await sqlite(`
        UPDATE codex_chat_queue
        SET status = 'done', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
        WHERE id = ${sqlValue(item.id)};
      `);
      await fs.promises.rm(item.payload_json, { force: true }).catch(() => {});
    } catch (error) {
      const busy = error.status === 409 || /busy|running|in.?flight|active/i.test(error.message);
      await sqlite(`
        UPDATE codex_chat_queue
        SET status = ${sqlValue(busy ? 'waiting' : 'failed')},
          error = ${sqlValue(busy ? '' : error.message)},
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ${sqlValue(item.id)};
      `);
    }
  } catch {
    // CodexSess can be unavailable briefly; retain waiting messages for the next tick.
  } finally {
    processingCodexQueueSessions.delete(sessionId);
  }
}

async function processPersistentCodexQueue() {
  const waiting = await sqlite(`
    SELECT queue.id, queue.session_id, queue.payload_json
    FROM codex_chat_queue queue
    JOIN (
      SELECT session_id, MIN(created_at) AS created_at
      FROM codex_chat_queue
      WHERE status = 'waiting'
      GROUP BY session_id
    ) oldest ON oldest.session_id = queue.session_id AND oldest.created_at = queue.created_at
    WHERE queue.status = 'waiting'
    ORDER BY queue.created_at ASC;
  `, true);
  await Promise.all(waiting.map((item) => runCodexQueueSession(item)));
}

function startCodexQueueWorker() {
  if (codexQueueTimer) return;
  codexQueueTimer = setInterval(() => {
    processPersistentCodexQueue().catch((error) => console.error('codex queue worker:', error.message));
  }, 2500);
  processPersistentCodexQueue().catch(() => {});
}

function serveStatic(req, res) {
  const pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  const root = path.join(__dirname, 'public');
  const filePath = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(root)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }

    const ext = path.extname(filePath);
    const types = {
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
      '.html': 'text/html; charset=utf-8'
    };
    const type = types[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type });
    res.end(content);
  });
}

async function handleApi(req, res, pathname) {
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const rows = await sqlite(`SELECT * FROM users WHERE email = ${sqlValue(email)} LIMIT 1;`, true);
    const user = rows[0];
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendJson(res, 401, { error: 'Email atau password salah' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    await sqlite(`
      INSERT INTO sessions (token, user_id, expires_at)
      VALUES (${sqlValue(token)}, ${user.id}, datetime('now', '+7 days'));
    `);
    setSessionCookie(res, token);
    await logActivity(user, 'auth.login', user.email, 'Login sukses');
    return sendJson(res, 200, { user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  }

  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    const user = await currentUser(req);
    const token = parseCookies(req).pm_session;
    if (token) await sqlite(`DELETE FROM sessions WHERE token = ${sqlValue(token)};`);
    clearSessionCookie(res);
    if (user) await logActivity(user, 'auth.logout', user.email, 'Logout');
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/auth/me') {
    const user = await currentUser(req);
    return sendJson(res, 200, { user });
  }

  const user = await requireAuth(req, res);
  if (!user) return;

  if (pathname === '/api/codex/meta' || pathname.startsWith('/api/codex/')) {
    return proxyCodex(req, res, pathname);
  }

  if (req.method === 'GET' && pathname === '/api/codex-chat/queue') {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const sessionId = String(url.searchParams.get('sessionId') || '').trim();
    if (!sessionId) return sendJson(res, 400, { error: 'sessionId wajib diisi' });
    return sendJson(res, 200, { queue: await listCodexQueue(sessionId) });
  }

  if (req.method === 'POST' && pathname === '/api/codex-chat/queue') {
    const queued = await queueCodexMessage(await readBody(req), user);
    return sendJson(res, 201, { ok: true, queued });
  }

  if (req.method === 'DELETE' && pathname === '/api/codex-chat/queue') {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const sessionId = String(url.searchParams.get('sessionId') || '').trim();
    if (!sessionId) return sendJson(res, 400, { error: 'sessionId wajib diisi' });
    await clearCodexQueue(sessionId, user);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/codex-chat/queue/')) {
    await removeCodexQueueItem(pathname.split('/')[4], user);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/codex-chat/queue/') && pathname.endsWith('/retry')) {
    await retryCodexQueueItem(pathname.split('/')[4], user);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/codex-chat/send') {
    const body = await readBody(req);
    const sessionId = String(body.session_id || '').trim();
    const content = String(body.content || '').trim();
    const hasAttachments = Array.isArray(body.attachments) && body.attachments.length > 0;
    if (!sessionId || (!content && !hasAttachments)) return sendJson(res, 400, { error: 'session_id dan content/file wajib diisi' });
    const job = startCodexChatJob(body);
    await logActivity(user, 'codex.chat.send', sessionId, 'Chat message queued');
    return sendJson(res, 202, { ok: true, job });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/codex-chat/jobs/')) {
    const id = pathname.split('/')[4];
    const job = codexChatJobs.get(id);
    if (!job) return sendJson(res, 404, { error: 'Job tidak ditemukan' });
    return sendJson(res, 200, { job });
  }

  if (req.method === 'GET' && pathname === '/api/ai-agents') {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const includeInactive = url.searchParams.get('all') === '1';
    const sessionId = String(url.searchParams.get('sessionId') || '').trim();
    return sendJson(res, 200, {
      agents: await listAiAgents(includeInactive),
      selectedAgentId: await selectedSessionAgent(sessionId)
    });
  }

  if (req.method === 'POST' && pathname === '/api/project-context/resolve') {
    const body = await readBody(req);
    const result = await resolveProjectContextMessage(body.content);
    if (result.contexts.length && !body.preview) {
      await logActivity(user, 'codex.context.resolve', result.contexts.map((item) => `[[${item.code}]]`).join(', '), 'Project context injected into chat');
    }
    return sendJson(res, 200, result);
  }

  if (req.method === 'POST' && pathname === '/api/ai-agents/apply') {
    const body = await readBody(req);
    return sendJson(res, 200, await applyAiAgent(body, user));
  }

  if (req.method === 'PUT' && pathname === '/api/ai-agents/session-selection') {
    return sendJson(res, 200, await setSessionAgent(await readBody(req), user));
  }

  if (req.method === 'POST' && pathname === '/api/ai-agents') {
    const body = aiAgentPayload(await readBody(req));
    if (body.parentAgentId && !(await getAiAgent(body.parentAgentId))) {
      return sendJson(res, 400, { error: 'Parent agent tidak ditemukan' });
    }
    await sqlite(`
      INSERT INTO ai_agents (
        name, description, system_prompt, default_model, default_work_dir,
        default_sandbox_mode, parent_agent_id, is_active, created_by
      ) VALUES (
        ${sqlValue(body.name)},
        ${sqlValue(body.description)},
        ${sqlValue(body.systemPrompt)},
        ${sqlValue(body.defaultModel)},
        ${sqlValue(body.defaultWorkDir)},
        ${sqlValue(body.defaultSandboxMode)},
        ${sqlValue(body.parentAgentId)},
        ${body.isActive},
        ${user.id}
      );
    `);
    await logActivity(user, 'agent.create', body.name, body.parentAgentId ? `parent=${body.parentAgentId}` : 'root agent');
    return sendJson(res, 201, { ok: true });
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/ai-agents/')) {
    const id = Number(pathname.split('/')[3]);
    if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'Agent id tidak valid' });
    const body = aiAgentPayload(await readBody(req));
    if (body.parentAgentId === id) return sendJson(res, 400, { error: 'Agent tidak bisa menjadi parent dirinya sendiri' });
    if (body.parentAgentId && !(await getAiAgent(body.parentAgentId))) {
      return sendJson(res, 400, { error: 'Parent agent tidak ditemukan' });
    }
    await sqlite(`
      UPDATE ai_agents SET
        name = ${sqlValue(body.name)},
        description = ${sqlValue(body.description)},
        system_prompt = ${sqlValue(body.systemPrompt)},
        default_model = ${sqlValue(body.defaultModel)},
        default_work_dir = ${sqlValue(body.defaultWorkDir)},
        default_sandbox_mode = ${sqlValue(body.defaultSandboxMode)},
        parent_agent_id = ${sqlValue(body.parentAgentId)},
        is_active = ${body.isActive},
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ${id};
    `);
    await logActivity(user, 'agent.update', body.name, `id=${id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/ai-agents/')) {
    const id = Number(pathname.split('/')[3]);
    if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'Agent id tidak valid' });
    const agent = await getAiAgent(id);
    if (!agent) return sendJson(res, 404, { error: 'Agent tidak ditemukan' });
    await sqlite(`UPDATE ai_agents SET parent_agent_id = NULL WHERE parent_agent_id = ${id};`);
    await sqlite(`DELETE FROM codex_session_agents WHERE agent_id = ${id};`);
    await sqlite(`DELETE FROM ai_agents WHERE id = ${id};`);
    await logActivity(user, 'agent.delete', agent.name, `id=${id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/dashboard') {
    return sendJson(res, 200, await dashboardStats());
  }

  if (req.method === 'GET' && pathname === '/api/discovery') {
    return sendJson(res, 200, await discoveryReport());
  }

  if (req.method === 'POST' && pathname === '/api/discovery/add') {
    const body = await readBody(req);
    const result = await createNonDockerProject({
      nameLabel: body.nameLabel || body.name || 'Discovered Project',
      domains: body.domains || '',
      ports: Array.isArray(body.ports) ? body.ports.join('\n') : body.ports,
      sourcePath: body.sourcePath || ''
    });
    await logActivity(user, 'discovery.add', body.nameLabel || body.name || '', 'Added discovered project as non-docker');
    return sendJson(res, 201, { ok: true, ...result });
  }

  if (req.method === 'GET' && pathname === '/api/health-monitor') {
    const url = new URL(req.url, `http://${req.headers.host}`);
    return sendJson(res, 200, await healthMonitor(url.searchParams.get('alert') === '1'));
  }

  if (req.method === 'GET' && pathname === '/api/backup') {
    await logActivity(user, 'backup.create', 'project-manager', 'Backup exported');
    return sendJson(res, 200, await backupProjectManager());
  }

  if (req.method === 'POST' && pathname === '/api/restore') {
    const body = await readBody(req);
    const result = await restoreProjectManager(body);
    await logActivity(user, 'backup.restore', 'project-manager', result.backupPath);
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'GET' && pathname === '/api/proxy-hosts') {
    return sendJson(res, 200, { proxyHosts: await listProxyHosts() });
  }

  if (req.method === 'POST' && pathname === '/api/proxy-hosts') {
    const body = await readBody(req);
    const domains = domainList(body.domain);
    const result = await createSslProxyHost(domains, body.forwardHost, body.forwardPort);
    await logActivity(user, 'proxy.create', domains.join(', '), `${body.forwardHost}:${body.forwardPort}`);
    return sendJson(res, 201, { ok: true, ...result });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/proxy-hosts/')) {
    const id = Number(pathname.split('/')[3]);
    if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'Proxy host id tidak valid' });
    await npmJson(`/api/nginx/proxy-hosts/${id}`, { method: 'DELETE' });
    await logActivity(user, 'proxy.delete', `proxy-host:${id}`, 'Delete proxy host');
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/images') {
    return sendJson(res, 200, { images: await listImages() });
  }

  if (req.method === 'POST' && pathname === '/api/images/pull') {
    const body = await readBody(req);
    const image = String(body.image || '').trim();
    if (!image) return sendJson(res, 400, { error: 'image wajib diisi' });
    await docker(['pull', image]);
    await logActivity(user, 'image.pull', image, 'Pull Docker image');
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/images/delete') {
    const body = await readBody(req);
    const image = String(body.image || '').trim();
    if (!image) return sendJson(res, 400, { error: 'image wajib diisi' });
    await docker(['rmi', image]);
    await logActivity(user, 'image.delete', image, 'Delete Docker image');
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/networks') {
    const projectResult = await listContainersWithDomains();
    return sendJson(res, 200, { networks: await listNetworks(), projects: projectResult.projects });
  }

  if (req.method === 'POST' && pathname === '/api/networks/connect') {
    const body = await readBody(req);
    const network = String(body.network || '').trim();
    const container = String(body.container || '').trim();
    if (!network || !container) return sendJson(res, 400, { error: 'network dan container wajib diisi' });
    await docker(['network', 'connect', network, container]);
    await logActivity(user, 'network.connect', container, network);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/networks/disconnect') {
    const body = await readBody(req);
    const network = String(body.network || '').trim();
    const container = String(body.container || '').trim();
    if (!network || !container) return sendJson(res, 400, { error: 'network dan container wajib diisi' });
    await docker(['network', 'disconnect', network, container]);
    await logActivity(user, 'network.disconnect', container, network);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/volumes') {
    return sendJson(res, 200, { volumes: await listVolumes() });
  }

  if (req.method === 'POST' && pathname === '/api/volumes/delete') {
    const body = await readBody(req);
    const volume = String(body.volume || '').trim();
    if (!volume) return sendJson(res, 400, { error: 'volume wajib diisi' });
    await docker(['volume', 'rm', volume]);
    await logActivity(user, 'volume.delete', volume, 'Delete Docker volume');
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/settings') {
    return sendJson(res, 200, {
      settings: {
        port: PORT,
        dbPath: DB_PATH,
        npmUrl: NPM_URL,
        npmEmail: NPM_EMAIL,
        npmContainer: NPM_CONTAINER || 'auto-detect',
        adminEmail: ADMIN_EMAIL,
        defaultNetwork: 'pm_public'
      }
    });
  }

  if (req.method === 'GET' && pathname === '/api/users') {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin only' });
    const users = await sqlite('SELECT id, email, name, role, created_at FROM users ORDER BY id;', true);
    return sendJson(res, 200, { users });
  }

  if (req.method === 'POST' && pathname === '/api/users') {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin only' });
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const role = String(body.role || 'user') === 'admin' ? 'admin' : 'user';
    const password = String(body.password || '');
    if (!email || !name || password.length < 6) {
      return sendJson(res, 400, { error: 'email, name, dan password minimal 6 karakter wajib diisi' });
    }
    await sqlite(`
      INSERT INTO users (email, name, role, password_hash)
      VALUES (${sqlValue(email)}, ${sqlValue(name)}, ${sqlValue(role)}, ${sqlValue(hashPassword(password))});
    `);
    await logActivity(user, 'user.create', email, `role=${role}`);
    return sendJson(res, 201, { ok: true });
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/users/')) {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin only' });
    const id = Number(pathname.split('/')[3]);
    if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'User id tidak valid' });
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const role = String(body.role || 'user') === 'admin' ? 'admin' : 'user';
    const password = String(body.password || '');
    if (!email || !name) return sendJson(res, 400, { error: 'email dan name wajib diisi' });
    if (password && password.length < 6) return sendJson(res, 400, { error: 'password minimal 6 karakter' });

    const passwordSql = password ? `, password_hash = ${sqlValue(hashPassword(password))}` : '';
    await sqlite(`
      UPDATE users
      SET email = ${sqlValue(email)},
          name = ${sqlValue(name)},
          role = ${sqlValue(role)}
          ${passwordSql}
      WHERE id = ${id};
    `);
    await logActivity(user, 'user.update', email, `id=${id}, role=${role}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/users/')) {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin only' });
    const id = Number(pathname.split('/')[3]);
    if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'User id tidak valid' });
    if (id === user.id) return sendJson(res, 400, { error: 'Tidak bisa hapus user sendiri' });
    const deleted = await sqlite(`SELECT email FROM users WHERE id = ${id} LIMIT 1;`, true);
    await sqlite(`DELETE FROM sessions WHERE user_id = ${id};`);
    await sqlite(`DELETE FROM users WHERE id = ${id};`);
    await logActivity(user, 'user.delete', deleted[0]?.email || `user:${id}`, `id=${id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname === '/api/projects') {
    return sendJson(res, 200, await listContainersWithDomains());
  }

  if (req.method === 'GET' && pathname === '/api/non-docker-projects') {
    return sendJson(res, 200, { projects: await listNonDockerProjects() });
  }

  if (req.method === 'POST' && pathname === '/api/non-docker-projects') {
    const body = await readBody(req);
    const result = await createNonDockerProject(body);
    await logActivity(user, 'non-docker.create', body.nameLabel || body.label || '', 'Manual project created');
    return sendJson(res, 201, { ok: true, ...result });
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/non-docker-projects/')) {
    const id = Number(pathname.split('/')[3]);
    const body = await readBody(req);
    await updateNonDockerProject(id, body);
    await logActivity(user, 'non-docker.update', body.nameLabel || body.label || `non-docker:${id}`, `id=${id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/non-docker-projects/')) {
    const id = Number(pathname.split('/')[3]);
    if (!Number.isInteger(id) || id <= 0) return sendJson(res, 400, { error: 'Non-Docker project id tidak valid' });
    const rows = await sqlite(`SELECT name_label FROM non_docker_projects WHERE id = ${id} LIMIT 1;`, true);
    await sqlite(`DELETE FROM non_docker_projects WHERE id = ${id};`);
    await logActivity(user, 'non-docker.delete', rows[0]?.name_label || `non-docker:${id}`, `id=${id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/logs')) {
    const parts = pathname.split('/');
    const id = parts[3];
    const url = new URL(req.url, `http://${req.headers.host}`);
    const tail = String(Math.min(Number(url.searchParams.get('tail') || 200), 1000));
    const logs = await dockerCombined(['logs', '--tail', tail, id]);
    return sendJson(res, 200, { logs });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.endsWith('/domains')) {
    const id = pathname.split('/')[3];
    const body = await readBody(req);
    const domains = domainList(body.domains);
    if (!domains.length) return sendJson(res, 400, { error: 'Minimal satu domain wajib diisi' });
    const result = await assignProjectDomains(id, domains);
    await logActivity(user, 'project.domains', result.project.name, domains.join(', '));
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/projects/') && pathname.endsWith('/meta')) {
    const id = pathname.split('/')[3];
    const body = await readBody(req);
    const label = String(body.label || '').trim();
    const domains = domainList(body.domains);
    const domainsChanged = body.domainsChanged === true || body.domainsChanged === 'true';
    const project = await upsertProjectLabel(id, label);
    let proxyResult = null;
    if (domainsChanged && domains.length) {
      proxyResult = await assignProjectDomains(id, domains);
    }
    await logActivity(
      user,
      domainsChanged ? 'project.update' : 'project.label',
      project.name,
      domainsChanged ? `label=${label || '-'}, domains=${domains.join(', ')}` : `label=${label || '-'}`
    );
    return sendJson(res, 200, { ok: true, project, proxyResult });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.endsWith('/delete')) {
    const id = pathname.split('/')[3];
    const body = await readBody(req);
    const result = await deleteProject(id, Boolean(body.deleteSource));
    await logActivity(
      user,
      'project.delete',
      result.project.name,
      result.deletedSource ? `container removed, source deleted: ${result.deletedSource}` : 'container removed'
    );
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/delete-plan')) {
    const id = pathname.split('/')[3];
    const url = new URL(req.url, `http://${req.headers.host}`);
    return sendJson(res, 200, await deletePlan(id, url.searchParams.get('deleteSource') === '1'));
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/diagnose')) {
    const id = pathname.split('/')[3];
    return sendJson(res, 200, await diagnoseProject(id));
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/ai-prompt')) {
    const id = pathname.split('/')[3];
    const project = await getProject(id);
    return sendJson(res, 200, { prompt: aiProjectPrompt(project), project });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/inspect')) {
    const id = pathname.split('/')[3];
    return sendJson(res, 200, await inspectProject(id));
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/stats')) {
    const id = pathname.split('/')[3];
    return sendJson(res, 200, await statsProject(id));
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.endsWith('/exec')) {
    const id = pathname.split('/')[3];
    const body = await readBody(req);
    return sendJson(res, 200, await execProject(id, body.command));
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.endsWith('/terminal')) {
    const id = pathname.split('/')[3];
    const session = await startTerminalSession(id);
    await logActivity(user, 'project.terminal.start', session.project, `session=${session.id}`);
    return sendJson(res, 201, { session });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/terminal-sessions/')) {
    const id = pathname.split('/')[3];
    return sendJson(res, 200, { session: terminalPublic(terminalSession(id)) });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/terminal-sessions/') && pathname.endsWith('/input')) {
    const id = pathname.split('/')[3];
    const body = await readBody(req);
    return sendJson(res, 200, { session: writeTerminalSession(id, body.input) });
  }

  if (req.method === 'DELETE' && pathname.startsWith('/api/terminal-sessions/')) {
    const id = pathname.split('/')[3];
    return sendJson(res, 200, { session: closeTerminalSession(id) });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/compose')) {
    const id = pathname.split('/')[3];
    return sendJson(res, 200, await readComposeProject(id));
  }

  if (req.method === 'PUT' && pathname.startsWith('/api/projects/') && pathname.endsWith('/compose')) {
    const id = pathname.split('/')[3];
    const body = await readBody(req);
    return sendJson(res, 200, { ok: true, ...await saveComposeProject(id, body.content, Boolean(body.deploy)) });
  }

  if (req.method === 'GET' && pathname.startsWith('/api/projects/') && pathname.endsWith('/git')) {
    return sendJson(res, 200, await gitSummary(pathname.split('/')[3]));
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.endsWith('/git/pull')) {
    return sendJson(res, 200, { ok: true, ...await pullProjectGit(pathname.split('/')[3], user) });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.endsWith('/git/deploy')) {
    return sendJson(res, 200, { ok: true, ...await deployProjectGit(pathname.split('/')[3], user) });
  }

  if (req.method === 'POST' && pathname.startsWith('/api/projects/') && pathname.split('/').length === 5) {
    const parts = pathname.split('/');
    const id = parts[3];
    const action = parts[4];
    if (!['start', 'stop', 'restart'].includes(action)) {
      return sendJson(res, 400, { error: 'Action tidak valid' });
    }
    await docker([action, id]);
    await logActivity(user, `project.${action}`, id, `Docker ${action}`);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/projects') {
    const body = await readBody(req);
    const name = String(body.name || '').trim();
    const image = String(body.image || '').trim();
    const hostPort = String(body.hostPort || '').trim();
    const containerPort = String(body.containerPort || '').trim();
    const domain = String(body.domain || '').trim();

    if (!name || !image || !hostPort || !containerPort) {
      return sendJson(res, 400, { error: 'name, image, hostPort, containerPort wajib diisi' });
    }

    await ensureNetwork();
    await docker([
      'run',
      '-d',
      '--name',
      name,
      '--network',
      'pm_public',
      '--label',
      'project-manager.managed=true',
      '-p',
      `${hostPort}:${containerPort}`,
      image
    ]);

    let proxy = null;
    if (domain) proxy = await createProxyHost(domain, name, containerPort);
    await logActivity(user, 'project.create', name, domain ? `image=${image}, domain=${domain}` : `image=${image}`);
    return sendJson(res, 201, { ok: true, proxy });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    serveStatic(req, res);
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname;
  if (pathname === '/api/codex/coding/ws') {
    proxyCodexWebSocket(req, socket, head).catch(() => {
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    });
    return;
  }
  socket.destroy();
});

initDb().then(() => {
  checkNonDockerProjects().catch((error) => console.error('Non-Docker status check failed:', error.message));
  startCodexQueueWorker();
  setInterval(() => {
    checkNonDockerProjects().catch((error) => console.error('Non-Docker status check failed:', error.message));
  }, 60000);
  setInterval(() => {
    healthMonitor(true).catch((error) => console.error('Health monitor failed:', error.message));
  }, 60000);
  server.listen(PORT, () => {
    console.log(`Project Manager running on :${PORT}`);
  });
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
