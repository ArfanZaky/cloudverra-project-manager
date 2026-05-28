const loginView = document.getElementById('loginView');
const appView = document.getElementById('appView');
const loginForm = document.getElementById('loginForm');
const loginMessage = document.getElementById('loginMessage');
const refreshBtn = document.getElementById('refreshBtn');
const logoutBtn = document.getElementById('logoutBtn');
const profileName = document.getElementById('profileName');
const profileEmail = document.getElementById('profileEmail');
const pageTitle = document.getElementById('pageTitle');

let currentUser = null;
let activeTab = 'dashboard';
let activeProjectView = 'docker';
let activeCodexSessionId = localStorage.getItem('pm-active-codex-session') || '';
let codexCompactMode = true;
let codexCompactBySession = JSON.parse(localStorage.getItem('pm-codex-compact-by-session') || '{}');
let codexSessionSearch = '';
let codexSessionModelFilter = 'all';
let codexPinnedSessions = new Set(JSON.parse(localStorage.getItem('pm-codex-pinned-sessions') || '[]'));
let activeTerminalSessionId = '';
let terminalPollTimer = null;
let projectCache = [];
let networkCache = [];
let aiAgentCache = [];
let selectedCodexAgentId = '';
let preserveCodexAgentSelection = false;
let codexUnboundAgentSessions = new Set(JSON.parse(localStorage.getItem('pm-codex-unbound-agent-sessions') || '[]'));
let codexPendingPreviewUrls = [];
let codexAttachmentManagerOpen = false;
let codexAttachmentFilter = 'all';
let codexAttachmentItems = [];
let codexArtifacts = [];
let activeCodexArtifactId = '';
let codexContextPreviewTimer = null;
const codexMessageRenderSignatures = new Map();
const codexChatQueues = new Map();
const codexQueueDispatching = new Set();
let codexQueueMonitorTimer = null;
let codexPersistentQueueMonitorTimer = null;
const CODEX_AGENT_MODELS = ['gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini', 'gpt-5.3-codex', 'gpt-5.2-codex'];

const els = {
  dashboard: document.getElementById('dashboard'),
  systemHealth: document.getElementById('systemHealth'),
  activityLogs: document.getElementById('activityLogs'),
  discoveryCandidates: document.getElementById('discoveryCandidates'),
  ownershipMap: document.getElementById('ownershipMap'),
  healthMonitor: document.getElementById('healthMonitor'),
  refreshDiscoveryBtn: document.getElementById('refreshDiscoveryBtn'),
  runHealthMonitorBtn: document.getElementById('runHealthMonitorBtn'),
  projects: document.getElementById('projects'),
  dockerProjectSummary: document.getElementById('dockerProjectSummary'),
  dockerProjectPanel: document.getElementById('dockerProjectPanel'),
  nonDockerProjects: document.getElementById('nonDockerProjects'),
  nonDockerProjectSummary: document.getElementById('nonDockerProjectSummary'),
  nonDockerProjectPanel: document.getElementById('nonDockerProjectPanel'),
  projectModal: document.getElementById('projectModal'),
  projectModalClose: document.getElementById('projectModalClose'),
  projectEditForm: document.getElementById('projectEditForm'),
  projectEditLog: document.getElementById('projectEditLog'),
  createProjectModal: document.getElementById('createProjectModal'),
  createProjectClose: document.getElementById('createProjectClose'),
  openCreateProjectBtn: document.getElementById('openCreateProjectBtn'),
  nonDockerModal: document.getElementById('nonDockerModal'),
  nonDockerModalClose: document.getElementById('nonDockerModalClose'),
  nonDockerForm: document.getElementById('nonDockerForm'),
  nonDockerLog: document.getElementById('nonDockerLog'),
  openNonDockerBtn: document.getElementById('openNonDockerBtn'),
  deleteProjectModal: document.getElementById('deleteProjectModal'),
  deleteProjectClose: document.getElementById('deleteProjectClose'),
  deleteProjectForm: document.getElementById('deleteProjectForm'),
  deleteProjectName: document.getElementById('deleteProjectName'),
  deleteProjectSource: document.getElementById('deleteProjectSource'),
  deleteProjectPlan: document.getElementById('deleteProjectPlan'),
  deleteProjectLog: document.getElementById('deleteProjectLog'),
  toolModal: document.getElementById('toolModal'),
  toolModalClose: document.getElementById('toolModalClose'),
  toolModalTitle: document.getElementById('toolModalTitle'),
  toolModalBody: document.getElementById('toolModalBody'),
  createForm: document.getElementById('createForm'),
  log: document.getElementById('log'),
  domains: document.getElementById('domains'),
  proxyForm: document.getElementById('proxyForm'),
  proxyLog: document.getElementById('proxyLog'),
  users: document.getElementById('users'),
  userForm: document.getElementById('userForm'),
  userFormTitle: document.getElementById('userFormTitle'),
  userSubmitBtn: document.getElementById('userSubmitBtn'),
  userCancelBtn: document.getElementById('userCancelBtn'),
  userLog: document.getElementById('userLog'),
  images: document.getElementById('images'),
  imagePullForm: document.getElementById('imagePullForm'),
  imageSort: document.getElementById('imageSort'),
  imageLog: document.getElementById('imageLog'),
  networks: document.getElementById('networks'),
  networkForm: document.getElementById('networkForm'),
  networkSelect: document.getElementById('networkSelect'),
  networkContainerSelect: document.getElementById('networkContainerSelect'),
  networkLog: document.getElementById('networkLog'),
  volumes: document.getElementById('volumes'),
  aiAgents: document.getElementById('aiAgents'),
  aiAgentEditor: document.getElementById('aiAgentEditor'),
  aiAgentForm: document.getElementById('aiAgentForm'),
  aiAgentParentSelect: document.getElementById('aiAgentParentSelect'),
  aiAgentFormTitle: document.getElementById('aiAgentFormTitle'),
  aiAgentSubmitBtn: document.getElementById('aiAgentSubmitBtn'),
  aiAgentCancelBtn: document.getElementById('aiAgentCancelBtn'),
  aiAgentLog: document.getElementById('aiAgentLog'),
  codexAccount: document.getElementById('codexAccount'),
  codexChat: document.getElementById('codexChat'),
  codexSettings: document.getElementById('codexSettings'),
  codexApi: document.getElementById('codexApi'),
  codexApiLogs: document.getElementById('codexApiLogs'),
  codexSystemLogs: document.getElementById('codexSystemLogs'),
  codexAbout: document.getElementById('codexAbout'),
  codexNewSessionBtn: document.getElementById('codexNewSessionBtn'),
  restoreBackupInput: document.getElementById('restoreBackupInput'),
  logsForm: document.getElementById('logsForm'),
  logsContainerSelect: document.getElementById('logsContainerSelect'),
  logsOutput: document.getElementById('logsOutput'),
  settings: document.getElementById('settings')
};

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...opts
  });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : { error: await res.text() };
  if (!res.ok) {
    const error = new Error(data.error || 'Request gagal');
    error.status = res.status;
    error.data = data;
    throw error;
  }
  return data;
}

function text(value) {
  return value === undefined || value === null || value === '' ? '-' : String(value);
}

function canonicalSandboxMode(value) {
  return ['full', 'full-access', 'danger-full-access'].includes(String(value || '').trim().toLowerCase())
    ? 'full-access'
    : 'workspace-write';
}

function formatBytes(value) {
  const bytes = Number(value || 0);
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / (1024 ** index)).toFixed(index ? 1 : 0)} ${units[index]}`;
}

function escapeHtml(value) {
  return text(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function revokeCodexPendingPreviews() {
  codexPendingPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
  codexPendingPreviewUrls = [];
}

function setLog(el, value) {
  el.textContent = value || '';
}

function setFormBusy(form, busy, label = 'LOADING...') {
  const controls = [...form.querySelectorAll('button, input, select, textarea')];
  controls.forEach((control) => {
    control.disabled = busy;
  });
  const submitButton = form.querySelector('button[type="submit"]');
  if (!submitButton) return;
  if (busy) {
    submitButton.dataset.originalHtml = submitButton.innerHTML;
    submitButton.textContent = label;
    submitButton.classList.add('is-loading');
  } else {
    submitButton.innerHTML = submitButton.dataset.originalHtml || submitButton.innerHTML;
    delete submitButton.dataset.originalHtml;
    submitButton.classList.remove('is-loading');
  }
}

function showLogin() {
  loginView.classList.remove('hidden');
  appView.classList.add('hidden');
}

function showApp(user) {
  currentUser = user;
  profileName.textContent = user.name;
  profileEmail.textContent = `${user.email} / ${user.role}`;
  loginView.classList.add('hidden');
  appView.classList.remove('hidden');
  document.querySelector('[data-tab="users"]').style.display = user.role === 'admin' ? '' : 'none';
  switchTab('dashboard');
}

function empty(target, label) {
  target.innerHTML = `<div class="empty">${label}</div>`;
}

function option(select, value, label) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = label;
  select.appendChild(item);
}

function actionButton(label, className, attrs = {}) {
  const btn = document.createElement('button');
  btn.className = className;
  btn.type = 'button';
  const icon = document.createElement('span');
  icon.className = 'btn-icon';
  icon.textContent = iconFor(label);
  const textNode = document.createElement('span');
  textNode.textContent = label;
  btn.append(icon, textNode);
  Object.entries(attrs).forEach(([key, value]) => {
    btn.dataset[key] = value;
  });
  return btn;
}

function iconFor(label) {
  return {
    START: '▶',
    STOP: '■',
    RESTART: '↻',
    VIEW: '↗',
    TOOLS: '▦',
    EDIT: '✎',
    DELETE: '×',
    SHELL: '>_',
    INSPECT: '⌕',
    STATS: '▥',
    COMPOSE: '{}',
    GIT: 'G',
    'USE API': 'API',
    'USE CLI': 'CLI',
    REFRESH: '↺',
    PIN: '+',
    UNPIN: '-',
    ADD: '+',
    DIAGNOSE: '!',
    AI: 'AI'
  }[label] || '•';
}

function infoCard(title, lines = [], badge = '') {
  const card = document.createElement('article');
  card.className = 'data-card';
  const head = document.createElement('div');
  head.className = 'card-head';
  const strong = document.createElement('strong');
  strong.textContent = title;
  head.appendChild(strong);
  if (badge) {
    const span = document.createElement('span');
    span.className = 'badge';
    span.textContent = badge;
    head.appendChild(span);
  }
  card.appendChild(head);
  lines.forEach((line) => {
    const item = document.createElement(line.code ? 'code' : 'p');
    item.textContent = line.value;
    card.appendChild(item);
  });
  return card;
}

function healthCard(title, value, detail = '', tone = '') {
  const card = document.createElement('article');
  card.className = `health-card ${tone}`;
  card.innerHTML = `
    <span>${escapeHtml(title)}</span>
    <strong>${escapeHtml(value)}</strong>
    <small>${escapeHtml(detail)}</small>
  `;
  return card;
}

function summaryMiniCard(title, value, detail = '', tone = '') {
  const card = document.createElement('article');
  card.className = `summary-card ${tone}`;
  card.innerHTML = `
    <span>${escapeHtml(title)}</span>
    <strong>${escapeHtml(value)}</strong>
    <small>${escapeHtml(detail)}</small>
  `;
  return card;
}

function renderDockerProjectSummary(projects = []) {
  const running = projects.filter((project) => project.state === 'running').length;
  const stopped = projects.filter((project) => project.state !== 'running').length;
  els.dockerProjectSummary.innerHTML = '';
  els.dockerProjectSummary.append(
    summaryMiniCard('Docker Projects', String(projects.length), 'visible project list', 'total'),
    summaryMiniCard('Running', String(running), 'state = running', 'running'),
    summaryMiniCard('Stopped', String(stopped), 'state != running', 'stopped')
  );
}

function renderNonDockerProjectSummary(projects = []) {
  const online = projects.filter((project) => project.status === 'online').length;
  const offline = projects.filter((project) => project.status === 'offline').length;
  const unmonitored = projects.filter((project) => project.status === 'unmonitored').length;
  const unknown = projects.filter((project) => !['online', 'offline', 'unmonitored'].includes(project.status)).length;
  const statusCodes = projects.reduce((acc, project) => {
    const key = project.statusCode ? String(project.statusCode) : 'No Code';
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
  els.nonDockerProjectSummary.innerHTML = '';
  els.nonDockerProjectSummary.append(
    summaryMiniCard('Non-Docker Projects', String(projects.length), 'manual project list', 'total'),
    summaryMiniCard('Online', String(online), 'status health online', 'running'),
    summaryMiniCard('Offline', String(offline), 'status health offline', 'stopped'),
    summaryMiniCard('Unmonitored', String(unmonitored), 'no domain/port, skipped health', 'unknown'),
    summaryMiniCard('Unknown', String(unknown), 'not checked or unexpected state', 'unknown')
  );
  Object.entries(statusCodes)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .forEach(([code, count]) => {
      els.nonDockerProjectSummary.appendChild(summaryMiniCard(`HTTP ${code}`, String(count), 'status code count', code.startsWith('2') || code.startsWith('3') ? 'running' : 'stopped'));
    });
}

function renderSystemHealth(health) {
  els.systemHealth.innerHTML = '';
  if (!health) return empty(els.systemHealth, 'SYSTEM HEALTH UNAVAILABLE');
  const memory = health.memory || {};
  const disk = health.disk || {};
  const docker = health.docker || {};
  const containers = docker.containers || {};
  const images = docker.images || {};
  const volumes = docker.volumes || {};
  els.systemHealth.append(
    healthCard('CPU Load', `${text(health.cpu?.percent)}%`, `${text(health.cpu?.cores)} cores / load ${text(health.cpu?.loadAverage?.join(', '))}`),
    healthCard('RAM', `${text(memory.usedPercent)}%`, `${formatBytes(memory.used)} used / ${formatBytes(memory.total)}`),
    healthCard('Docker Disk', `${text(disk.usedPercent)}%`, `${formatBytes(disk.used)} used / ${formatBytes(disk.size)} on ${text(disk.mount)}`),
    healthCard('Containers', `${text(containers.running)} up`, `${text(containers.stopped)} stopped / ${text(containers.total)} total`),
    healthCard('Images', text(images.size), `${text(images.total)} images / reclaimable ${text(images.reclaimable)}`),
    healthCard('Volumes', text(volumes.size), `${text(volumes.total)} volumes / reclaimable ${text(volumes.reclaimable)}`)
  );
}

function renderActivityLogs(logs = []) {
  els.activityLogs.innerHTML = '';
  if (!logs.length) return empty(els.activityLogs, 'NO ACTIVITY LOGS');
  logs.forEach((log) => {
    const item = document.createElement('article');
    item.className = 'activity-item';
    item.innerHTML = `
      <div>
        <strong>${escapeHtml(log.action)}</strong>
        <p>${escapeHtml(log.target || '-')}</p>
        <small>${escapeHtml(log.detail || '')}</small>
      </div>
      <time>${escapeHtml(log.created_at)}</time>
      <span>${escapeHtml(log.user_email)}</span>
    `;
    els.activityLogs.appendChild(item);
  });
}

function renderHealthMonitor(data = {}) {
  if (!els.healthMonitor) return;
  els.healthMonitor.innerHTML = '';
  const issues = data.issues || [];
  els.healthMonitor.append(
    summaryMiniCard('Monitor Status', data.ok ? 'OK' : `${issues.length} ISSUES`, data.checkedAt || '-', data.ok ? 'running' : 'stopped'),
    summaryMiniCard('Discord Alerts', data.discordConfigured ? 'ON' : 'OFF', 'once per incident', data.discordConfigured ? 'running' : 'unknown')
  );
  issues.slice(0, 6).forEach((issue) => {
    els.healthMonitor.appendChild(summaryMiniCard(issue.title, issue.level, issue.detail || '-', issue.level === 'critical' ? 'stopped' : 'unknown'));
  });
}

function renderDiscoveryCandidate(candidate) {
  const card = document.createElement('article');
  card.className = 'data-card project-card';
  const ports = (candidate.ports || []).join(', ');
  const domains = (candidate.domains || []).join(', ');
  card.innerHTML = `
    <div class="project-head">
      <div>
        <strong>${escapeHtml(candidate.name || candidate.id)}</strong>
        <small>${escapeHtml(candidate.kind || 'candidate')}</small>
      </div>
      <span class="badge">DISCOVERED</span>
    </div>
    <div class="project-meta">
      <div><span>Reason</span><p>${escapeHtml(candidate.reason || '-')}</p></div>
      <div><span>Ports</span><code>${escapeHtml(ports || '-')}</code></div>
      <div><span>Domains</span><p>${escapeHtml(domains || '-')}</p></div>
      <div><span>Source</span><p>${escapeHtml(candidate.sourcePath || '-')}</p></div>
    </div>
  `;
  const actions = document.createElement('div');
  actions.className = 'actions project-actions';
  actions.appendChild(actionButton('ADD', 'icon-action start', {
    discoveryAdd: candidate.id,
    nameLabel: candidate.name || '',
    ports,
    domains,
    sourcePath: candidate.sourcePath || ''
  }));
  card.appendChild(actions);
  return card;
}

function renderOwnershipItem(item) {
  const card = infoCard(item.name || item.id, [
    { value: `Type: ${item.type}` },
    { value: `Container: ${item.container || '-'}` },
    { value: `Source: ${item.source || '-'}` },
    { value: `Ports: ${(item.ports || []).join(', ') || '-'}` },
    { value: `Domains: ${(item.domains || []).join(', ') || '-'}` },
    { value: `Proxy: ${(item.proxyHosts || []).map((host) => (host.domains || host.domain_names || []).join(', ')).filter(Boolean).join(' / ') || '-'}` }
  ], 'OWNER');
  return card;
}

async function loadDiscovery() {
  empty(els.discoveryCandidates, 'LOADING DISCOVERY');
  empty(els.ownershipMap, 'LOADING OWNERSHIP');
  renderHealthMonitor({ issues: [], ok: true, checkedAt: 'loading', discordConfigured: false });
  const [discovery, health] = await Promise.all([
    api('/api/discovery'),
    api('/api/health-monitor')
  ]);
  renderHealthMonitor(health);
  els.discoveryCandidates.innerHTML = '';
  if (!discovery.candidates?.length) empty(els.discoveryCandidates, 'NO NEW DISCOVERY');
  else discovery.candidates.forEach((candidate) => els.discoveryCandidates.appendChild(renderDiscoveryCandidate(candidate)));
  els.ownershipMap.innerHTML = '';
  if (!discovery.ownership?.length) empty(els.ownershipMap, 'NO OWNERSHIP DATA');
  else discovery.ownership.forEach((item) => els.ownershipMap.appendChild(renderOwnershipItem(item)));
}

async function codexApi(path, opts = {}) {
  return api(`/api/codex${path}`, opts);
}

function codexAuthCard(error) {
  const card = infoCard('CodexSess Auth Required', [
    { value: error.message || String(error) },
    { value: 'Session Project Manager seharusnya diteruskan melalui internal bridge. Periksa runtime/token bridge bila pesan ini tetap muncul.' }
  ], 'AUTH');
  const link = document.createElement('a');
  link.className = 'cut-button primary';
  link.href = 'https://codex.cloudverra.com/auth/login';
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.textContent = 'OPEN CODEX LOGIN';
  card.appendChild(link);
  return card;
}

function jsonCard(title, value, badge = 'JSON') {
  const card = infoCard(title, [], badge);
  const pre = document.createElement('pre');
  pre.className = 'terminal compact-terminal';
  pre.textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  card.appendChild(pre);
  return card;
}

function codexRow(title, lines = [], badge = '') {
  return infoCard(title, lines.map((value) => ({ value: text(value) })), badge);
}

function codexRuntimeStatus(value) {
  const status = String(value || 'idle').trim().toLowerCase();
  if (['running', 'starting', 'streaming', 'busy'].includes(status)) return status === 'streaming' ? 'streaming' : 'running';
  if (['queued', 'waiting'].includes(status)) return 'queued';
  if (['failed', 'error'].includes(status)) return 'failed';
  if (['auth', 'needs_auth', 'login'].includes(status)) return 'auth';
  return 'idle';
}

function updateCodexRuntimeStatus(sessionId, statusValue) {
  const status = codexRuntimeStatus(statusValue);
  const card = document.querySelector(`[data-codex-runtime-session="${CSS.escape(String(sessionId || ''))}"]`);
  if (card) {
    card.classList.toggle('running', status === 'running' || status === 'streaming');
    card.classList.toggle('idle', status === 'idle');
    card.classList.toggle('queued', status === 'queued');
    card.classList.toggle('failed', status === 'failed' || status === 'auth');
    const badge = card.querySelector('.badge');
    if (badge) badge.textContent = status.toUpperCase();
    const line = card.querySelector('[data-codex-runtime-line]');
    if (line) line.textContent = `Status: ${status}`;
  }
  if (String(sessionId || '') !== activeCodexSessionId) return;
  const pill = document.querySelector('[data-active-codex-runtime]');
  if (!pill) return;
  pill.classList.toggle('running', status === 'running' || status === 'streaming');
  pill.classList.toggle('idle', status === 'idle');
  pill.classList.toggle('queued', status === 'queued');
  pill.classList.toggle('failed', status === 'failed' || status === 'auth');
  pill.querySelector('span').textContent = status.toUpperCase();
}

function renderCodexError(target, error) {
  target.innerHTML = '';
  const needsAuth = error.status === 401 || /auth|required|login/i.test(String(error.message || ''));
  if (needsAuth) {
    target.appendChild(codexAuthCard(error));
    return;
  }
  target.appendChild(infoCard('CodexSess Request Failed', [
    { value: error.message || String(error) },
    { value: 'Backend Project Manager atau endpoint CodexSess belum aktif dengan versi terbaru.' }
  ], 'ERROR'));
}

function renderLineLogs(target, lines = []) {
  target.innerHTML = '';
  if (!lines.length) return empty(target, 'NO LOGS');
  const list = document.createElement('ul');
  list.className = 'codex-log-ul';
  lines.forEach((line) => {
    const item = document.createElement('li');
    item.textContent = typeof line === 'string' ? line : JSON.stringify(line);
    list.appendChild(item);
  });
  target.appendChild(list);
}

function accountCard(account) {
  const title = account.email || account.alias || account.id || 'Account';
  const usage = account.usage || {};
  const hourlyPct = usage.HourlyPct ?? usage.hourly_pct ?? usage.hourlyPct ?? '-';
  const weeklyPct = usage.WeeklyPct ?? usage.weekly_pct ?? usage.weeklyPct ?? '-';
  const hourlyReset = usage.HourlyResetAt ?? usage.hourly_reset_at ?? usage.hourlyResetAt ?? '-';
  const weeklyReset = usage.WeeklyResetAt ?? usage.weekly_reset_at ?? usage.weeklyResetAt ?? '-';
  const lastError = usage.LastError ?? usage.last_error ?? usage.lastError ?? '';
  const card = codexRow(title, [
    `Alias: ${account.alias || '-'}`,
    `Plan: ${account.plan_type || '-'}`,
    `Active API: ${account.active_api ? 'yes' : 'no'} / CLI: ${account.active_cli ? 'yes' : 'no'}`,
    `Revoked: ${account.revoked ? account.revoked_reason || 'yes' : 'no'}`
  ], account.active ? 'ACTIVE' : 'ACCOUNT');
  const limits = document.createElement('div');
  limits.className = 'account-limit-grid';
  limits.innerHTML = `
    <div><span>Hourly Limit</span><strong>${escapeHtml(hourlyPct)}%</strong><small>Reset: ${escapeHtml(hourlyReset)}</small></div>
    <div><span>Weekly Limit</span><strong>${escapeHtml(weeklyPct)}%</strong><small>Reset: ${escapeHtml(weeklyReset)}</small></div>
    ${lastError ? `<div class="limit-error"><span>Usage Error</span><p>${escapeHtml(lastError)}</p></div>` : ''}
  `;
  card.appendChild(limits);
  const actions = document.createElement('div');
  actions.className = 'actions account-actions';
  actions.append(
    actionButton('USE API', 'cut-button primary', { codexAccountAction: 'use-api', accountId: account.id }),
    actionButton('USE CLI', 'cut-button ghost', { codexAccountAction: 'use-cli', accountId: account.id }),
    actionButton('REFRESH', 'cut-button ghost', { codexAccountAction: 'refresh', accountId: account.id })
  );
  card.appendChild(actions);
  return card;
}

function sessionCard(session) {
  const active = activeCodexSessionId && session.id === activeCodexSessionId;
  const pinned = codexPinnedSessions.has(session.id);
  const status = codexRuntimeStatus(session.runtime_status);
  const card = codexRow(session.title || session.id || 'Session', [
    `Status: ${status}`,
    `Model: ${session.model || '-'}`,
    `Workdir: ${session.work_dir || '-'}`,
    `Sandbox: ${session.sandbox_mode || '-'}`,
    `Updated: ${session.last_message_at || session.updated_at || '-'}`
  ], status.toUpperCase());
  card.dataset.codexRuntimeSession = session.id;
  card.querySelector('p').dataset.codexRuntimeLine = '1';
  card.classList.toggle('codex-session-active', active);
  card.classList.toggle('running', status === 'running' || status === 'streaming');
  card.classList.toggle('idle', status === 'idle');
  card.classList.toggle('queued', status === 'queued');
  card.classList.toggle('failed', status === 'failed' || status === 'auth');
  card.classList.toggle('codex-session-pinned', pinned);
  card.appendChild(actionButton('VIEW', 'cut-button ghost', { codexSession: session.id }));
  card.appendChild(actionButton(pinned ? 'UNPIN' : 'PIN', 'cut-button ghost', { codexPinSession: session.id }));
  card.appendChild(actionButton('EDIT', 'cut-button ghost', {
    codexRenameSession: session.id,
    sessionTitle: session.title || ''
  }));
  card.appendChild(actionButton('DELETE', 'cut-button danger', { codexDeleteSession: session.id }));
  return card;
}

function codexMessageText(message) {
  const raw = String(message.content || '');
  if (message.role === 'user' && raw.includes('[USER REQUEST]\n')) {
    return raw.split('[USER REQUEST]\n').pop().trim();
  }
  if (message.role === 'event') {
    try {
      const event = JSON.parse(raw);
      if (event?.item?.text) return event.item.text;
      if (event?.delta) return event.delta;
      return event?.type || raw;
    } catch {
      return raw;
    }
  }
  return raw;
}

function normalizeCodexDisplayMessage(message) {
  const role = String(message.role || '').toLowerCase();
  if (role !== 'event') return message;
  try {
    const event = JSON.parse(String(message.content || '{}'));
    const item = event.item || {};
    const text = String(item.text || event.text || '').trim();
    if (text && (item.type === 'agent_message' || event.type === 'agent_message' || event.type === 'item.completed')) {
      return {
        ...message,
        role: 'assistant',
        content: text,
        normalizedFromEvent: true
      };
    }
  } catch {
    return null;
  }
  return null;
}

function codexFileUrl(url) {
  const value = String(url || '');
  if (!value) return '';
  if (value.startsWith('/api/')) return `/api/codex${value.slice(4)}`;
  return value;
}

function readChatAttachments(files) {
  const selected = [...files].slice(0, 4);
  return Promise.all(selected.map((file) => new Promise((resolve, reject) => {
    if (file.size > 10 * 1024 * 1024) {
      reject(new Error(`File terlalu besar (maks 10 MB): ${file.name}`));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '').replace(/^data:;/, 'data:application/octet-stream;');
      resolve({ name: file.name || 'clipboard-file', mime_type: file.type || 'application/octet-stream', data_url: dataUrl });
    };
    reader.onerror = () => reject(new Error(`Gagal baca file: ${file.name}`));
    reader.readAsDataURL(file);
  })));
}

function renderCodexAttachments(container, attachments = []) {
  const valid = attachments.filter((item) => item && item.url);
  if (!valid.length) return;
  const grid = document.createElement('div');
  grid.className = 'codex-attachment-grid';
  valid.forEach((attachment) => {
    const href = codexFileUrl(attachment.url);
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noreferrer';
    link.className = 'codex-attachment';
    const isImage = String(attachment.mime_type || attachment.MIMEType || '').startsWith('image/');
    link.innerHTML = `
      ${isImage ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(attachment.name || 'image')}" />` : `<div class="codex-file-tile">${escapeHtml(attachment.name || 'file')}</div>`}
      <strong>${escapeHtml(attachment.name || 'output')}</strong>
      <small>${escapeHtml(attachment.mime_type || attachment.MIMEType || '')} / ${formatBytes(attachment.size_bytes || attachment.SizeBytes || 0)}</small>
    `;
    grid.appendChild(link);
  });
  container.appendChild(grid);
}

function appendCodexTextChunk(container, value) {
  const textValue = String(value || '').trim();
  if (!textValue) return;
  const p = document.createElement('p');
  p.textContent = textValue;
  container.appendChild(p);
}

function extractCodexCodeBlocks(value) {
  const source = String(value || '');
  const fencePattern = /```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)```/g;
  const blocks = [];
  let match;
  while ((match = fencePattern.exec(source)) !== null) {
    blocks.push({
      language: String(match[1] || 'code').trim().toUpperCase() || 'CODE',
      code: String(match[2] || '').replace(/^\n+|\n+$/g, '')
    });
  }
  return blocks;
}

function codexArtifactTitle(language, index) {
  return `${language || 'CODE'} ARTIFACT #${index + 1}`;
}

function renderCodexCodeBlock(container, languageValue, codeValue, artifactId = '') {
  const language = String(languageValue || 'CODE').trim().toUpperCase() || 'CODE';
  const codeBlock = document.createElement('article');
  codeBlock.className = 'codex-code-block';
  codeBlock.innerHTML = `
    <div class="codex-code-head">
      <button class="codex-code-lang" type="button">${escapeHtml(language)}</button>
      <div class="codex-code-actions">
        ${language === 'HTML' ? '<button class="codex-code-copy" type="button" data-preview-code="1">PREVIEW</button>' : ''}
        ${artifactId ? `<button class="codex-code-copy" type="button" data-open-artifact="${escapeHtml(artifactId)}">ARTIFACT</button>` : ''}
        <button class="codex-code-copy" type="button" data-copy-code="1">COPY</button>
      </div>
    </div>
  `;
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.textContent = String(codeValue || '');
  pre.appendChild(code);
  codeBlock.appendChild(pre);
  container.appendChild(codeBlock);
}

function renderCodexMessageBody(container, value) {
  const body = document.createElement('div');
  body.className = 'codex-message-body';
  const source = String(value || '');
  const fencePattern = /```([a-zA-Z0-9_+-]*)[ \t]*\n([\s\S]*?)```/g;
  let cursor = 0;
  let match;
  while ((match = fencePattern.exec(source)) !== null) {
    appendCodexTextChunk(body, source.slice(cursor, match.index));
    const language = String(match[1] || 'code').trim().toUpperCase() || 'CODE';
    renderCodexCodeBlock(body, language, String(match[2] || '').replace(/^\n+|\n+$/g, ''));
    cursor = match.index + match[0].length;
  }
  appendCodexTextChunk(body, source.slice(cursor));
  container.appendChild(body);
}

function collectCodexArtifacts(messages = []) {
  const artifacts = [];
  messages.forEach((message) => {
    const role = String(message.role || '').toLowerCase();
    if (role !== 'assistant') return;
    extractCodexCodeBlocks(codexMessageText(message)).forEach((block) => {
      artifacts.push({
        id: `artifact-${artifacts.length + 1}`,
        title: codexArtifactTitle(block.language, artifacts.length),
        language: block.language,
        code: block.code,
        createdAt: message.created_at || ''
      });
    });
  });
  return artifacts;
}

function estimateCodexUsage(messages = [], outputs = []) {
  const textChars = messages.reduce((sum, message) => sum + codexMessageText(message).length, 0);
  const userMessages = messages.filter((message) => String(message.role || '').toLowerCase() === 'user').length;
  const assistantMessages = messages.filter((message) => String(message.role || '').toLowerCase() === 'assistant').length;
  const uploadedFiles = messages.reduce((sum, message) => sum + (message.attachments || []).length, 0);
  return {
    messages: messages.length,
    userMessages,
    assistantMessages,
    estimatedTokens: Math.max(0, Math.ceil(textChars / 4)),
    artifacts: codexArtifacts.length,
    files: uploadedFiles + outputs.length
  };
}

function renderCodexUsage(messages = [], outputs = []) {
  const target = document.getElementById('codexSessionUsage');
  if (!target) return;
  const usage = estimateCodexUsage(messages, outputs);
  target.innerHTML = `
    <div><span>Messages</span><strong>${usage.messages}</strong><small>${usage.userMessages} user / ${usage.assistantMessages} ai</small></div>
    <div><span>Est. Tokens</span><strong>${usage.estimatedTokens}</strong><small>local char estimate</small></div>
    <div><span>Artifacts</span><strong>${usage.artifacts}</strong><small>code blocks</small></div>
    <div><span>Files</span><strong>${usage.files}</strong><small>uploaded + generated</small></div>
  `;
}

function renderCodexArtifacts() {
  const target = document.getElementById('codexArtifactPanel');
  if (!target) return;
  if (!codexArtifacts.length) {
    target.innerHTML = `
      <div class="codex-artifact-empty">
        <strong>ARTIFACTS</strong>
        <p>Code block dari jawaban AI akan muncul di sini.</p>
      </div>
    `;
    return;
  }
  const selected = codexArtifacts.find((item) => item.id === activeCodexArtifactId) || codexArtifacts[codexArtifacts.length - 1];
  activeCodexArtifactId = selected.id;
  target.innerHTML = `
    <div class="codex-artifact-head">
      <strong>ARTIFACTS</strong>
      <span>${codexArtifacts.length} ITEMS</span>
    </div>
    <div class="codex-artifact-tabs">
      ${codexArtifacts.map((item) => `
        <button class="${item.id === selected.id ? 'active' : ''}" type="button" data-open-artifact="${escapeHtml(item.id)}">
          ${escapeHtml(item.language)}
        </button>
      `).join('')}
    </div>
    <article class="codex-artifact-view">
      <div class="codex-artifact-title">
        <strong>${escapeHtml(selected.title)}</strong>
        <small>${escapeHtml(selected.createdAt || '')}</small>
      </div>
      <div class="codex-code-actions">
        ${selected.language === 'HTML' ? '<button class="codex-code-copy" type="button" data-preview-artifact="1">PREVIEW HTML</button>' : ''}
        <button class="codex-code-copy" type="button" data-copy-artifact="1">COPY</button>
      </div>
      <pre><code>${escapeHtml(selected.code)}</code></pre>
      ${selected.language === 'HTML' ? `<iframe class="codex-html-preview" sandbox="" srcdoc="${escapeHtml(selected.code)}"></iframe>` : ''}
    </article>
  `;
}

function previewCodexHtml(code, title = 'HTML PREVIEW') {
  const wrap = document.createElement('div');
  wrap.className = 'codex-preview-modal';
  const iframe = document.createElement('iframe');
  iframe.className = 'codex-html-preview large';
  iframe.setAttribute('sandbox', '');
  iframe.srcdoc = String(code || '');
  wrap.appendChild(iframe);
  openToolModal(title, wrap);
}

function updateCodexContextPreview(contexts = [], loading = false) {
  const target = document.getElementById('codexContextPreview');
  if (!target) return;
  if (loading) {
    target.classList.remove('hidden');
    target.innerHTML = '<strong>PROJECT CONTEXT</strong><p>Resolving context...</p>';
    return;
  }
  target.classList.toggle('hidden', !contexts.length);
  if (!contexts.length) {
    target.innerHTML = '';
    return;
  }
  target.innerHTML = `
    <strong>PROJECT CONTEXT AUTO ATTACH</strong>
    <div class="codex-context-grid">
      ${contexts.map((context) => `
        <article>
          <span>[[${escapeHtml(context.code)}]]</span>
          <small>${escapeHtml(String(context.text || '').split('\n').slice(1, 5).join(' / '))}</small>
        </article>
      `).join('')}
    </div>
  `;
}

function codexMessagesSignature(messages = [], outputs = []) {
  const messagePart = messages.map((message) => [
    message.id || '',
    message.sequence_no || '',
    message.role || '',
    message.turn_id || '',
    message.created_at || '',
    codexMessageText(message),
    JSON.stringify(message.attachments || []),
    JSON.stringify(message.output_attachments || [])
  ].join('|')).join('~');
  const outputPart = outputs.map((output) => [
    output.url || '',
    output.name || '',
    output.mime_type || '',
    output.size_bytes || '',
    output.turn_id || ''
  ].join('|')).join('~');
  return `${messagePart}::${outputPart}`;
}

function renderCodexMessages(target, messages = [], outputs = [], options = {}) {
  target.innerHTML = '';
  const imageOutputs = outputs.filter((output) => String(output.mime_type || '').startsWith('image/'));
  const outputByTurn = imageOutputs.reduce((acc, output) => {
    const turnId = String(output.turn_id || '').trim();
    if (!turnId) return acc;
    if (!acc[turnId]) acc[turnId] = [];
    acc[turnId].push(output);
    return acc;
  }, {});
  const matchedOutputKeys = new Set();
  const displayMessages = messages
    .map(normalizeCodexDisplayMessage)
    .filter(Boolean)
    .sort((a, b) => Number(a.sequence_no || 0) - Number(b.sequence_no || 0));
  codexArtifacts = collectCodexArtifacts(displayMessages);
  renderCodexArtifacts();
  renderCodexUsage(displayMessages, outputs);
  if (!displayMessages.length) return empty(target, 'NO MESSAGES IN THIS SESSION');
  const lastAssistantByTurn = new Map();
  const lastMessageByTurn = new Map();
  displayMessages.forEach((message, index) => {
    const turnId = String(message.turn_id || '').trim();
    if (!turnId) return;
    lastMessageByTurn.set(turnId, index);
    if (String(message.role || '').toLowerCase() === 'assistant') lastAssistantByTurn.set(turnId, index);
  });
  target.classList.toggle('compact-mode', codexCompactMode);
  displayMessages.forEach((message, index) => {
    const item = document.createElement('article');
    item.className = `codex-message ${message.role || 'event'}`;
    const turnId = String(message.turn_id || '').trim();
    const isAssistantMessage = String(message.role || '').toLowerCase() === 'assistant';
    const turnOutputs = isAssistantMessage && lastAssistantByTurn.get(turnId) === index
      ? (outputByTurn[turnId] || [])
      : [];
    if (turnOutputs.length) matchedOutputKeys.add(String(message.turn_id || '').trim());
    item.innerHTML = `
      <div class="codex-message-head">
        <strong>${escapeHtml(message.role === 'assistant' ? 'Assistant' : message.role === 'user' ? 'You' : message.role || 'message')}</strong>
        <small>${escapeHtml(message.created_at || '')}</small>
      </div>
    `;
    renderCodexMessageBody(item, codexMessageText(message));
    renderCodexAttachments(item, [
      ...(Array.isArray(message.attachments) ? message.attachments : []),
      ...(Array.isArray(message.output_attachments) ? message.output_attachments : []),
      ...turnOutputs
    ]);
    target.appendChild(item);
    if (turnId && !lastAssistantByTurn.has(turnId) && lastMessageByTurn.get(turnId) === index && outputByTurn[turnId]?.length) {
      const outputItem = document.createElement('article');
      outputItem.className = 'codex-message assistant output-only';
      outputItem.innerHTML = `
        <div class="codex-message-head">
          <strong>Assistant Output</strong>
          <small>generated image</small>
        </div>
      `;
      renderCodexAttachments(outputItem, outputByTurn[turnId]);
      matchedOutputKeys.add(turnId);
      target.appendChild(outputItem);
    }
  });
  if (options.stickToBottom !== false) {
    requestAnimationFrame(() => {
      target.scrollTop = target.scrollHeight;
    });
  }
}

function renderCodexOutputs(target, outputs = []) {
  const imageOutputs = outputs.filter((item) => String(item.mime_type || '').startsWith('image/'));
  if (!imageOutputs.length) return;
  const section = document.createElement('section');
  section.className = 'codex-output-section';
  section.innerHTML = '<h3>GENERATED IMAGES</h3>';
  renderCodexAttachments(section, imageOutputs);
  target.appendChild(section);
}

function paintCodexAttachmentManager() {
  const panel = document.getElementById('codexAttachmentManager');
  const target = document.getElementById('codexAttachmentItems');
  if (!panel || !target) return;
  panel.classList.toggle('hidden', !codexAttachmentManagerOpen);
  target.innerHTML = '';
  const visible = codexAttachmentItems.filter((item) => {
    const mime = String(item.mime_type || item.MIMEType || '');
    if (codexAttachmentFilter === 'images') return mime.startsWith('image/');
    if (codexAttachmentFilter === 'documents') return !mime.startsWith('image/');
    if (codexAttachmentFilter === 'generated') return item.attachmentSource === 'generated';
    return true;
  });
  panel.querySelector('[data-attachment-count]').textContent = `${visible.length} FILES`;
  panel.querySelectorAll('[data-codex-attachment-filter]').forEach((button) => {
    button.classList.toggle('active', button.dataset.codexAttachmentFilter === codexAttachmentFilter);
  });
  if (!visible.length) return empty(target, 'NO FILES IN THIS FILTER');
  renderCodexAttachments(target, visible);
}

function renderCodexAttachmentManager(messages = [], outputs = []) {
  const uploaded = messages.flatMap((message) => (message.attachments || []).map((attachment) => ({
    ...attachment,
    attachmentSource: 'uploaded'
  })));
  const generated = outputs.map((attachment) => ({ ...attachment, attachmentSource: 'generated' }));
  const seen = new Set();
  codexAttachmentItems = [...uploaded, ...generated].filter((item) => {
    const key = item.url || `${item.name}:${item.mime_type}:${item.size_bytes}`;
    if (!item.url || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  paintCodexAttachmentManager();
}

async function loadCodexSessionMessages(sessionId) {
  if (sessionId !== activeCodexSessionId) return;
  const messageBox = document.getElementById('codexMessageList');
  if (!messageBox) return;
  const hadMessages = messageBox.children.length > 0 && !messageBox.querySelector('.empty');
  if (!hadMessages) empty(messageBox, 'LOADING SESSION MESSAGES');
  const [data, outputData] = await Promise.all([
    codexApi(`/coding/messages?session_id=${encodeURIComponent(sessionId)}&limit=80`),
    codexApi(`/coding/output-files?session_id=${encodeURIComponent(sessionId)}`).catch(() => ({ files: [] }))
  ]);
  const messages = data.messages || [];
  const outputs = outputData.files || outputData.output_files || [];
  const signature = codexMessagesSignature(messages, outputs);
  const previousSignature = codexMessageRenderSignatures.get(sessionId);
  if (signature === previousSignature && hadMessages) {
    renderCodexUsage(messages.map(normalizeCodexDisplayMessage).filter(Boolean), outputs);
    return;
  }
  const distanceFromBottom = messageBox.scrollHeight - messageBox.scrollTop - messageBox.clientHeight;
  const stickToBottom = !hadMessages || distanceFromBottom < 120;
  codexMessageRenderSignatures.set(sessionId, signature);
  renderCodexMessages(messageBox, messages, outputs, { stickToBottom });
  renderCodexAttachmentManager(messages, outputs);
}

async function waitCodexChatJob(jobId, sessionId, log) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await loadCodexSessionMessages(sessionId).catch(() => {});
    const { job } = await api(`/api/codex-chat/jobs/${jobId}`);
    if (job.status === 'done') {
      updateCodexRuntimeStatus(sessionId, 'idle');
      log.textContent = 'MESSAGE COMPLETE';
      await loadCodexSessionMessages(sessionId);
      return;
    }
    if (job.status === 'failed') {
      updateCodexRuntimeStatus(sessionId, 'idle');
      log.textContent = job.error || 'CODEX CHAT FAILED';
      throw new Error(job.error || 'CODEX CHAT FAILED');
    }
    log.textContent = `CODEX IS WORKING... ${attempt + 1}`;
  }
  log.textContent = 'CODEX MASIH BERJALAN. Klik REFRESH CHAT untuk cek update.';
}

async function waitCodexRuntimeIdle(sessionId, log) {
  for (let attempt = 0; attempt < 180; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const runtime = await codexApi(`/coding/runtime/status?session_id=${encodeURIComponent(sessionId)}`).catch(() => null);
    if (runtime) {
      updateCodexRuntimeStatus(sessionId, runtime.in_flight ? 'running' : 'idle');
      if (!runtime.in_flight) {
        if (log) log.textContent = 'MESSAGE COMPLETE';
        await loadCodexSessionMessages(sessionId).catch(() => {});
        return;
      }
    }
    await loadCodexSessionMessages(sessionId).catch(() => {});
    if (log) log.textContent = `STREAM DISCONNECTED, WAITING EXISTING RUN... ${attempt + 1}`;
  }
  throw new Error('Run masih berjalan setelah stream terputus. Klik REFRESH CHAT untuk cek update.');
}

function codexWsUrl() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/codex/coding/ws`;
}

function appendLiveAssistantMessage(sessionId, text) {
  if (sessionId !== activeCodexSessionId) return null;
  const messageBox = document.getElementById('codexMessageList');
  if (!messageBox) return null;
  let live = messageBox.querySelector('[data-live-assistant="1"]');
  if (!live) {
    live = document.createElement('article');
    live.className = 'codex-message assistant live';
    live.dataset.liveAssistant = '1';
    live.innerHTML = `
      <div class="codex-message-head">
        <strong>Assistant</strong>
        <small>streaming</small>
      </div>
      <div data-live-body="1"></div>
    `;
    messageBox.appendChild(live);
  }
  const liveBody = live.querySelector('[data-live-body]');
  liveBody.innerHTML = '';
  renderCodexMessageBody(liveBody, text);
  messageBox.scrollTop = messageBox.scrollHeight;
  return live;
}

async function streamCodexChat(payload, log) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(codexWsUrl());
    let liveText = '';
    let opened = false;
    let sentToSocket = false;
    const timeout = window.setTimeout(() => {
      if (!opened) {
        try { socket.close(); } catch {}
        reject(new Error('WebSocket stream timeout'));
      }
    }, 5000);

    socket.onopen = () => {
      opened = true;
      window.clearTimeout(timeout);
      log.textContent = 'STREAMING...';
      updateCodexRuntimeStatus(payload.session_id, 'streaming');
      socket.send(JSON.stringify({ type: 'send', ...payload }));
      sentToSocket = true;
    };

    socket.onmessage = (event) => {
      let msg = {};
      try {
        msg = JSON.parse(String(event.data || '{}'));
      } catch {
        return;
      }
      const eventType = String(msg.event || '').toLowerCase();
      if (eventType === 'delta' || eventType === 'assistant_message') {
        liveText += String(msg.text || '');
        appendLiveAssistantMessage(payload.session_id, liveText);
        return;
      }
      if (eventType === 'output_files') {
        loadCodexSessionMessages(payload.session_id).catch(() => {});
        return;
      }
      if (eventType === 'runtime_status') {
        updateCodexRuntimeStatus(payload.session_id, msg.in_flight ? 'running' : 'idle');
        log.textContent = msg.in_flight ? 'CODEX IS WORKING...' : 'FINALIZING...';
        return;
      }
      if (eventType === 'done') {
        updateCodexRuntimeStatus(payload.session_id, 'idle');
        try { socket.close(); } catch {}
        resolve(msg);
        return;
      }
      if (eventType === 'error') {
        try { socket.close(); } catch {}
        const error = new Error(String(msg.message || 'Streaming failed'));
        const code = String(msg.code || '');
        error.accepted = sentToSocket && !['session_busy', 'bad_request'].includes(code);
        error.busy = code === 'session_busy';
        reject(error);
      }
    };

    socket.onerror = () => {
      window.clearTimeout(timeout);
      const error = new Error('WebSocket stream error');
      error.accepted = sentToSocket;
      reject(error);
    };
  });
}

function codexQueueFor(sessionId) {
  if (!codexChatQueues.has(sessionId)) codexChatQueues.set(sessionId, []);
  return codexChatQueues.get(sessionId);
}

function codexQueuePreview(entry) {
  if (entry.preview) return entry.preview;
  const content = codexMessageText({ role: 'user', content: entry.payload?.content || '' });
  return content.replace(/\s+/g, ' ').trim() || '[File attachment]';
}

function renderCodexQueue(sessionId) {
  const target = document.getElementById('codexChatQueue');
  if (!target || sessionId !== activeCodexSessionId) return;
  const queue = codexQueueFor(sessionId);
  const visibleQueue = queue.filter((entry) => entry.status !== 'sending');
  const sendingCount = queue.length - visibleQueue.length;
  if (queue.some((entry) => entry.status === 'sending')) updateCodexRuntimeStatus(sessionId, 'running');
  else if (visibleQueue.length) updateCodexRuntimeStatus(sessionId, 'queued');
  target.classList.toggle('hidden', !visibleQueue.length);
  if (!visibleQueue.length) {
    target.innerHTML = '';
    return;
  }
  target.innerHTML = `
    <div class="codex-queue-head">
      <strong>MESSAGE QUEUE</strong>
      <span>${visibleQueue.length} WAITING</span>
      ${sendingCount ? `<span>${sendingCount} RUNNING</span>` : ''}
      <button class="cut-button ghost" type="button" data-clear-codex-queue="${escapeHtml(sessionId)}">CLEAR WAITING</button>
    </div>
    <div class="codex-queue-items">
      ${visibleQueue.map((entry, index) => `
        <article class="codex-queue-item ${escapeHtml(entry.status)}">
          <span class="codex-queue-number">#${index + 1}</span>
          <div>
            <strong>${entry.status === 'failed' ? 'FAILED' : 'WAITING'}</strong>
            <p>${escapeHtml(codexQueuePreview(entry))}</p>
            <small>${Number(entry.attachmentCount ?? entry.payload?.attachments?.length ?? 0) ? `${Number(entry.attachmentCount ?? entry.payload?.attachments?.length)} attachment(s) / ` : ''}${escapeHtml(entry.error || entry.contextNotice || 'Ready to send')}</small>
          </div>
          ${entry.status === 'failed' ? `<button class="cut-button ghost" type="button" data-retry-codex-queue="${escapeHtml(entry.id)}">RETRY</button>` : ''}
          <button class="cut-button danger" type="button" data-remove-codex-queue="${escapeHtml(entry.id)}">REMOVE</button>
        </article>
      `).join('')}
    </div>
  `;
}

async function loadPersistentCodexQueue(sessionId) {
  const data = await api(`/api/codex-chat/queue?sessionId=${encodeURIComponent(sessionId)}`);
  codexChatQueues.set(sessionId, data.queue || []);
  renderCodexQueue(sessionId);
  return data.queue || [];
}

function startPersistentCodexQueueMonitor(sessionId) {
  if (codexPersistentQueueMonitorTimer) window.clearInterval(codexPersistentQueueMonitorTimer);
  codexPersistentQueueMonitorTimer = window.setInterval(async () => {
    try {
      const queue = await loadPersistentCodexQueue(sessionId);
      if (sessionId === activeCodexSessionId) {
        const runtime = await codexApi(`/coding/runtime/status?session_id=${encodeURIComponent(sessionId)}`).catch(() => null);
        if (runtime) updateCodexRuntimeStatus(sessionId, runtime.in_flight ? 'running' : 'idle');
        await loadCodexSessionMessages(sessionId).catch(() => {});
      }
      if (!queue.length) {
        window.clearInterval(codexPersistentQueueMonitorTimer);
        codexPersistentQueueMonitorTimer = null;
      }
    } catch {
      window.clearInterval(codexPersistentQueueMonitorTimer);
      codexPersistentQueueMonitorTimer = null;
    }
  }, 2500);
}

function syncCodexQueueMonitor() {
  const hasWaiting = [...codexChatQueues.values()].some((queue) => queue.some((entry) => entry.status === 'waiting'));
  if (hasWaiting && !codexQueueMonitorTimer) {
    codexQueueMonitorTimer = window.setInterval(() => {
      [...codexChatQueues.keys()].forEach((sessionId) => processCodexQueue(sessionId));
    }, 3000);
  } else if (!hasWaiting && codexQueueMonitorTimer) {
    window.clearInterval(codexQueueMonitorTimer);
    codexQueueMonitorTimer = null;
  }
}

async function codexSessionRunning(sessionId) {
  const sessions = await codexApi('/coding/sessions');
  const session = (sessions.sessions || []).find((item) => item.id === sessionId);
  return Boolean(session && codexRuntimeStatus(session.runtime_status) === 'running');
}

async function dispatchCodexQueueEntry(sessionId, entry) {
  const currentLog = () => sessionId === activeCodexSessionId ? document.getElementById('codexChatLog') : null;
  const log = currentLog() || { textContent: '' };
  updateCodexRuntimeStatus(sessionId, 'running');
  if (sessionId === activeCodexSessionId) await loadCodexSessionMessages(sessionId);
  try {
    await streamCodexChat(entry.payload, log);
    if (currentLog()) currentLog().textContent = entry.contextNotice ? `MESSAGE COMPLETE / ${entry.contextNotice}` : 'MESSAGE COMPLETE';
  } catch (streamErr) {
    if (streamErr.accepted) {
      if (currentLog()) currentLog().textContent = 'STREAM LOST AFTER SEND, WAITING EXISTING RUN...';
      await waitCodexRuntimeIdle(sessionId, currentLog() || log);
      return;
    }
    if (streamErr.busy) throw streamErr;
    if (currentLog()) currentLog().textContent = `STREAM FAILED (${streamErr.message}), USING BACKGROUND JOB...`;
    const { job } = await api('/api/codex-chat/send', { method: 'POST', body: JSON.stringify(entry.payload) });
    await waitCodexChatJob(job.id, sessionId, log);
    if (entry.contextNotice && currentLog() && currentLog().textContent === 'MESSAGE COMPLETE') {
      currentLog().textContent = `MESSAGE COMPLETE / ${entry.contextNotice}`;
    }
  }
  if (sessionId === activeCodexSessionId) await loadCodexSessionMessages(sessionId);
}

async function processCodexQueue(sessionId) {
  if (codexQueueDispatching.has(sessionId)) return;
  const queue = codexQueueFor(sessionId);
  const entry = queue.find((item) => item.status === 'waiting');
  if (!entry) {
    syncCodexQueueMonitor();
    return;
  }
  try {
    if (await codexSessionRunning(sessionId)) {
      renderCodexQueue(sessionId);
      syncCodexQueueMonitor();
      return;
    }
  } catch {
    syncCodexQueueMonitor();
    return;
  }
  codexQueueDispatching.add(sessionId);
  entry.status = 'sending';
  renderCodexQueue(sessionId);
  try {
    await dispatchCodexQueueEntry(sessionId, entry);
    queue.splice(queue.indexOf(entry), 1);
  } catch (err) {
    entry.status = /already|active|running|in.?flight|busy/i.test(String(err.message || '')) ? 'waiting' : 'failed';
    entry.error = err.message;
    const log = sessionId === activeCodexSessionId ? document.getElementById('codexChatLog') : null;
    if (log) log.textContent = `QUEUE FAILED: ${err.message}`;
    updateCodexRuntimeStatus(sessionId, 'idle');
  } finally {
    codexQueueDispatching.delete(sessionId);
    renderCodexQueue(sessionId);
    syncCodexQueueMonitor();
    if (queue.some((item) => item.status === 'waiting')) window.setTimeout(() => processCodexQueue(sessionId), 250);
  }
}

async function enqueueCodexChatMessage(sessionId, payload, contextNotice = '') {
  try {
    await api('/api/codex-chat/queue', {
      method: 'POST',
      body: JSON.stringify({
        payload,
        contextNotice,
        preview: codexQueuePreview({ payload })
      })
    });
    const queue = await loadPersistentCodexQueue(sessionId);
    startPersistentCodexQueueMonitor(sessionId);
    return queue.length;
  } catch (err) {
    if (err.status !== 404 && !/Not found|Agent id tidak valid/i.test(err.message)) throw err;
    const queue = codexQueueFor(sessionId);
    queue.push({
      id: window.crypto.randomUUID(),
      payload,
      contextNotice,
      status: 'waiting'
    });
    renderCodexQueue(sessionId);
    syncCodexQueueMonitor();
    processCodexQueue(sessionId);
    return queue.length;
  }
}

function renderCodexChatShell(sessions = [], runtime = null, agents = [], boundAgentId = '') {
  if (!activeCodexSessionId && sessions[0]?.id) activeCodexSessionId = sessions[0].id;
  const activeSession = sessions.find((session) => session.id === activeCodexSessionId) || sessions[0] || null;
  if (activeSession?.id) {
    activeCodexSessionId = activeSession.id;
    localStorage.setItem('pm-active-codex-session', activeCodexSessionId);
  }
  codexCompactMode = activeSession?.id && Object.prototype.hasOwnProperty.call(codexCompactBySession, activeSession.id)
    ? Boolean(codexCompactBySession[activeSession.id])
    : true;
  selectedCodexAgentId = String(boundAgentId || selectedCodexAgentId || '');
  const activeRuntimeStatus = codexRuntimeStatus(activeSession?.runtime_status);

  const modelOptions = [...new Set(sessions.map((session) => session.model).filter(Boolean))];
  const filteredSessions = sessions
    .filter((session) => {
      const searchText = `${session.title || ''} ${session.id || ''} ${session.work_dir || ''}`.toLowerCase();
      return (!codexSessionSearch || searchText.includes(codexSessionSearch.toLowerCase())) &&
        (codexSessionModelFilter === 'all' || session.model === codexSessionModelFilter);
    })
    .sort((a, b) => Number(codexPinnedSessions.has(b.id)) - Number(codexPinnedSessions.has(a.id)));
  revokeCodexPendingPreviews();
  els.codexChat.innerHTML = `
    <aside class="codex-session-list" id="codexSessionList"></aside>
    <section class="codex-chat-main">
      <div class="codex-chat-head">
        <div>
          <div class="codex-title-row">
            <strong>${escapeHtml(activeSession?.title || activeSession?.id || 'No active session')}</strong>
            <div class="codex-runtime-pill ${activeRuntimeStatus}" data-active-codex-runtime="1"><i></i><span>${activeRuntimeStatus.toUpperCase()}</span></div>
          </div>
          <small>${escapeHtml(activeSession?.model || 'gpt-5.3-codex')} / ${escapeHtml(activeSession?.sandbox_mode || 'workspace-write')}</small>
        </div>
        <div class="codex-head-actions">
          <button class="cut-button danger" type="button" data-codex-stop-run="1" ${['running', 'streaming'].includes(activeRuntimeStatus) ? '' : 'disabled'}>STOP RUN</button>
          <button class="cut-button ghost" type="button" data-codex-restart-runtime="1">RESTART RUNTIME</button>
          <button class="cut-button ghost" type="button" data-codex-continue="1">CONTINUE</button>
          <button class="cut-button ghost" type="button" data-codex-toggle-attachments="1">FILES</button>
          <label class="codex-compact-toggle">
            <input type="checkbox" data-codex-compact="1" ${codexCompactMode ? 'checked' : ''} />
            <span>COMPACT</span>
          </label>
          <button class="cut-button ghost" type="button" data-codex-refresh-chat="1">REFRESH CHAT</button>
        </div>
      </div>
      <div id="codexSessionUsage" class="codex-session-usage" aria-label="Session usage summary"></div>
      <div class="codex-chat-workspace">
        <div id="codexMessageList" class="codex-message-list"></div>
        <aside id="codexArtifactPanel" class="codex-artifact-panel" aria-label="Chat artifacts"></aside>
      </div>
      <section id="codexAttachmentManager" class="codex-attachment-manager ${codexAttachmentManagerOpen ? '' : 'hidden'}">
        <div class="codex-files-head">
          <strong>SESSION FILES</strong>
          <span data-attachment-count>0 FILES</span>
          <button class="cut-button ghost" type="button" data-codex-attachment-filter="all">ALL</button>
          <button class="cut-button ghost" type="button" data-codex-attachment-filter="images">IMAGES</button>
          <button class="cut-button ghost" type="button" data-codex-attachment-filter="documents">DOCUMENTS</button>
          <button class="cut-button ghost" type="button" data-codex-attachment-filter="generated">GENERATED</button>
        </div>
        <div id="codexAttachmentItems"></div>
      </section>
      <section id="codexChatQueue" class="codex-chat-queue hidden" aria-label="Pending chat messages"></section>
      <section id="codexContextPreview" class="codex-context-preview hidden" aria-label="Resolved project context"></section>
      <form id="codexChatForm" class="codex-chat-form">
        <textarea name="content" placeholder="Tulis pesan atau paste file / image untuk Codex..."></textarea>
        <select name="agentId" aria-label="AI Agent">
          <option value="">No AI Agent</option>
          ${agents.map((agent) => `<option value="${agent.id}" ${String(agent.id) === selectedCodexAgentId ? 'selected' : ''}>${escapeHtml(agent.parent_name ? `${agent.parent_name} / ${agent.name}` : agent.name)}</option>`).join('')}
        </select>
        <select name="model">
          ${CODEX_AGENT_MODELS.map((model) => `<option value="${escapeHtml(model)}" ${model === (activeSession?.model || 'gpt-5.3-codex') ? 'selected' : ''}>${escapeHtml(model)}</option>`).join('')}
        </select>
        <input name="workDir" value="${escapeHtml(activeSession?.work_dir || '~/')}" placeholder="Workdir" />
        <select name="sandboxMode">
          <option value="workspace-write" ${canonicalSandboxMode(activeSession?.sandbox_mode) === 'workspace-write' ? 'selected' : ''}>workspace-write</option>
          <option value="full-access" ${canonicalSandboxMode(activeSession?.sandbox_mode) === 'full-access' ? 'selected' : ''}>full-access</option>
        </select>
        <label class="file-picker">
          <input name="files" type="file" multiple />
          <span>ADD FILE</span>
          <small id="codexFileLabel">Paste or choose files</small>
        </label>
        <button class="cut-button primary" type="submit" ${activeSession?.id ? '' : 'disabled'}>SEND MESSAGE</button>
        <div id="codexPendingAttachments" class="pending-attachment-grid hidden" aria-label="Files ready to send"></div>
      </form>
      <pre id="codexChatLog"></pre>
    </section>
  `;
  codexArtifacts = [];
  activeCodexArtifactId = '';
  renderCodexArtifacts();
  renderCodexUsage([], []);

  const list = document.getElementById('codexSessionList');
  const filters = document.createElement('div');
  filters.className = 'codex-session-filters';
  filters.innerHTML = `
    <input data-codex-session-search="1" value="${escapeHtml(codexSessionSearch)}" placeholder="Search session / workdir" />
    <select data-codex-session-model="1">
      <option value="all">All models</option>
      ${modelOptions.map((model) => `<option value="${escapeHtml(model)}" ${codexSessionModelFilter === model ? 'selected' : ''}>${escapeHtml(model)}</option>`).join('')}
    </select>
  `;
  list.appendChild(filters);
  filters.querySelector('[data-codex-session-search]').addEventListener('change', (event) => {
    codexSessionSearch = event.currentTarget.value;
    renderCodexChatShell(sessions, runtime, agents, selectedCodexAgentId);
  });
  filters.querySelector('[data-codex-session-model]').addEventListener('change', (event) => {
    codexSessionModelFilter = event.currentTarget.value;
    renderCodexChatShell(sessions, runtime, agents, selectedCodexAgentId);
  });
  if (!filteredSessions.length) {
    list.appendChild(infoCard('No Sessions', [{ value: 'Klik NEW CHAT SESSION untuk mulai.' }], 'EMPTY'));
  } else {
    filteredSessions.forEach((session) => list.appendChild(sessionCard(session)));
  }
  renderCodexQueue(activeCodexSessionId);
  if (activeCodexSessionId) {
    loadPersistentCodexQueue(activeCodexSessionId)
      .then((queue) => {
        if (queue.length) startPersistentCodexQueueMonitor(activeCodexSessionId);
      })
      .catch(() => {});
  }

  const form = document.getElementById('codexChatForm');
  const textarea = form.elements.content;
  const fileInput = form.elements.files;
  const fileLabel = document.getElementById('codexFileLabel');
  const pendingPreview = document.getElementById('codexPendingAttachments');
  const composerSessionId = activeSession?.id || activeCodexSessionId;
  let pendingAttachments = [];
  let preferenceSaveTimer = null;
  let preferenceSaveVersion = 0;
  const renderPendingAttachments = () => {
    revokeCodexPendingPreviews();
    pendingPreview.innerHTML = '';
    pendingPreview.classList.toggle('hidden', !pendingAttachments.length);
    pendingAttachments.forEach((file, index) => {
      const card = document.createElement('article');
      card.className = 'pending-attachment';
      const isImage = String(file.type || '').startsWith('image/');
      let visual = '<div class="pending-file-icon">FILE</div>';
      if (isImage) {
        const objectUrl = URL.createObjectURL(file);
        codexPendingPreviewUrls.push(objectUrl);
        visual = `<img src="${escapeHtml(objectUrl)}" alt="${escapeHtml(file.name || 'pasted image')}" />`;
      }
      card.innerHTML = `
        ${visual}
        <div class="pending-attachment-info">
          <strong>${escapeHtml(file.name || 'clipboard-file')}</strong>
          <small>${escapeHtml(file.type || 'file')} / ${formatBytes(file.size)}</small>
        </div>
        <button class="pending-remove" type="button" data-remove-pending-attachment="${index}" aria-label="Remove ${escapeHtml(file.name || 'file')}">X</button>
      `;
      pendingPreview.appendChild(card);
    });
  };
  const updateAttachmentLabel = () => {
    if (!pendingAttachments.length) {
      fileLabel.textContent = 'Paste or choose files';
    } else {
      fileLabel.textContent = `${pendingAttachments.length} file(s): ${pendingAttachments.map((file) => file.name || 'clipboard').join(', ')}`;
    }
    renderPendingAttachments();
  };
  const addAttachments = (files) => {
    [...files].forEach((file) => {
      const key = `${file.name}:${file.size}:${file.lastModified}`;
      const exists = pendingAttachments.some((item) => `${item.name}:${item.size}:${item.lastModified}` === key);
      if (!exists && pendingAttachments.length < 4) pendingAttachments.push(file);
    });
    updateAttachmentLabel();
  };
  const scheduleContextPreview = () => {
    window.clearTimeout(codexContextPreviewTimer);
    const content = textarea.value;
    const codes = Array.from(content.matchAll(/\[\[([a-z0-9][a-z0-9_-]{0,63})\]\]/gi));
    if (!codes.length) {
      updateCodexContextPreview([]);
      return;
    }
    updateCodexContextPreview([], true);
    codexContextPreviewTimer = window.setTimeout(async () => {
      try {
        const result = await api('/api/project-context/resolve', {
          method: 'POST',
          body: JSON.stringify({ content, preview: true })
        });
        updateCodexContextPreview(result.contexts || []);
      } catch {
        updateCodexContextPreview([]);
      }
    }, 350);
  };
  const saveSessionPreferences = async () => {
    if (!composerSessionId) return;
    const version = ++preferenceSaveVersion;
    const log = document.getElementById('codexChatLog');
    const agentId = form.elements.agentId.value;
    selectedCodexAgentId = agentId;
    if (agentId) codexUnboundAgentSessions.delete(composerSessionId);
    else codexUnboundAgentSessions.add(composerSessionId);
    localStorage.setItem('pm-codex-unbound-agent-sessions', JSON.stringify([...codexUnboundAgentSessions]));
    try {
      let agentBindingPendingReload = false;
      await Promise.all([
        codexApi('/coding/sessions', {
          method: 'PUT',
          body: JSON.stringify({
            session_id: composerSessionId,
            title: '',
            model: form.elements.model.value,
            work_dir: form.elements.workDir.value || '~/',
            sandbox_mode: canonicalSandboxMode(form.elements.sandboxMode.value)
          })
        }),
        api('/api/ai-agents/session-selection', {
          method: 'PUT',
          body: JSON.stringify({ sessionId: composerSessionId, agentId: agentId || null })
        }).catch((err) => {
          if (err.status === 404 || /Agent id tidak valid/i.test(err.message)) {
            if (agentId) {
              return api('/api/ai-agents/apply', {
                method: 'POST',
                body: JSON.stringify({ sessionId: composerSessionId, agentId, content: '' })
              });
            }
            agentBindingPendingReload = true;
            return null;
          }
          throw err;
        })
      ]);
      if (version === preferenceSaveVersion && log) {
        log.textContent = agentBindingPendingReload
          ? 'SESSION SETTINGS SAVED / AGENT BINDING PENDING SERVICE RELOAD'
          : 'SESSION SETTINGS SAVED';
      }
    } catch (err) {
      if (version === preferenceSaveVersion && log) log.textContent = `SETTINGS SAVE FAILED: ${err.message}`;
    }
  };
  const scheduleSessionPreferencesSave = (delay = 0) => {
    window.clearTimeout(preferenceSaveTimer);
    preferenceSaveTimer = window.setTimeout(saveSessionPreferences, delay);
  };
  pendingPreview.addEventListener('click', (event) => {
    const removeButton = event.target.closest('[data-remove-pending-attachment]');
    if (!removeButton) return;
    pendingAttachments.splice(Number(removeButton.dataset.removePendingAttachment), 1);
    fileInput.value = '';
    updateAttachmentLabel();
  });
  form.elements.agentId.addEventListener('change', () => {
    selectedCodexAgentId = form.elements.agentId.value;
    const agent = agents.find((item) => String(item.id) === selectedCodexAgentId);
    if (agent) {
      form.elements.model.value = agent.default_model || form.elements.model.value;
      form.elements.workDir.value = agent.default_work_dir || '~/';
      form.elements.sandboxMode.value = canonicalSandboxMode(agent.default_sandbox_mode);
    }
    scheduleSessionPreferencesSave();
  });
  form.elements.model.addEventListener('change', () => scheduleSessionPreferencesSave());
  form.elements.sandboxMode.addEventListener('change', () => scheduleSessionPreferencesSave());
  form.elements.workDir.addEventListener('input', () => scheduleSessionPreferencesSave(450));
  form.elements.workDir.addEventListener('change', () => scheduleSessionPreferencesSave());
  fileInput.addEventListener('change', () => {
    addAttachments(fileInput.files || []);
  });
  textarea.addEventListener('paste', (event) => {
    const clipboardFiles = [...(event.clipboardData?.files || [])];
    if (!clipboardFiles.length) {
      window.setTimeout(scheduleContextPreview, 0);
      return;
    }
    event.preventDefault();
    addAttachments(clipboardFiles);
  });
  textarea.addEventListener('input', scheduleContextPreview);
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const log = document.getElementById('codexChatLog');
    const formData = new FormData(form);
    try {
      let contextNotice = '';
      const payload = Object.fromEntries(formData.entries());
      if (!String(payload.content || '').trim() && !pendingAttachments.length) {
        throw new Error('Pesan atau file wajib diisi');
      }
      payload.session_id = activeCodexSessionId;
      payload.model = payload.model || activeSession?.model || 'gpt-5.3-codex';
      payload.work_dir = payload.workDir || activeSession?.work_dir || '~/';
      payload.sandbox_mode = canonicalSandboxMode(payload.sandboxMode || activeSession?.sandbox_mode);
      setFormBusy(form, true, 'PREPARING...');
      payload.attachments = await readChatAttachments(pendingAttachments);
      delete payload.workDir;
      delete payload.sandboxMode;
      delete payload.files;
      const contextResult = await api('/api/project-context/resolve', {
        method: 'POST',
        body: JSON.stringify({ content: payload.content })
      });
      payload.content = contextResult.content;
      if (contextResult.contexts?.length) {
        contextNotice = `CONTEXT: ${contextResult.contexts.map((item) => `[[${item.code}]]`).join(', ')}`;
      }
      if (payload.agentId) {
        const applied = await api('/api/ai-agents/apply', {
          method: 'POST',
          body: JSON.stringify({
            agentId: payload.agentId,
            content: payload.content,
            sessionId: activeCodexSessionId
          })
        });
        payload.content = applied.content;
      }
      delete payload.agentId;
      setFormBusy(form, true, 'QUEUEING...');
      form.elements.content.value = '';
      updateCodexContextPreview([]);
      fileInput.value = '';
      pendingAttachments = [];
      updateAttachmentLabel();
      const queueLength = await enqueueCodexChatMessage(activeCodexSessionId, payload, contextNotice);
      log.textContent = queueLength > 1 || activeRuntimeStatus === 'running'
        ? `MESSAGE ADDED TO QUEUE / POSITION ${queueLength}`
        : 'MESSAGE QUEUED FOR SEND';
    } catch (err) {
      log.textContent = err.message;
    } finally {
      setFormBusy(form, false);
    }
  });

  if (activeCodexSessionId) {
    loadCodexSessionMessages(activeCodexSessionId).catch((err) => {
      const messageBox = document.getElementById('codexMessageList');
      if (messageBox) empty(messageBox, err.message);
    });
  }
}

async function loadCodexAccount() {
  empty(els.codexAccount, 'LOADING CODEX ACCOUNTS');
  try {
    const [accounts, total] = await Promise.all([
      codexApi('/accounts?limit=50'),
      codexApi('/accounts/total').catch(() => null)
    ]);
    els.codexAccount.innerHTML = '';
    els.codexAccount.appendChild(codexRow('Account Summary', [
      `Filtered: ${accounts.total_filtered ?? (accounts.accounts || []).length}`,
      `Total: ${total?.total ?? total?.count ?? '-'}`,
      'Dashboard CodexSess diganti nama menjadi Account di Project Manager.'
    ], 'ACCOUNT'));
    (accounts.accounts || []).forEach((account) => els.codexAccount.appendChild(accountCard(account)));
    if (!(accounts.accounts || []).length) els.codexAccount.appendChild(infoCard('No Accounts', [{ value: 'Belum ada account CodexSess yang terbaca.' }], 'EMPTY'));
  } catch (err) {
    renderCodexError(els.codexAccount, err);
  }
}

function resetAiAgentForm() {
  els.aiAgentForm.reset();
  els.aiAgentForm.elements.id.value = '';
  els.aiAgentForm.elements.defaultModel.value = 'gpt-5.5';
  els.aiAgentForm.elements.defaultWorkDir.value = '~/';
  els.aiAgentForm.elements.defaultSandboxMode.value = 'workspace-write';
  els.aiAgentForm.elements.isActive.checked = true;
  els.aiAgentFormTitle.textContent = 'NEW AI AGENT';
  els.aiAgentSubmitBtn.textContent = 'CREATE AGENT';
  els.aiAgentCancelBtn.classList.add('hidden');
}

function aiAgentCard(agent, children) {
  const card = document.createElement('article');
  card.className = `data-card agent-card ${Number(agent.is_active) ? '' : 'agent-disabled'}`;
  card.innerHTML = `
    <div class="card-head">
      <strong>${escapeHtml(agent.name)}</strong>
      <span class="badge">${Number(agent.is_active) ? 'ACTIVE' : 'DISABLED'}</span>
    </div>
    <p>${escapeHtml(agent.description || 'No description')}</p>
    <div class="agent-config">
      <code>${escapeHtml(agent.default_model)}</code>
      <code>${escapeHtml(agent.default_sandbox_mode)}</code>
      <code>${escapeHtml(agent.default_work_dir)}</code>
    </div>
    <small>${escapeHtml(agent.parent_name ? `Parent: ${agent.parent_name}` : 'Root Agent')}</small>
    ${children.length ? `<div class="agent-children"><span>SUB-AGENTS</span>${children.map((child) => `<strong>${escapeHtml(child.name)}</strong>`).join('')}</div>` : ''}
  `;
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(
    actionButton('EDIT', 'cut-button ghost', { editAgent: agent.id }),
    actionButton('DELETE', 'cut-button danger', { deleteAgent: agent.id, agentName: agent.name })
  );
  card.appendChild(actions);
  return card;
}

async function loadAiAgents() {
  empty(els.aiAgents, 'LOADING AI AGENTS');
  const { agents } = await api('/api/ai-agents?all=1');
  aiAgentCache = agents || [];
  els.aiAgents.innerHTML = '';
  els.aiAgentParentSelect.innerHTML = '<option value="">No parent / root agent</option>';
  aiAgentCache.forEach((agent) => option(els.aiAgentParentSelect, agent.id, agent.name));
  if (!aiAgentCache.length) return empty(els.aiAgents, 'NO AI AGENTS');
  const roots = aiAgentCache.filter((agent) => !agent.parent_agent_id);
  const orphanChildren = aiAgentCache.filter((agent) => agent.parent_agent_id && !aiAgentCache.some((parent) => Number(parent.id) === Number(agent.parent_agent_id)));
  [...roots, ...orphanChildren].forEach((agent) => {
    const children = aiAgentCache.filter((child) => Number(child.parent_agent_id) === Number(agent.id));
    els.aiAgents.appendChild(aiAgentCard(agent, children));
    children.forEach((child) => els.aiAgents.appendChild(aiAgentCard(child, [])));
  });
}

async function loadCodexChat() {
  empty(els.codexChat, 'LOADING CODEX CHAT');
  try {
    const sessions = await codexApi('/coding/sessions');
    const chatSessions = sessions.sessions || [];
    if (!activeCodexSessionId && chatSessions[0]?.id) activeCodexSessionId = chatSessions[0].id;
    const agentData = await api(`/api/ai-agents?sessionId=${encodeURIComponent(activeCodexSessionId || '')}`);
    if (!preserveCodexAgentSelection) {
      selectedCodexAgentId = codexUnboundAgentSessions.has(activeCodexSessionId)
        ? ''
        : String(agentData.selectedAgentId || '');
    }
    preserveCodexAgentSelection = false;
    renderCodexChatShell(chatSessions, null, agentData.agents || [], selectedCodexAgentId);
  } catch (err) {
    renderCodexError(els.codexChat, err);
  }
}

async function loadCodexSettings() {
  empty(els.codexSettings, 'LOADING CODEX SETTINGS');
  try {
    const data = await codexApi('/settings');
    els.codexSettings.innerHTML = '';
    Object.entries(data || {}).forEach(([key, value]) => {
      els.codexSettings.appendChild(typeof value === 'object' ? jsonCard(key, value, 'SETTING') : codexRow(key, [value], 'SETTING'));
    });
  } catch (err) {
    renderCodexError(els.codexSettings, err);
  }
}

async function loadCodexApi() {
  empty(els.codexApi, 'LOADING CODEX API');
  try {
    const [settings, mappings, zoKeys] = await Promise.all([
      codexApi('/settings').catch((err) => ({ error: err.message })),
      codexApi('/model-mappings').catch((err) => ({ error: err.message })),
      codexApi('/zo/keys').catch((err) => ({ error: err.message }))
    ]);
    els.codexApi.innerHTML = '';
    els.codexApi.append(
      codexRow('OpenAI Compatible API', [
        'Public base: https://codex.cloudverra.com/v1',
        'Project Manager proxy: /api/codex/v1',
        'Endpoint /v1 tetap memakai API key untuk client eksternal.',
        `API mode: ${settings.api_mode || '-'}`,
        `OpenAI endpoint: ${settings.openai_endpoint || '-'}`
      ], 'API'),
      jsonCard('Available Models', settings.available_models || [], 'MODELS'),
      jsonCard('Model Mappings', mappings, 'MAP'),
      jsonCard('Zo Keys', zoKeys, 'ZO'),
      jsonCard('Settings Snapshot', settings, 'CONFIG')
    );
  } catch (err) {
    renderCodexError(els.codexApi, err);
  }
}

async function loadCodexApiLogs() {
  empty(els.codexApiLogs, 'LOADING API LOGS');
  try {
    const data = await codexApi('/logs?limit=400');
    renderLineLogs(els.codexApiLogs, data.lines || data.logs || []);
  } catch (err) {
    renderCodexError(els.codexApiLogs, err);
  }
}

async function loadCodexSystemLogs() {
  empty(els.codexSystemLogs, 'LOADING SYSTEM LOGS');
  try {
    const data = await codexApi('/system/logs?limit=400');
    renderLineLogs(els.codexSystemLogs, data.lines || data.logs || []);
  } catch (err) {
    renderCodexError(els.codexSystemLogs, err);
  }
}

async function loadCodexAbout() {
  empty(els.codexAbout, 'LOADING CODEX ABOUT');
  try {
    const [{ meta }, version] = await Promise.all([
      codexApi('/meta'),
      codexApi('/version/check', { method: 'POST', body: JSON.stringify({}) }).catch((err) => ({ error: err.message }))
    ]);
    els.codexAbout.innerHTML = '';
    els.codexAbout.append(
      codexRow('CodexSess Service', [
        `Public URL: ${meta.publicUrl}`,
        `Base URL: ${meta.baseUrl}`,
        `Service: ${meta.service} / ${meta.serviceStatus}`,
        `Health: ${meta.health.ok ? 'ok' : 'failed'} / ${meta.health.status || meta.health.error || '-'} / ${meta.health.responseMs}ms`
      ], meta.health.ok ? 'ONLINE' : 'OFFLINE'),
      codexRow('Source & Binary', [
        `Source: ${meta.sourcePath}`,
        `Source exists: ${meta.sourceStat.exists ? 'yes' : 'no'}`,
        `Binary: ${meta.binary}`,
        `Binary exists: ${meta.binaryStat.exists ? 'yes' : 'no'}`
      ], 'DEPLOY'),
      jsonCard('Version Check', version, 'ABOUT')
    );
  } catch (err) {
    renderCodexError(els.codexAbout, err);
  }
}

function proxyHostRow(host, projectName = '') {
  const domains = Array.isArray(host.domain_names) ? host.domain_names.join(', ') : text(host.domain_names);
  const item = document.createElement('li');
  item.className = 'proxy-row';
  item.innerHTML = `
    <div>
      <strong>${escapeHtml(domains)}</strong>
      <code>${escapeHtml(`${host.forward_scheme || 'http'}://${host.forward_host}:${host.forward_port}`)}</code>
      <small>${escapeHtml(projectName || 'Not linked to project')} / ${host.ssl_forced ? 'SSL forced' : 'SSL not forced'} / ${host.enabled ? 'enabled' : 'disabled'}</small>
    </div>
  `;
  item.appendChild(actionButton('DELETE', 'cut-button danger compact-action', { proxyDelete: host.id }));
  return item;
}

function proxySection(title, hosts, projectByProxyId = new Map()) {
  const section = document.createElement('section');
  section.className = 'proxy-section';
  section.innerHTML = `<h3>${escapeHtml(title)} <span>${hosts.length}</span></h3>`;
  if (!hosts.length) {
    section.appendChild(document.createElement('ul')).className = 'proxy-list';
    section.querySelector('ul').innerHTML = '<li class="proxy-row empty-row">EMPTY</li>';
    return section;
  }
  const list = document.createElement('ul');
  list.className = 'proxy-list';
  hosts
    .slice()
    .sort((a, b) => String((a.domain_names || [])[0] || '').localeCompare(String((b.domain_names || [])[0] || '')))
    .forEach((host) => list.appendChild(proxyHostRow(host, projectByProxyId.get(Number(host.id)))));
  section.appendChild(list);
  return section;
}

function projectCard(project) {
  const domains = Array.isArray(project.domains) && project.domains.length
    ? project.domains.join(', ')
    : 'No domain assigned';
  const sslStatus = project.proxyHosts && project.proxyHosts.length
    ? project.proxyHosts.map((host) => `${host.domains.join(', ')}: ${host.sslForced ? 'SSL forced' : 'SSL not forced'}`).join(' / ')
    : 'No proxy SSL';
  const card = document.createElement('article');
  card.className = `data-card project-card ${project.state === 'running' ? 'running' : 'stopped'}`;
  card.innerHTML = `
    <div class="project-head">
      <div>
        <strong>${escapeHtml(project.displayName || project.name)}</strong>
        <small>${escapeHtml(project.label ? `Container: ${project.name}` : project.image)}</small>
      </div>
      <span class="badge">${escapeHtml(project.state)}</span>
    </div>
    <div class="context-code-row">
      <span>AI CONTEXT</span>
      <code>[[${escapeHtml(project.contextCode || project.name)}]]</code>
      <button class="cut-button ghost context-copy" type="button" data-copy-context="${escapeHtml(project.contextCode || project.name)}">COPY</button>
    </div>
    <div class="project-meta">
      <div><span>Image</span><p>${escapeHtml(project.image)}</p></div>
      <div><span>Domains</span><p>${escapeHtml(domains)}</p></div>
      <div><span>SSL</span><p>${escapeHtml(sslStatus)}</p></div>
      <div><span>Source</span><p>${escapeHtml(project.composeWorkingDir || 'Unknown')}</p></div>
      <div><span>Status</span><p>${escapeHtml(project.status)}</p></div>
      <div><span>Ports</span><code>${escapeHtml(project.ports || 'no published ports')}</code></div>
    </div>
  `;
  card.classList.add(project.state === 'running' ? 'running' : 'stopped');

  const actions = document.createElement('div');
  actions.className = 'actions project-actions';
  ['start', 'stop', 'restart'].forEach((action) => {
    actions.appendChild(actionButton(action.toUpperCase(), `icon-action ${action}`, {
      action,
      id: project.id
    }));
  });
  const viewButton = actionButton('VIEW', 'icon-action view', {
    viewDomain: Array.isArray(project.domains) && project.domains.length ? project.domains[0] : ''
  });
  if (!project.domains || !project.domains.length) viewButton.disabled = true;
  actions.appendChild(viewButton);
  actions.appendChild(actionButton('DIAGNOSE', 'icon-action tools', {
    diagnoseProject: project.id,
    projectName: project.displayName || project.name
  }));
  actions.appendChild(actionButton('AI', 'icon-action tools', {
    aiProject: project.id,
    projectName: project.displayName || project.name
  }));
  actions.appendChild(actionButton('TOOLS', 'icon-action tools', { toggleTools: project.id }));
  actions.appendChild(actionButton('EDIT', 'icon-action', {
    editProject: project.id,
    label: project.label || '',
    domains: Array.isArray(project.domains) ? project.domains.join('\n') : ''
  }));
  actions.appendChild(actionButton('DELETE', 'icon-action stop', {
    deleteProject: project.id,
    projectName: project.displayName || project.name,
    sourcePath: project.composeWorkingDir || ''
  }));
  card.appendChild(actions);

  const tools = document.createElement('div');
  tools.className = 'tools-panel hidden';
  tools.dataset.toolsPanel = project.id;
  ['shell', 'inspect', 'stats', 'compose', 'git'].forEach((tool) => {
    tools.appendChild(actionButton(tool.toUpperCase(), 'icon-action tool-button', {
      tool,
      projectId: project.id,
      projectName: project.displayName || project.name
    }));
  });
  card.appendChild(tools);
  return card;
}

function nonDockerCard(project) {
  const domains = normalizeDomains(project.domains).join(', ') || 'No domain assigned';
  const ports = normalizeDomains(project.ports).join(', ') || 'No ports assigned';
  const firstDomain = normalizeDomains(project.domains)[0] || '';
  const firstPort = normalizeDomains(project.ports)[0] || '';
  const viewUrl = firstDomain
    ? (firstDomain.startsWith('http://') || firstDomain.startsWith('https://') ? firstDomain : `https://${firstDomain}`)
    : (firstPort ? `http://127.0.0.1:${firstPort}` : '');
  const card = document.createElement('article');
  card.className = `data-card project-card ${project.status === 'online' ? 'running' : 'stopped'}`;
  card.innerHTML = `
    <div class="project-head">
      <div>
        <strong>${escapeHtml(project.nameLabel)}</strong>
        <small>Non-Docker / manual entry</small>
      </div>
      <span class="badge">${escapeHtml(project.status || 'unknown')}</span>
    </div>
    <div class="context-code-row">
      <span>AI CONTEXT</span>
      <code>[[${escapeHtml(project.contextCode || `project-${project.id}`)}]]</code>
      <button class="cut-button ghost context-copy" type="button" data-copy-context="${escapeHtml(project.contextCode || `project-${project.id}`)}">COPY</button>
    </div>
    <div class="project-meta">
      <div><span>Domains</span><p>${escapeHtml(domains)}</p></div>
      <div><span>Ports</span><code>${escapeHtml(ports)}</code></div>
      <div><span>Source</span><p>${escapeHtml(project.sourcePath || 'Unknown')}</p></div>
      <div><span>Status</span><p>${escapeHtml(project.statusCode ? `${project.statusCode} / ${project.responseMs || 0}ms` : project.lastError || 'Not checked')}</p></div>
      <div><span>Last Check</span><p>${escapeHtml(project.lastCheckedAt || 'Never')}</p></div>
      <div><span>Type</span><p>Manual / Non-Docker</p></div>
    </div>
  `;
  const actions = document.createElement('div');
  actions.className = 'actions project-actions';
  const viewButton = actionButton('VIEW', 'icon-action view', { viewUrl });
  if (!viewUrl) viewButton.disabled = true;
  actions.appendChild(viewButton);
  actions.appendChild(actionButton('EDIT', 'icon-action', {
    editNonDocker: project.id,
    nameLabel: project.nameLabel || '',
    domains: project.domains || '',
    ports: project.ports || '',
    sourcePath: project.sourcePath || ''
  }));
  actions.appendChild(actionButton('DELETE', 'icon-action stop', {
    deleteNonDocker: project.id,
    projectName: project.nameLabel || ''
  }));
  card.appendChild(actions);
  return card;
}

function openProjectModal(projectId, label, domains) {
  els.projectEditForm.elements.id.value = projectId;
  els.projectEditForm.elements.label.value = label || '';
  els.projectEditForm.elements.domains.value = domains || '';
  els.projectEditForm.dataset.originalDomains = normalizeDomains(domains || '').join('\n');
  els.projectEditLog.textContent = '';
  els.projectModal.classList.remove('hidden');
}

function normalizeDomains(value) {
  return String(value || '')
    .split(/[\s,]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .sort();
}

function sameDomains(left, right) {
  return normalizeDomains(left).join(',') === normalizeDomains(right).join(',');
}

function closeProjectModal() {
  els.projectModal.classList.add('hidden');
  els.projectEditForm.reset();
  delete els.projectEditForm.dataset.originalDomains;
  els.projectEditLog.textContent = '';
}

function openCreateProjectModal() {
  els.log.textContent = '';
  els.createProjectModal.classList.remove('hidden');
}

function closeCreateProjectModal() {
  els.createProjectModal.classList.add('hidden');
  els.createForm.reset();
  els.log.textContent = '';
}

function openDeleteProjectModal(projectId, projectName, sourcePath) {
  els.deleteProjectForm.elements.id.value = projectId;
  els.deleteProjectForm.elements.deleteSource.checked = false;
  els.deleteProjectForm.elements.deleteSource.disabled = !sourcePath;
  els.deleteProjectName.textContent = projectName;
  els.deleteProjectSource.textContent = sourcePath ? `Source: ${sourcePath}` : 'Source path tidak tersedia.';
  els.deleteProjectPlan.innerHTML = '<strong>DELETE PLAN</strong><p>Loading ownership map...</p>';
  els.deleteProjectLog.textContent = '';
  els.deleteProjectModal.classList.remove('hidden');
  loadDeleteProjectPlan(projectId, false).catch((err) => {
    els.deleteProjectPlan.innerHTML = `<strong>DELETE PLAN</strong><p>${escapeHtml(err.message)}</p>`;
  });
}

async function loadDeleteProjectPlan(projectId, deleteSource) {
  const plan = await api(`/api/projects/${projectId}/delete-plan?deleteSource=${deleteSource ? '1' : '0'}`);
  els.deleteProjectPlan.innerHTML = `
    <strong>DELETE PLAN</strong>
    <ul>
      ${(plan.items || []).map((item) => `<li><span>${escapeHtml(item.type)}</span><code>${escapeHtml(item.value)}</code><b>${escapeHtml(item.action)}</b></li>`).join('')}
    </ul>
    <small>${plan.safeSource ? 'Source path passed safety check.' : 'Source path tidak aman/tidak tersedia untuk auto delete.'}</small>
  `;
}

function openNonDockerModal(project = {}) {
  els.nonDockerForm.reset();
  els.nonDockerForm.elements.id.value = project.id || '';
  els.nonDockerForm.elements.nameLabel.value = project.nameLabel || '';
  els.nonDockerForm.elements.domains.value = project.domains || '';
  els.nonDockerForm.elements.ports.value = project.ports || '';
  els.nonDockerForm.elements.sourcePath.value = project.sourcePath || '';
  els.nonDockerLog.textContent = '';
  els.nonDockerModal.classList.remove('hidden');
}

function closeNonDockerModal() {
  els.nonDockerModal.classList.add('hidden');
  els.nonDockerForm.reset();
  els.nonDockerLog.textContent = '';
}

function closeDeleteProjectModal() {
  els.deleteProjectModal.classList.add('hidden');
  els.deleteProjectForm.reset();
  els.deleteProjectLog.textContent = '';
}

function openToolModal(title, body) {
  els.toolModalTitle.textContent = title;
  els.toolModalBody.innerHTML = '';
  els.toolModalBody.appendChild(body);
  els.toolModal.classList.remove('hidden');
}

function closeToolModal() {
  if (terminalPollTimer) {
    clearInterval(terminalPollTimer);
    terminalPollTimer = null;
  }
  if (activeTerminalSessionId) {
    api(`/api/terminal-sessions/${activeTerminalSessionId}`, { method: 'DELETE' }).catch(() => {});
    activeTerminalSessionId = '';
  }
  els.toolModal.classList.add('hidden');
  els.toolModalBody.innerHTML = '';
}

function outputBlock(text = '') {
  const pre = document.createElement('pre');
  pre.className = 'terminal tool-output';
  pre.textContent = text;
  return pre;
}

async function openInspect(projectId, name) {
  const body = outputBlock('LOADING INSPECT...');
  openToolModal(`INSPECT ${name}`, body);
  try {
    const data = await api(`/api/projects/${projectId}/inspect`);
    body.textContent = JSON.stringify(data.inspect, null, 2);
  } catch (err) {
    body.textContent = err.message;
  }
}

async function openStats(projectId, name) {
  const body = outputBlock('LOADING STATS...');
  openToolModal(`STATS ${name}`, body);
  try {
    const data = await api(`/api/projects/${projectId}/stats`);
    body.textContent = JSON.stringify(data.stats, null, 2);
  } catch (err) {
    body.textContent = err.message;
  }
}

async function openShell(projectId, name) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="terminal-session-bar">
      <span>Interactive shell</span>
      <button class="cut-button danger" type="button" data-terminal-interrupt="1">CTRL+C</button>
    </div>
    <pre class="terminal tool-output interactive-terminal">STARTING TERMINAL...</pre>
    <form class="stack" id="shellForm">
      <label>Terminal Input</label>
      <input name="command" autocomplete="off" placeholder="Type a command and press Enter" />
      <div class="terminal-presets">
        <button class="cut-button ghost" type="button" data-shell-preset="pwd && ls -la">LS</button>
        <button class="cut-button ghost" type="button" data-shell-preset="ps aux | head -30">PS</button>
        <button class="cut-button ghost" type="button" data-shell-preset="env | sort">ENV</button>
        <button class="cut-button ghost" type="button" data-shell-preset="df -h && free -m">DISK/MEM</button>
      </div>
      <select name="history" class="shell-history"><option value="">Command history</option></select>
      <button class="cut-button primary" type="submit">SEND INPUT</button>
    </form>
  `;
  openToolModal(`SHELL ${name}`, wrap);
  const out = wrap.querySelector('.interactive-terminal');
  const historyKey = `pm-shell-history:${projectId}`;
  const historySelect = wrap.querySelector('[name="history"]');
  const commandInput = wrap.querySelector('[name="command"]');
  const renderHistory = () => {
    const items = JSON.parse(localStorage.getItem(historyKey) || '[]');
    historySelect.innerHTML = '<option value="">Command history</option>';
    items.forEach((cmd) => option(historySelect, cmd, cmd));
  };
  renderHistory();
  wrap.querySelectorAll('[data-shell-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      commandInput.value = btn.dataset.shellPreset;
      commandInput.focus();
    });
  });
  historySelect.addEventListener('change', () => {
    if (historySelect.value) commandInput.value = historySelect.value;
  });
  try {
    const { session } = await api(`/api/projects/${projectId}/terminal`, { method: 'POST', body: '{}' });
    activeTerminalSessionId = session.id;
    const poll = async () => {
      if (!activeTerminalSessionId) return;
      try {
        const result = await api(`/api/terminal-sessions/${activeTerminalSessionId}`);
        out.textContent = result.session.output || 'Terminal connected.';
        out.scrollTop = out.scrollHeight;
        if (result.session.status !== 'running' && result.session.status !== 'closing') {
          clearInterval(terminalPollTimer);
          terminalPollTimer = null;
        }
      } catch (err) {
        out.textContent = err.message;
      }
    };
    await poll();
    terminalPollTimer = setInterval(poll, 700);
  } catch (err) {
    out.textContent = err.message;
    wrap.querySelector('form button[type="submit"]').disabled = true;
  }
  wrap.querySelector('[data-terminal-interrupt]').addEventListener('click', async () => {
    if (!activeTerminalSessionId) return;
    await api(`/api/terminal-sessions/${activeTerminalSessionId}/input`, {
      method: 'POST',
      body: JSON.stringify({ input: '\u0003' })
    });
  });
  wrap.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    if (!payload.command || !activeTerminalSessionId) return;
    setFormBusy(form, true, 'SENDING...');
    try {
      await api(`/api/terminal-sessions/${activeTerminalSessionId}/input`, {
        method: 'POST',
        body: JSON.stringify({ input: `${payload.command}\n` })
      });
      const current = JSON.parse(localStorage.getItem(historyKey) || '[]').filter((cmd) => cmd !== payload.command);
      localStorage.setItem(historyKey, JSON.stringify([payload.command, ...current].slice(0, 12)));
      renderHistory();
      commandInput.value = '';
      commandInput.focus();
    } catch (err) {
      out.textContent = err.message;
    } finally {
      setFormBusy(form, false);
    }
  });
}

async function openCompose(projectId, name) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <form class="stack" id="composeForm">
      <label>Compose File</label>
      <textarea name="content" class="code-editor"></textarea>
      <label class="toggle-row">
        <input name="deploy" type="checkbox" />
        <span>Deploy setelah save</span>
      </label>
      <button class="cut-button primary" type="submit">SAVE COMPOSE</button>
    </form>
  `;
  const out = outputBlock('LOADING COMPOSE...');
  wrap.appendChild(out);
  openToolModal(`COMPOSE ${name}`, wrap);
  const form = wrap.querySelector('form');
  try {
    const data = await api(`/api/projects/${projectId}/compose`);
    form.elements.content.value = data.content;
    out.textContent = `File: ${data.file}`;
  } catch (err) {
    form.querySelector('button[type="submit"]').disabled = true;
    out.textContent = err.message;
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(form).entries());
    payload.deploy = Boolean(payload.deploy);
    setFormBusy(form, true, payload.deploy ? 'SAVING + DEPLOY...' : 'SAVING...');
    try {
      const data = await api(`/api/projects/${projectId}/compose`, {
        method: 'PUT',
        body: JSON.stringify(payload)
      });
      out.textContent = data.deployOutput || `Saved: ${data.file}`;
    } catch (err) {
      out.textContent = err.message;
    } finally {
      setFormBusy(form, false);
    }
  });
}

function fillGitPanel(wrap, data) {
  if (!data.isRepo) {
    wrap.innerHTML = `<div class="empty">SOURCE IS NOT A GIT REPOSITORY<br>${escapeHtml(data.sourcePath || '')}</div>`;
    return;
  }
  wrap.innerHTML = `
    <div class="git-summary">
      <div><span>Repository</span><p>${escapeHtml(data.remote || 'No origin remote')}</p></div>
      <div><span>Branch</span><code>${escapeHtml(data.branch)}</code></div>
      <div><span>Commit</span><code>${escapeHtml(data.commitSha || '-')}</code></div>
      <div><span>Working Tree</span><strong class="${data.dirty ? 'git-dirty' : 'git-clean'}">${data.dirty ? 'DIRTY' : 'CLEAN'}</strong></div>
      <div class="git-wide"><span>Last Commit</span><p>${escapeHtml(data.lastCommit || '-')}</p></div>
      <div class="git-wide"><span>Source</span><p>${escapeHtml(data.sourcePath)}</p></div>
    </div>
    <div class="actions git-actions">
      <button class="cut-button ghost" type="button" data-git-action="refresh">REFRESH</button>
      <button class="cut-button primary" type="button" data-git-action="pull">PULL FF-ONLY</button>
      <button class="cut-button danger" type="button" data-git-action="deploy">DEPLOY COMPOSE</button>
    </div>
    <pre class="terminal tool-output git-output">${escapeHtml(data.changedFiles?.length ? data.changedFiles.join('\n') : 'Working tree clean.')}</pre>
    <section class="git-history">
      <h4>DEPLOY HISTORY</h4>
      ${data.history?.length ? data.history.map((entry) => `
        <article>
          <strong>${escapeHtml(entry.action)}</strong>
          <code>${escapeHtml(entry.commitSha || '-')}</code>
          <span>${escapeHtml(entry.branch || '-')} / ${escapeHtml(entry.createdAt)}</span>
          <p>${escapeHtml(entry.detail || '-')}</p>
        </article>
      `).join('') : '<div class="empty">NO DEPLOY HISTORY</div>'}
    </section>
  `;
}

async function openGit(projectId, name) {
  const wrap = document.createElement('div');
  wrap.className = 'git-panel';
  wrap.innerHTML = '<div class="empty">LOADING GIT STATUS...</div>';
  openToolModal(`GIT ${name}`, wrap);
  const refresh = async () => {
    try {
      const data = await api(`/api/projects/${projectId}/git`);
      fillGitPanel(wrap, data);
    } catch (err) {
      wrap.innerHTML = `<pre class="terminal tool-output">${escapeHtml(err.message)}</pre>`;
    }
  };
  await refresh();
  wrap.addEventListener('click', async (event) => {
    const actionButtonElement = event.target.closest('[data-git-action]');
    if (!actionButtonElement) return;
    const action = actionButtonElement.dataset.gitAction;
    if (action === 'refresh') return refresh();
    if (action === 'deploy' && !window.confirm(`Deploy current compose stack for "${name}"?`)) return;
    actionButtonElement.disabled = true;
    const output = wrap.querySelector('.git-output');
    if (output) output.textContent = action === 'pull' ? 'PULLING FROM ORIGIN...' : 'DEPLOYING COMPOSE STACK...';
    try {
      const result = await api(`/api/projects/${projectId}/git/${action}`, { method: 'POST', body: '{}' });
      fillGitPanel(wrap, result.git);
      const refreshedOutput = wrap.querySelector('.git-output');
      if (refreshedOutput) refreshedOutput.textContent = result.output || `${action.toUpperCase()} complete.`;
    } catch (err) {
      if (output) output.textContent = err.message;
      actionButtonElement.disabled = false;
    }
  });
}

function renderProjectSelects(projects) {
  projectCache = projects;
  [els.networkContainerSelect, els.logsContainerSelect].forEach((select) => {
    select.innerHTML = '';
    projects.forEach((project) => option(select, project.id, project.name));
  });
}

async function loadProjects() {
  empty(els.projects, 'LOADING PROJECTS');
  empty(els.nonDockerProjects, 'LOADING NON-DOCKER PROJECTS');
  const [{ projects, proxyError }, nonDockerResult] = await Promise.all([
    api('/api/projects'),
    api('/api/non-docker-projects')
  ]);
  renderProjectSelects(projects);
  const visibleProjects = projects.filter((project) => !project.dependency);
  renderDockerProjectSummary(visibleProjects);
  els.projects.innerHTML = '';
  if (proxyError) {
    els.projects.appendChild(infoCard('Proxy Warning', [{ value: proxyError }], 'NPM'));
  }
  if (!visibleProjects.length) {
    empty(els.projects, 'NO DOCKER PROJECTS');
  } else {
    visibleProjects.forEach((project) => els.projects.appendChild(projectCard(project)));
  }
  els.nonDockerProjects.innerHTML = '';
  renderNonDockerProjectSummary(nonDockerResult.projects || []);
  if (!nonDockerResult.projects.length) return empty(els.nonDockerProjects, 'NO NON-DOCKER PROJECTS');
  nonDockerResult.projects.forEach((project) => els.nonDockerProjects.appendChild(nonDockerCard(project)));
}

async function loadDashboard() {
  empty(els.dashboard, 'LOADING DASHBOARD');
  empty(els.systemHealth, 'LOADING SYSTEM HEALTH');
  empty(els.activityLogs, 'LOADING ACTIVITY LOGS');
  const data = await api('/api/dashboard');
  els.dashboard.innerHTML = '';
  Object.entries(data.counts).forEach(([key, value]) => {
    const card = document.createElement('article');
    card.className = 'metric-card';
    card.innerHTML = `<span>${key}</span><strong>${value}</strong>`;
    els.dashboard.appendChild(card);
  });
  if (data.proxyError) {
    const warn = infoCard('Proxy Warning', [{ value: data.proxyError }], 'NPM');
    els.dashboard.appendChild(warn);
  }
  renderSystemHealth(data.systemHealth);
  renderActivityLogs(data.activityLogs);
}

async function loadDomains() {
  empty(els.domains, 'LOADING DOMAINS');
  const [{ proxyHosts }, projectResult] = await Promise.all([
    api('/api/proxy-hosts'),
    api('/api/projects')
  ]);
  els.domains.innerHTML = '';
  if (!proxyHosts.length) return empty(els.domains, 'NO PROXY HOSTS');
  const projectByProxyId = new Map();
  (projectResult.projects || [])
    .filter((project) => !project.dependency)
    .forEach((project) => {
      (project.proxyHosts || []).forEach((host) => {
        projectByProxyId.set(Number(host.id), project.displayName || project.name);
      });
    });
  const linked = proxyHosts.filter((host) => projectByProxyId.has(Number(host.id)));
  const notLinked = proxyHosts.filter((host) => !projectByProxyId.has(Number(host.id)));
  const summary = infoCard('NPM Proxy Hosts', [
    { value: `${proxyHosts.length} total / ${linked.length} linked to projects / ${notLinked.length} not in project list` }
  ], 'NPM');
  els.domains.append(
    summary,
    proxySection('All Proxy Hosts', proxyHosts, projectByProxyId)
  );
}

async function loadUsers() {
  if (!currentUser || currentUser.role !== 'admin') return;
  empty(els.users, 'LOADING USERS');
  const { users } = await api('/api/users');
  els.users.innerHTML = '';
  users.forEach((user) => {
    const card = infoCard(user.name, [
      { value: user.email },
      { value: `Created ${user.created_at}` }
    ], user.role);
    card.appendChild(actionButton('EDIT', 'cut-button ghost', {
      editUser: user.id,
      name: user.name,
      email: user.email,
      role: user.role
    }));
    if (currentUser.id !== user.id) {
      card.appendChild(actionButton('DELETE', 'cut-button danger', { userId: user.id }));
    }
    els.users.appendChild(card);
  });
}

async function loadImages() {
  empty(els.images, 'LOADING IMAGES');
  const { images } = await api('/api/images');
  els.images.innerHTML = '';
  if (!images.length) return empty(els.images, 'NO IMAGES');
  const sortedImages = [...images].sort((a, b) => {
    if (els.imageSort.value === 'storage') return imageSizeBytes(b.size) - imageSizeBytes(a.size);
    return `${a.repository}:${a.tag}`.localeCompare(`${b.repository}:${b.tag}`);
  });
  sortedImages.forEach((image) => {
    const ref = `${image.repository}:${image.tag}`;
    const card = infoCard(ref, [
      { value: image.id, code: true },
      { value: `${image.created} / ${image.size}` }
    ], 'IMAGE');
    card.appendChild(actionButton('DELETE', 'cut-button danger', { image: ref }));
    els.images.appendChild(card);
  });
}

function imageSizeBytes(size) {
  const match = String(size || '').match(/^([\d.]+)\s*([KMGT]?B)$/i);
  if (!match) return 0;
  const value = Number(match[1]);
  const unit = match[2].toUpperCase();
  const scale = { B: 1, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 };
  return value * (scale[unit] || 1);
}

async function loadNetworks() {
  empty(els.networks, 'LOADING NETWORKS');
  const { networks, projects } = await api('/api/networks');
  networkCache = networks;
  renderProjectSelects(projects);
  els.networkSelect.innerHTML = '';
  networks.forEach((network) => option(els.networkSelect, network.name, network.name));
  els.networks.innerHTML = '';
  networks.forEach((network) => {
    els.networks.appendChild(infoCard(network.name, [
      { value: network.id, code: true },
      { value: `${network.driver} / ${network.scope}` }
    ], 'NET'));
  });
}

async function loadVolumes() {
  empty(els.volumes, 'LOADING VOLUMES');
  const { volumes } = await api('/api/volumes');
  els.volumes.innerHTML = '';
  if (!volumes.length) return empty(els.volumes, 'NO VOLUMES');
  volumes.forEach((volume) => {
    const card = infoCard(volume.name, [
      { value: `${volume.driver} / ${volume.scope || '-'}` }
    ], 'VOL');
    card.appendChild(actionButton('DELETE', 'cut-button danger', { volume: volume.name }));
    els.volumes.appendChild(card);
  });
}

async function loadLogsOptions() {
  const { projects } = await api('/api/projects');
  renderProjectSelects(projects);
  if (!els.logsOutput.textContent) els.logsOutput.textContent = 'Select container and load logs.';
}

async function loadSettings() {
  empty(els.settings, 'LOADING SETTINGS');
  const { settings } = await api('/api/settings');
  els.settings.innerHTML = '';
  const backupCard = infoCard('Backup & Restore', [
    { value: 'Export Project Manager database, or restore a previous JSON backup.' }
  ], 'BACKUP');
  backupCard.append(
    actionButton('BACKUP', 'cut-button primary', { backupPm: '1' }),
    actionButton('RESTORE', 'cut-button ghost', { restorePm: '1' })
  );
  els.settings.appendChild(backupCard);
  Object.entries(settings).forEach(([key, value]) => {
    els.settings.appendChild(infoCard(key, [{ value: text(value), code: true }], 'CFG'));
  });
}

const loaders = {
  dashboard: loadDashboard,
  discovery: loadDiscovery,
  projects: loadProjects,
  domains: loadDomains,
  users: loadUsers,
  images: loadImages,
  networks: loadNetworks,
  volumes: loadVolumes,
  aiAgents: loadAiAgents,
  codexAccount: loadCodexAccount,
  codexChat: loadCodexChat,
  codexSettings: loadCodexSettings,
  codexApi: loadCodexApi,
  codexApiLogs: loadCodexApiLogs,
  codexSystemLogs: loadCodexSystemLogs,
  codexAbout: loadCodexAbout,
  logs: loadLogsOptions,
  settings: loadSettings
};

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll('.tab').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
  document.querySelectorAll('.tab-panel').forEach((panel) => panel.classList.remove('active'));
  document.getElementById(`${tab}Tab`).classList.add('active');
  pageTitle.textContent = document.querySelector(`[data-tab="${tab}"]`).textContent.replace(/^\d+\s/, '');
  loaders[tab]().catch((err) => {
    const panel = document.getElementById(`${tab}Tab`);
    const target = panel.querySelector('.list-grid, .projects, .dashboard-grid') || panel;
    empty(target, err.message);
  });
}

function switchProjectView(view) {
  activeProjectView = view;
  document.querySelectorAll('.project-subtab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.projectView === view);
  });
  els.dockerProjectPanel.classList.toggle('active', view === 'docker');
  els.nonDockerProjectPanel.classList.toggle('active', view === 'nonDocker');
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  loginMessage.textContent = '';
  const payload = Object.fromEntries(new FormData(loginForm).entries());
  setFormBusy(loginForm, true, 'LOGGING IN...');
  try {
    const { user } = await api('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
    loginForm.reset();
    showApp(user);
  } catch (err) {
    loginMessage.textContent = err.message;
  } finally {
    setFormBusy(loginForm, false);
  }
});

logoutBtn.addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  showLogin();
});

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

document.querySelectorAll('.project-subtab').forEach((btn) => {
  btn.addEventListener('click', () => switchProjectView(btn.dataset.projectView));
});

refreshBtn.addEventListener('click', () => switchTab(activeTab));

els.openCreateProjectBtn.addEventListener('click', openCreateProjectModal);
els.createProjectClose.addEventListener('click', closeCreateProjectModal);
els.createProjectModal.addEventListener('click', (e) => {
  if (e.target === els.createProjectModal) closeCreateProjectModal();
});

els.openNonDockerBtn.addEventListener('click', () => openNonDockerModal());
els.nonDockerModalClose.addEventListener('click', closeNonDockerModal);
els.nonDockerModal.addEventListener('click', (e) => {
  if (e.target === els.nonDockerModal) closeNonDockerModal();
});

els.imageSort.addEventListener('change', loadImages);

els.codexNewSessionBtn.addEventListener('click', async () => {
  els.codexNewSessionBtn.disabled = true;
  els.codexNewSessionBtn.textContent = 'CREATING...';
  try {
    const currentComposer = document.getElementById('codexChatForm');
    const data = await codexApi('/coding/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: '',
        model: currentComposer?.elements.model.value || 'gpt-5.3-codex',
        work_dir: currentComposer?.elements.workDir.value || '~/',
        sandbox_mode: canonicalSandboxMode(currentComposer?.elements.sandboxMode.value)
      })
    });
    activeCodexSessionId = data.session?.id || '';
    localStorage.setItem('pm-active-codex-session', activeCodexSessionId);
    selectedCodexAgentId = currentComposer?.elements.agentId.value || '';
    if (selectedCodexAgentId) codexUnboundAgentSessions.delete(activeCodexSessionId);
    else codexUnboundAgentSessions.add(activeCodexSessionId);
    localStorage.setItem('pm-codex-unbound-agent-sessions', JSON.stringify([...codexUnboundAgentSessions]));
    if (activeCodexSessionId && selectedCodexAgentId) {
      await api('/api/ai-agents/session-selection', {
        method: 'PUT',
        body: JSON.stringify({ sessionId: activeCodexSessionId, agentId: selectedCodexAgentId })
      }).catch((err) => {
        if (err.status === 404 || /Agent id tidak valid/i.test(err.message)) {
          return api('/api/ai-agents/apply', {
            method: 'POST',
            body: JSON.stringify({ sessionId: activeCodexSessionId, agentId: selectedCodexAgentId, content: '' })
          });
        }
        throw err;
      });
    }
    preserveCodexAgentSelection = true;
    await loadCodexChat();
  } catch (err) {
    renderCodexError(els.codexChat, err);
  } finally {
    els.codexNewSessionBtn.disabled = false;
    els.codexNewSessionBtn.textContent = 'NEW CHAT SESSION';
  }
});

els.refreshDiscoveryBtn?.addEventListener('click', () => loadDiscovery().catch((err) => {
  empty(els.discoveryCandidates, err.message);
}));

els.runHealthMonitorBtn?.addEventListener('click', async () => {
  els.runHealthMonitorBtn.disabled = true;
  els.runHealthMonitorBtn.textContent = 'CHECKING...';
  try {
    const data = await api('/api/health-monitor?alert=1');
    renderHealthMonitor(data);
  } finally {
    els.runHealthMonitorBtn.disabled = false;
    els.runHealthMonitorBtn.textContent = 'RUN HEALTH + ALERT';
  }
});

document.addEventListener('click', async (e) => {
  const copyCodeBtn = e.target.closest('button[data-copy-code]');
  if (copyCodeBtn) {
    const block = copyCodeBtn.closest('.codex-code-block');
    const code = block?.querySelector('code')?.textContent || '';
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      const original = copyCodeBtn.textContent;
      copyCodeBtn.textContent = 'COPIED';
      window.setTimeout(() => { copyCodeBtn.textContent = original; }, 900);
    } catch {
      window.prompt('Copy code', code);
    }
    return;
  }

  const previewCodeBtn = e.target.closest('button[data-preview-code]');
  if (previewCodeBtn) {
    const block = previewCodeBtn.closest('.codex-code-block');
    previewCodexHtml(block?.querySelector('code')?.textContent || '');
    return;
  }

  const openArtifactBtn = e.target.closest('button[data-open-artifact]');
  if (openArtifactBtn) {
    activeCodexArtifactId = openArtifactBtn.dataset.openArtifact;
    renderCodexArtifacts();
    document.getElementById('codexArtifactPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }

  const copyArtifactBtn = e.target.closest('button[data-copy-artifact]');
  if (copyArtifactBtn) {
    const artifact = codexArtifacts.find((item) => item.id === activeCodexArtifactId);
    if (!artifact) return;
    try {
      await navigator.clipboard.writeText(artifact.code);
      const original = copyArtifactBtn.textContent;
      copyArtifactBtn.textContent = 'COPIED';
      window.setTimeout(() => { copyArtifactBtn.textContent = original; }, 900);
    } catch {
      window.prompt('Copy artifact', artifact.code);
    }
    return;
  }

  const previewArtifactBtn = e.target.closest('button[data-preview-artifact]');
  if (previewArtifactBtn) {
    const artifact = codexArtifacts.find((item) => item.id === activeCodexArtifactId);
    if (artifact) previewCodexHtml(artifact.code, artifact.title);
    return;
  }

  const removeQueueBtn = e.target.closest('button[data-remove-codex-queue]');
  if (removeQueueBtn) {
    const queue = codexQueueFor(activeCodexSessionId);
    const index = queue.findIndex((entry) => entry.id === removeQueueBtn.dataset.removeCodexQueue && entry.status !== 'sending');
    if (index >= 0 && !queue[index].payload) {
      await api(`/api/codex-chat/queue/${queue[index].id}`, { method: 'DELETE' });
      await loadPersistentCodexQueue(activeCodexSessionId);
      return;
    }
    if (index >= 0) queue.splice(index, 1);
    renderCodexQueue(activeCodexSessionId);
    syncCodexQueueMonitor();
    return;
  }

  const retryQueueBtn = e.target.closest('button[data-retry-codex-queue]');
  if (retryQueueBtn) {
    const entry = codexQueueFor(activeCodexSessionId).find((item) => item.id === retryQueueBtn.dataset.retryCodexQueue);
    if (entry) {
      if (!entry.payload) {
        await api(`/api/codex-chat/queue/${entry.id}/retry`, { method: 'POST', body: '{}' });
        await loadPersistentCodexQueue(activeCodexSessionId);
        startPersistentCodexQueueMonitor(activeCodexSessionId);
        return;
      }
      entry.status = 'waiting';
      entry.error = '';
      renderCodexQueue(activeCodexSessionId);
      syncCodexQueueMonitor();
      processCodexQueue(activeCodexSessionId);
    }
    return;
  }

  const clearQueueBtn = e.target.closest('button[data-clear-codex-queue]');
  if (clearQueueBtn) {
    const queue = codexQueueFor(clearQueueBtn.dataset.clearCodexQueue);
    if (queue.some((entry) => !entry.payload)) {
      await api(`/api/codex-chat/queue?sessionId=${encodeURIComponent(clearQueueBtn.dataset.clearCodexQueue)}`, { method: 'DELETE' });
      await loadPersistentCodexQueue(clearQueueBtn.dataset.clearCodexQueue);
      return;
    }
    codexChatQueues.set(clearQueueBtn.dataset.clearCodexQueue, queue.filter((entry) => entry.status === 'sending'));
    renderCodexQueue(activeCodexSessionId);
    syncCodexQueueMonitor();
    return;
  }

  const copyContextBtn = e.target.closest('button[data-copy-context]');
  if (copyContextBtn) {
    const value = `[[${copyContextBtn.dataset.copyContext}]]`;
    try {
      await navigator.clipboard.writeText(value);
      const original = copyContextBtn.textContent;
      copyContextBtn.textContent = 'COPIED';
      window.setTimeout(() => { copyContextBtn.textContent = original; }, 900);
    } catch {
      window.prompt('Copy project context code', value);
    }
    return;
  }

  const backupBtn = e.target.closest('button[data-backup-pm]');
  if (backupBtn) {
    const backup = await api('/api/backup');
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `project-manager-backup-${new Date().toISOString().replaceAll(':', '-')}.json`;
    link.click();
    URL.revokeObjectURL(url);
    return;
  }

  const restoreBtn = e.target.closest('button[data-restore-pm]');
  if (restoreBtn) {
    els.restoreBackupInput.value = '';
    els.restoreBackupInput.click();
    return;
  }

  const codexAccountBtn = e.target.closest('button[data-codex-account-action]');
  if (codexAccountBtn) {
    const accountId = codexAccountBtn.dataset.accountId;
    const action = codexAccountBtn.dataset.codexAccountAction;
    const endpoint = action === 'use-api'
      ? '/account/use-api'
      : action === 'use-cli'
        ? '/account/use-cli'
        : '/usage/refresh';
    const payload = action === 'refresh'
      ? { selector: accountId, all: false, source: 'manual' }
      : { selector: accountId };
    codexAccountBtn.disabled = true;
    const original = codexAccountBtn.innerHTML;
    codexAccountBtn.textContent = action === 'refresh' ? 'REFRESHING...' : 'SWITCHING...';
    try {
      await codexApi(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      await loadCodexAccount();
    } catch (err) {
      window.alert(err.message);
      codexAccountBtn.disabled = false;
      codexAccountBtn.innerHTML = original;
    }
    return;
  }

  const clearCodexBtn = e.target.closest('button[data-codex-clear]');
  if (clearCodexBtn) {
    const mode = clearCodexBtn.dataset.codexClear;
    clearCodexBtn.disabled = true;
    clearCodexBtn.textContent = 'CLEARING...';
    try {
      await codexApi(mode === 'systemLogs' ? '/system/logs' : '/logs', { method: 'DELETE' });
      if (mode === 'systemLogs') await loadCodexSystemLogs();
      else await loadCodexApiLogs();
    } catch (err) {
      const target = mode === 'systemLogs' ? els.codexSystemLogs : els.codexApiLogs;
      renderCodexError(target, err);
    } finally {
      clearCodexBtn.disabled = false;
      clearCodexBtn.textContent = mode === 'systemLogs' ? 'CLEAR SYSTEM LOGS' : 'CLEAR API LOGS';
    }
    return;
  }

  const codexSessionBtn = e.target.closest('button[data-codex-session]');
  if (codexSessionBtn) {
    activeCodexSessionId = codexSessionBtn.dataset.codexSession;
    localStorage.setItem('pm-active-codex-session', activeCodexSessionId);
    preserveCodexAgentSelection = false;
    await loadCodexChat();
    return;
  }

  const renameSessionBtn = e.target.closest('button[data-codex-rename-session]');
  if (renameSessionBtn) {
    const id = renameSessionBtn.dataset.codexRenameSession;
    const title = window.prompt('Rename session', renameSessionBtn.dataset.sessionTitle || '');
    if (title === null) return;
    await codexApi('/coding/sessions', {
      method: 'PUT',
      body: JSON.stringify({
        session_id: id,
        title,
        model: '',
        work_dir: '',
        sandbox_mode: ''
      })
    });
    await loadCodexChat();
    return;
  }

  const pinSessionBtn = e.target.closest('button[data-codex-pin-session]');
  if (pinSessionBtn) {
    const id = pinSessionBtn.dataset.codexPinSession;
    if (codexPinnedSessions.has(id)) codexPinnedSessions.delete(id);
    else codexPinnedSessions.add(id);
    localStorage.setItem('pm-codex-pinned-sessions', JSON.stringify([...codexPinnedSessions]));
    await loadCodexChat();
    return;
  }

  const deleteSessionBtn = e.target.closest('button[data-codex-delete-session]');
  if (deleteSessionBtn) {
    const id = deleteSessionBtn.dataset.codexDeleteSession;
    if (!window.confirm('Delete this Codex chat session?')) return;
    await codexApi(`/coding/sessions?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    codexUnboundAgentSessions.delete(id);
    localStorage.setItem('pm-codex-unbound-agent-sessions', JSON.stringify([...codexUnboundAgentSessions]));
    if (activeCodexSessionId === id) {
      activeCodexSessionId = '';
      localStorage.removeItem('pm-active-codex-session');
    }
    await loadCodexChat();
    return;
  }

  const refreshCodexChatBtn = e.target.closest('button[data-codex-refresh-chat]');
  if (refreshCodexChatBtn) {
    await loadCodexChat();
    return;
  }

  const toggleCodexAttachmentsBtn = e.target.closest('button[data-codex-toggle-attachments]');
  if (toggleCodexAttachmentsBtn) {
    codexAttachmentManagerOpen = !codexAttachmentManagerOpen;
    const panel = document.getElementById('codexAttachmentManager');
    if (panel) panel.classList.toggle('hidden', !codexAttachmentManagerOpen);
    return;
  }

  const filterCodexAttachmentsBtn = e.target.closest('button[data-codex-attachment-filter]');
  if (filterCodexAttachmentsBtn) {
    codexAttachmentFilter = filterCodexAttachmentsBtn.dataset.codexAttachmentFilter;
    paintCodexAttachmentManager();
    return;
  }

  const stopCodexRunBtn = e.target.closest('button[data-codex-stop-run]');
  if (stopCodexRunBtn) {
    stopCodexRunBtn.disabled = true;
    const log = document.getElementById('codexChatLog');
    try {
      const result = await codexApi('/coding/stop', {
        method: 'POST',
        body: JSON.stringify({ session_id: activeCodexSessionId })
      });
      if (log) log.textContent = result.stopped ? 'STOP REQUESTED' : 'SESSION IS NOT RUNNING';
      await loadCodexChat();
    } catch (err) {
      if (log) log.textContent = `STOP FAILED: ${err.message}`;
      stopCodexRunBtn.disabled = false;
    }
    return;
  }

  const restartCodexRuntimeBtn = e.target.closest('button[data-codex-restart-runtime]');
  if (restartCodexRuntimeBtn) {
    restartCodexRuntimeBtn.disabled = true;
    const log = document.getElementById('codexChatLog');
    try {
      const result = await codexApi('/coding/runtime/restart', {
        method: 'POST',
        body: JSON.stringify({ session_id: activeCodexSessionId, force: false })
      });
      if (log) log.textContent = result.deferred ? 'RUNTIME RESTART QUEUED AFTER CURRENT RUN' : 'RUNTIME RESTARTED';
      await loadCodexChat();
    } catch (err) {
      if (log) log.textContent = `RESTART FAILED: ${err.message}`;
      restartCodexRuntimeBtn.disabled = false;
    }
    return;
  }

  const continueCodexBtn = e.target.closest('button[data-codex-continue]');
  if (continueCodexBtn) {
    const form = document.getElementById('codexChatForm');
    if (!form) return;
    form.elements.content.value = 'Lanjutkan pekerjaan terakhir pada session ini. Periksa progres yang sudah ada, selesaikan langkah berikutnya, dan validasi hasilnya.';
    form.requestSubmit();
    return;
  }

  const compactCodexToggle = e.target.closest('input[data-codex-compact]');
  if (compactCodexToggle) {
    codexCompactMode = compactCodexToggle.checked;
    if (activeCodexSessionId) {
      codexCompactBySession[activeCodexSessionId] = codexCompactMode;
      localStorage.setItem('pm-codex-compact-by-session', JSON.stringify(codexCompactBySession));
    }
    const messageBox = document.getElementById('codexMessageList');
    if (messageBox) messageBox.classList.toggle('compact-mode', codexCompactMode);
    return;
  }

  const toggleToolsBtn = e.target.closest('button[data-toggle-tools]');
  if (toggleToolsBtn) {
    const card = toggleToolsBtn.closest('.project-card');
    const panel = card ? card.querySelector('[data-tools-panel]') : null;
    if (panel) panel.classList.toggle('hidden');
    return;
  }

  const viewDomainBtn = e.target.closest('button[data-view-domain]');
  if (viewDomainBtn && viewDomainBtn.dataset.viewDomain) {
    window.open(`https://${viewDomainBtn.dataset.viewDomain}`, '_blank', 'noopener,noreferrer');
    return;
  }

  const viewUrlBtn = e.target.closest('button[data-view-url]');
  if (viewUrlBtn && viewUrlBtn.dataset.viewUrl) {
    window.open(viewUrlBtn.dataset.viewUrl, '_blank', 'noopener,noreferrer');
    return;
  }

  const discoveryAddBtn = e.target.closest('button[data-discovery-add]');
  if (discoveryAddBtn) {
    discoveryAddBtn.disabled = true;
    discoveryAddBtn.textContent = 'ADDING...';
    await api('/api/discovery/add', {
      method: 'POST',
      body: JSON.stringify({
        nameLabel: discoveryAddBtn.dataset.nameLabel,
        domains: discoveryAddBtn.dataset.domains,
        ports: discoveryAddBtn.dataset.ports,
        sourcePath: discoveryAddBtn.dataset.sourcePath
      })
    });
    await loadDiscovery();
    return;
  }

  const diagnoseProjectBtn = e.target.closest('button[data-diagnose-project]');
  if (diagnoseProjectBtn) {
    const body = document.createElement('div');
    body.innerHTML = '<pre class="terminal tool-output">RUNNING DIAGNOSE...</pre>';
    openToolModal(`DIAGNOSE ${diagnoseProjectBtn.dataset.projectName}`, body);
    try {
      const data = await api(`/api/projects/${diagnoseProjectBtn.dataset.diagnoseProject}/diagnose`);
      body.innerHTML = `
        <div class="diagnose-grid">
          ${(data.checks || []).map((check) => `<article class="${check.ok ? 'ok' : 'bad'}"><strong>${escapeHtml(check.name)}</strong><p>${escapeHtml(check.detail)}</p></article>`).join('')}
        </div>
        <pre class="terminal tool-output">${escapeHtml(data.logs || '')}</pre>
      `;
    } catch (err) {
      body.innerHTML = `<pre class="terminal tool-output">${escapeHtml(err.message)}</pre>`;
    }
    return;
  }

  const aiProjectBtn = e.target.closest('button[data-ai-project]');
  if (aiProjectBtn) {
    const data = await api(`/api/projects/${aiProjectBtn.dataset.aiProject}/ai-prompt`);
    activeTab = 'codexChat';
    switchTab('codexChat');
    window.setTimeout(() => {
      const form = document.getElementById('codexChatForm');
      if (form) form.elements.content.value = data.prompt;
    }, 700);
    return;
  }

  const editProjectBtn = e.target.closest('button[data-edit-project]');
  if (editProjectBtn) {
    openProjectModal(editProjectBtn.dataset.editProject, editProjectBtn.dataset.label, editProjectBtn.dataset.domains);
    return;
  }

  const deleteProjectBtn = e.target.closest('button[data-delete-project]');
  if (deleteProjectBtn) {
    openDeleteProjectModal(deleteProjectBtn.dataset.deleteProject, deleteProjectBtn.dataset.projectName, deleteProjectBtn.dataset.sourcePath);
    return;
  }

  const editNonDockerBtn = e.target.closest('button[data-edit-non-docker]');
  if (editNonDockerBtn) {
    openNonDockerModal({
      id: editNonDockerBtn.dataset.editNonDocker,
      nameLabel: editNonDockerBtn.dataset.nameLabel,
      domains: editNonDockerBtn.dataset.domains,
      ports: editNonDockerBtn.dataset.ports,
      sourcePath: editNonDockerBtn.dataset.sourcePath
    });
    return;
  }

  const deleteNonDockerBtn = e.target.closest('button[data-delete-non-docker]');
  if (deleteNonDockerBtn) {
    const ok = window.confirm(`Delete non-docker project "${deleteNonDockerBtn.dataset.projectName}"?`);
    if (!ok) return;
    await api(`/api/non-docker-projects/${deleteNonDockerBtn.dataset.deleteNonDocker}`, { method: 'DELETE' });
    if (activeTab === 'projects') await loadProjects();
    if (activeTab === 'dashboard') await loadDashboard();
    return;
  }

  const proxyDeleteBtn = e.target.closest('button[data-proxy-delete]');
  if (proxyDeleteBtn) {
    await api(`/api/proxy-hosts/${proxyDeleteBtn.dataset.proxyDelete}`, { method: 'DELETE' });
    await loadDomains();
    return;
  }

  const toolBtn = e.target.closest('button[data-tool]');
  if (toolBtn) {
    const projectId = toolBtn.dataset.projectId;
    const name = toolBtn.dataset.projectName;
    if (toolBtn.dataset.tool === 'shell') openShell(projectId, name);
    if (toolBtn.dataset.tool === 'inspect') openInspect(projectId, name);
    if (toolBtn.dataset.tool === 'stats') openStats(projectId, name);
    if (toolBtn.dataset.tool === 'compose') openCompose(projectId, name);
    if (toolBtn.dataset.tool === 'git') openGit(projectId, name);
    return;
  }

  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  await api(`/api/projects/${btn.dataset.id}/${btn.dataset.action}`, { method: 'POST' });
  if (activeTab === 'dashboard') await loadDashboard();
  if (activeTab === 'projects') await loadProjects();
});

els.restoreBackupInput.addEventListener('change', async () => {
  const file = els.restoreBackupInput.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!window.confirm('Restore Project Manager database? Current DB will be backed up first.')) return;
    await api('/api/restore', { method: 'POST', body: JSON.stringify(parsed) });
    window.alert('Restore selesai. Refresh browser.');
  } catch (err) {
    window.alert(`Restore gagal: ${err.message}`);
  }
});

els.projectModalClose.addEventListener('click', closeProjectModal);
els.projectModal.addEventListener('click', (e) => {
  if (e.target === els.projectModal) closeProjectModal();
});

els.deleteProjectClose.addEventListener('click', closeDeleteProjectModal);
els.deleteProjectModal.addEventListener('click', (e) => {
  if (e.target === els.deleteProjectModal) closeDeleteProjectModal();
});
els.deleteProjectForm.elements.deleteSource.addEventListener('change', () => {
  const id = els.deleteProjectForm.elements.id.value;
  if (id) loadDeleteProjectPlan(id, els.deleteProjectForm.elements.deleteSource.checked).catch(() => {});
});

els.toolModalClose.addEventListener('click', closeToolModal);
els.toolModal.addEventListener('click', (e) => {
  if (e.target === els.toolModal) closeToolModal();
});

els.projectEditForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.projectEditForm).entries());
  payload.domainsChanged = !sameDomains(payload.domains, els.projectEditForm.dataset.originalDomains || '');
  setFormBusy(els.projectEditForm, true, payload.domainsChanged ? 'ASSIGNING SSL...' : 'SAVING...');
  try {
    els.projectEditLog.textContent = payload.domainsChanged
      ? 'SAVING LABEL + ASSIGN SSL...'
      : 'SAVING LABEL...';
    await api(`/api/projects/${payload.id}/meta`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    els.projectEditLog.textContent = 'PROJECT UPDATED';
    closeProjectModal();
    if (activeTab === 'dashboard') await loadDashboard();
    if (activeTab === 'projects') await loadProjects();
  } catch (err) {
    els.projectEditLog.textContent = err.message;
  } finally {
    setFormBusy(els.projectEditForm, false);
  }
});

els.deleteProjectForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.deleteProjectForm).entries());
  payload.deleteSource = Boolean(payload.deleteSource);
  setFormBusy(els.deleteProjectForm, true, payload.deleteSource ? 'DELETING FILES...' : 'DELETING...');
  try {
    els.deleteProjectLog.textContent = payload.deleteSource
      ? 'STOPPING SERVICE + DELETING SOURCE...'
      : 'STOPPING SERVICE...';
    await api(`/api/projects/${payload.id}/delete`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
    els.deleteProjectLog.textContent = 'PROJECT DELETED';
    closeDeleteProjectModal();
    if (activeTab === 'dashboard') await loadDashboard();
    if (activeTab === 'projects') await loadProjects();
  } catch (err) {
    els.deleteProjectLog.textContent = err.message;
  } finally {
    setFormBusy(els.deleteProjectForm, false);
  }
});

els.nonDockerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.nonDockerForm).entries());
  const isEdit = Boolean(payload.id);
  setFormBusy(els.nonDockerForm, true, isEdit ? 'UPDATING...' : 'CREATING...');
  try {
    const url = isEdit ? `/api/non-docker-projects/${payload.id}` : '/api/non-docker-projects';
    const method = isEdit ? 'PUT' : 'POST';
    await api(url, { method, body: JSON.stringify(payload) });
    els.nonDockerLog.textContent = isEdit ? 'NON-DOCKER PROJECT UPDATED' : 'NON-DOCKER PROJECT CREATED';
    closeNonDockerModal();
    if (activeTab === 'projects') await loadProjects();
    if (activeTab === 'dashboard') await loadDashboard();
  } catch (err) {
    els.nonDockerLog.textContent = err.message;
  } finally {
    setFormBusy(els.nonDockerForm, false);
  }
});

els.createForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.createForm).entries());
  setFormBusy(els.createForm, true, 'CREATING...');
  try {
    const result = await api('/api/projects', { method: 'POST', body: JSON.stringify(payload) });
    setLog(els.log, result.proxy ? 'PROJECT + PROXY CREATED' : 'PROJECT CREATED');
    closeCreateProjectModal();
    if (activeTab === 'projects') await loadProjects();
  } catch (err) {
    setLog(els.log, err.message);
  } finally {
    setFormBusy(els.createForm, false);
  }
});

els.proxyForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.proxyForm).entries());
  setFormBusy(els.proxyForm, true, 'ADDING SSL...');
  try {
    setLog(els.proxyLog, 'REQUESTING LETSENCRYPT + CREATING PROXY...');
    await api('/api/proxy-hosts', { method: 'POST', body: JSON.stringify(payload) });
    setLog(els.proxyLog, 'SSL PROXY CREATED');
    els.proxyForm.reset();
    await loadDomains();
  } catch (err) {
    setLog(els.proxyLog, err.message);
  } finally {
    setFormBusy(els.proxyForm, false);
  }
});

els.userForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.userForm).entries());
  setFormBusy(els.userForm, true, payload.id ? 'UPDATING...' : 'CREATING...');
  try {
    const isEdit = Boolean(payload.id);
    if (!isEdit && !payload.password) throw new Error('password wajib diisi untuk user baru');
    const url = isEdit ? `/api/users/${payload.id}` : '/api/users';
    const method = isEdit ? 'PUT' : 'POST';
    await api(url, { method, body: JSON.stringify(payload) });
    setLog(els.userLog, isEdit ? 'USER UPDATED' : 'USER CREATED');
    resetUserForm();
    await loadUsers();
  } catch (err) {
    setLog(els.userLog, err.message);
  } finally {
    setFormBusy(els.userForm, false);
  }
});

els.users.addEventListener('click', async (e) => {
  const editBtn = e.target.closest('button[data-edit-user]');
  if (editBtn) {
    els.userForm.elements.id.value = editBtn.dataset.editUser;
    els.userForm.elements.name.value = editBtn.dataset.name;
    els.userForm.elements.email.value = editBtn.dataset.email;
    els.userForm.elements.role.value = editBtn.dataset.role;
    els.userForm.elements.password.value = '';
    els.userForm.elements.password.placeholder = 'leave blank to keep password';
    els.userFormTitle.textContent = 'EDIT USER';
    els.userSubmitBtn.textContent = 'UPDATE USER';
    els.userCancelBtn.classList.remove('hidden');
    return;
  }
  const btn = e.target.closest('button[data-user-id]');
  if (!btn) return;
  await api(`/api/users/${btn.dataset.userId}`, { method: 'DELETE' });
  resetUserForm();
  await loadUsers();
});

function resetUserForm() {
  els.userForm.reset();
  els.userForm.elements.id.value = '';
  els.userForm.elements.password.placeholder = 'required for new user';
  els.userFormTitle.textContent = 'NEW USER';
  els.userSubmitBtn.textContent = 'CREATE USER';
  els.userCancelBtn.classList.add('hidden');
}

els.userCancelBtn.addEventListener('click', resetUserForm);

els.aiAgentForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.aiAgentForm).entries());
  payload.isActive = els.aiAgentForm.elements.isActive.checked;
  const isEdit = Boolean(payload.id);
  setFormBusy(els.aiAgentForm, true, isEdit ? 'UPDATING...' : 'CREATING...');
  try {
    await api(isEdit ? `/api/ai-agents/${payload.id}` : '/api/ai-agents', {
      method: isEdit ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    setLog(els.aiAgentLog, isEdit ? 'AI AGENT UPDATED' : 'AI AGENT CREATED');
    resetAiAgentForm();
    await loadAiAgents();
  } catch (err) {
    setLog(els.aiAgentLog, err.message);
  } finally {
    setFormBusy(els.aiAgentForm, false);
  }
});

els.aiAgents.addEventListener('click', async (e) => {
  const editBtn = e.target.closest('button[data-edit-agent]');
  if (editBtn) {
    const agent = aiAgentCache.find((item) => Number(item.id) === Number(editBtn.dataset.editAgent));
    if (!agent) return;
    els.aiAgentForm.elements.id.value = agent.id;
    els.aiAgentForm.elements.name.value = agent.name;
    els.aiAgentForm.elements.description.value = agent.description || '';
    els.aiAgentForm.elements.parentAgentId.value = agent.parent_agent_id || '';
    els.aiAgentForm.elements.systemPrompt.value = agent.system_prompt || '';
    els.aiAgentForm.elements.defaultModel.value = agent.default_model || 'gpt-5.3-codex';
    els.aiAgentForm.elements.defaultWorkDir.value = agent.default_work_dir || '~/';
    els.aiAgentForm.elements.defaultSandboxMode.value = canonicalSandboxMode(agent.default_sandbox_mode);
    els.aiAgentForm.elements.isActive.checked = Boolean(Number(agent.is_active));
    els.aiAgentFormTitle.textContent = 'EDIT AI AGENT';
    els.aiAgentSubmitBtn.textContent = 'UPDATE AGENT';
    els.aiAgentCancelBtn.classList.remove('hidden');
    return;
  }
  const deleteBtn = e.target.closest('button[data-delete-agent]');
  if (!deleteBtn) return;
  if (!window.confirm(`Delete AI Agent "${deleteBtn.dataset.agentName}"?`)) return;
  try {
    await api(`/api/ai-agents/${deleteBtn.dataset.deleteAgent}`, { method: 'DELETE' });
    resetAiAgentForm();
    setLog(els.aiAgentLog, 'AI AGENT DELETED');
    await loadAiAgents();
  } catch (err) {
    setLog(els.aiAgentLog, err.message);
  }
});

els.aiAgentCancelBtn.addEventListener('click', resetAiAgentForm);

els.imagePullForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.imagePullForm).entries());
  setFormBusy(els.imagePullForm, true, 'PULLING...');
  try {
    setLog(els.imageLog, 'PULLING IMAGE...');
    await api('/api/images/pull', { method: 'POST', body: JSON.stringify(payload) });
    setLog(els.imageLog, 'IMAGE PULLED');
    els.imagePullForm.reset();
    await loadImages();
  } catch (err) {
    setLog(els.imageLog, err.message);
  } finally {
    setFormBusy(els.imagePullForm, false);
  }
});

els.images.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-image]');
  if (!btn) return;
  await api('/api/images/delete', { method: 'POST', body: JSON.stringify({ image: btn.dataset.image }) });
  await loadImages();
});

els.networkForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const submitter = e.submitter;
  const payload = Object.fromEntries(new FormData(els.networkForm).entries());
  const mode = submitter.value;
  setFormBusy(els.networkForm, true, `${mode.toUpperCase()}ING...`);
  try {
    await api(`/api/networks/${mode}`, { method: 'POST', body: JSON.stringify(payload) });
    setLog(els.networkLog, `${mode.toUpperCase()} OK`);
    await loadNetworks();
  } catch (err) {
    setLog(els.networkLog, err.message);
  } finally {
    setFormBusy(els.networkForm, false);
  }
});

els.volumes.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-volume]');
  if (!btn) return;
  await api('/api/volumes/delete', { method: 'POST', body: JSON.stringify({ volume: btn.dataset.volume }) });
  await loadVolumes();
});

els.logsForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const payload = Object.fromEntries(new FormData(els.logsForm).entries());
  setFormBusy(els.logsForm, true, 'LOADING...');
  try {
    const { logs } = await api(`/api/projects/${payload.container}/logs?tail=${payload.tail || 200}`);
    els.logsOutput.textContent = logs || 'No logs.';
  } catch (err) {
    els.logsOutput.textContent = err.message;
  } finally {
    setFormBusy(els.logsForm, false);
  }
});

api('/api/auth/me')
  .then(({ user }) => {
    if (user) showApp(user);
    else showLogin();
  })
  .catch(showLogin);
