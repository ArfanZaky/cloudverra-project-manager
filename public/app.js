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
let activeCodexSessionId = '';
let projectCache = [];
let networkCache = [];

const els = {
  dashboard: document.getElementById('dashboard'),
  systemHealth: document.getElementById('systemHealth'),
  activityLogs: document.getElementById('activityLogs'),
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
  codexAccount: document.getElementById('codexAccount'),
  codexChat: document.getElementById('codexChat'),
  codexSettings: document.getElementById('codexSettings'),
  codexApi: document.getElementById('codexApi'),
  codexApiLogs: document.getElementById('codexApiLogs'),
  codexSystemLogs: document.getElementById('codexSystemLogs'),
  codexAbout: document.getElementById('codexAbout'),
  codexNewSessionBtn: document.getElementById('codexNewSessionBtn'),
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
  if (!res.ok) throw new Error(data.error || 'Request gagal');
  return data;
}

function text(value) {
  return value === undefined || value === null || value === '' ? '-' : String(value);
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
    COMPOSE: '{}'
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
  const unknown = projects.filter((project) => !['online', 'offline'].includes(project.status)).length;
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
    summaryMiniCard('Unknown', String(unknown), 'no domain/port or not checked', 'unknown')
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

async function codexApi(path, opts = {}) {
  return api(`/api/codex${path}`, opts);
}

function codexAuthCard(error) {
  const card = infoCard('CodexSess Auth Required', [
    { value: error.message || String(error) },
    { value: 'Login CodexSess masih terpisah. Buka CodexSess asli jika endpoint meminta session internal.' }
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

function renderCodexError(target, error) {
  target.innerHTML = '';
  target.appendChild(codexAuthCard(error));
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
  return codexRow(title, [
    `Alias: ${account.alias || '-'}`,
    `Plan: ${account.plan_type || '-'}`,
    `Active API: ${account.active_api ? 'yes' : 'no'} / CLI: ${account.active_cli ? 'yes' : 'no'}`,
    `Revoked: ${account.revoked ? account.revoked_reason || 'yes' : 'no'}`
  ], account.active ? 'ACTIVE' : 'ACCOUNT');
}

function sessionCard(session) {
  const active = activeCodexSessionId && session.id === activeCodexSessionId;
  const card = codexRow(session.title || session.id || 'Session', [
    `Model: ${session.model || '-'}`,
    `Workdir: ${session.work_dir || '-'}`,
    `Sandbox: ${session.sandbox_mode || '-'}`,
    `Updated: ${session.last_message_at || session.updated_at || '-'}`
  ], active ? 'ACTIVE' : 'CHAT');
  card.classList.toggle('codex-session-active', active);
  card.appendChild(actionButton('VIEW', 'cut-button ghost', { codexSession: session.id }));
  return card;
}

function codexMessageText(message) {
  const raw = String(message.content || '');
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

function codexFileUrl(url) {
  const value = String(url || '');
  if (!value) return '';
  if (value.startsWith('/api/')) return `/api/codex${value.slice(4)}`;
  return value;
}

function readImageAttachments(files) {
  const selected = [...files].filter((file) => file.type.startsWith('image/')).slice(0, 4);
  return Promise.all(selected.map((file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, mime_type: file.type, data_url: String(reader.result || '') });
    reader.onerror = () => reject(new Error(`Gagal baca image: ${file.name}`));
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

function renderCodexMessages(target, messages = []) {
  target.innerHTML = '';
  if (!messages.length) return empty(target, 'NO MESSAGES IN THIS SESSION');
  messages.forEach((message) => {
    const item = document.createElement('article');
    item.className = `codex-message ${message.role || 'event'}`;
    item.innerHTML = `
      <div class="codex-message-head">
        <strong>${escapeHtml(message.role || 'message')}</strong>
        <small>${escapeHtml(message.created_at || '')}</small>
      </div>
      <p>${escapeHtml(codexMessageText(message))}</p>
    `;
    renderCodexAttachments(item, [
      ...(Array.isArray(message.attachments) ? message.attachments : []),
      ...(Array.isArray(message.output_attachments) ? message.output_attachments : [])
    ]);
    target.appendChild(item);
  });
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

async function loadCodexSessionMessages(sessionId) {
  const messageBox = document.getElementById('codexMessageList');
  if (!messageBox) return;
  empty(messageBox, 'LOADING SESSION MESSAGES');
  const [data, outputData] = await Promise.all([
    codexApi(`/coding/messages?session_id=${encodeURIComponent(sessionId)}&limit=80`),
    codexApi(`/coding/output-files?session_id=${encodeURIComponent(sessionId)}`).catch(() => ({ files: [] }))
  ]);
  renderCodexMessages(messageBox, data.messages || []);
  renderCodexOutputs(messageBox, outputData.files || outputData.output_files || []);
}

async function waitCodexChatJob(jobId, sessionId, log) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await loadCodexSessionMessages(sessionId).catch(() => {});
    const { job } = await api(`/api/codex-chat/jobs/${jobId}`);
    if (job.status === 'done') {
      log.textContent = 'MESSAGE COMPLETE';
      await loadCodexSessionMessages(sessionId);
      return;
    }
    if (job.status === 'failed') {
      log.textContent = job.error || 'CODEX CHAT FAILED';
      return;
    }
    log.textContent = `CODEX IS WORKING... ${attempt + 1}`;
  }
  log.textContent = 'CODEX MASIH BERJALAN. Klik REFRESH CHAT untuk cek update.';
}

function renderCodexChatShell(sessions = [], runtime = null) {
  if (!activeCodexSessionId && sessions[0]?.id) activeCodexSessionId = sessions[0].id;
  const activeSession = sessions.find((session) => session.id === activeCodexSessionId) || sessions[0] || null;
  if (activeSession?.id) activeCodexSessionId = activeSession.id;

  els.codexChat.innerHTML = `
    <aside class="codex-session-list" id="codexSessionList"></aside>
    <section class="codex-chat-main">
      <div class="codex-chat-head">
        <div>
          <strong>${escapeHtml(activeSession?.title || activeSession?.id || 'No active session')}</strong>
          <small>${escapeHtml(runtime?.status || runtime?.state || 'runtime ready')} / ${escapeHtml(activeSession?.model || 'gpt-5.3-codex')}</small>
        </div>
        <button class="cut-button ghost" type="button" data-codex-refresh-chat="1">REFRESH CHAT</button>
      </div>
      <div id="codexMessageList" class="codex-message-list"></div>
      <form id="codexChatForm" class="codex-chat-form">
        <textarea name="content" required placeholder="Tulis pesan untuk Codex..."></textarea>
        <input name="workDir" value="${escapeHtml(activeSession?.work_dir || '~/')}" placeholder="Workdir" />
        <select name="sandboxMode">
          <option value="write" ${activeSession?.sandbox_mode === 'write' ? 'selected' : ''}>write</option>
          <option value="read-only" ${activeSession?.sandbox_mode === 'read-only' ? 'selected' : ''}>read-only</option>
          <option value="danger-full-access" ${activeSession?.sandbox_mode === 'danger-full-access' ? 'selected' : ''}>danger-full-access</option>
        </select>
        <input name="images" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple />
        <button class="cut-button primary" type="submit" ${activeSession?.id ? '' : 'disabled'}>SEND MESSAGE</button>
      </form>
      <pre id="codexChatLog"></pre>
    </section>
  `;

  const list = document.getElementById('codexSessionList');
  if (!sessions.length) {
    list.appendChild(infoCard('No Sessions', [{ value: 'Klik NEW CHAT SESSION untuk mulai.' }], 'EMPTY'));
  } else {
    sessions.forEach((session) => list.appendChild(sessionCard(session)));
  }

  const form = document.getElementById('codexChatForm');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const log = document.getElementById('codexChatLog');
    setFormBusy(form, true, 'PREPARING...');
    try {
      const payload = Object.fromEntries(new FormData(form).entries());
      payload.session_id = activeCodexSessionId;
      payload.model = activeSession?.model || 'gpt-5.3-codex';
      payload.work_dir = payload.workDir || activeSession?.work_dir || '~/';
      payload.sandbox_mode = payload.sandboxMode || activeSession?.sandbox_mode || 'write';
      payload.attachments = await readImageAttachments(form.elements.images.files || []);
      delete payload.workDir;
      delete payload.sandboxMode;
      delete payload.images;
      setFormBusy(form, true, 'SENDING...');
      log.textContent = 'QUEUEING MESSAGE...';
      const { job } = await api('/api/codex-chat/send', { method: 'POST', body: JSON.stringify(payload) });
      form.elements.content.value = '';
      form.elements.images.value = '';
      log.textContent = 'MESSAGE QUEUED. CODEX IS WORKING...';
      await loadCodexSessionMessages(activeCodexSessionId);
      await waitCodexChatJob(job.id, activeCodexSessionId, log);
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

async function loadCodexChat() {
  empty(els.codexChat, 'LOADING CODEX CHAT');
  try {
    const [sessions, runtime] = await Promise.all([
      codexApi('/coding/sessions'),
      codexApi('/coding/runtime/status').catch(() => null)
    ]);
    renderCodexChatShell(sessions.sessions || [], runtime);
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
  ['shell', 'inspect', 'stats', 'compose'].forEach((tool) => {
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
  els.deleteProjectLog.textContent = '';
  els.deleteProjectModal.classList.remove('hidden');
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

function openShell(projectId, name) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <form class="stack" id="shellForm">
      <label>Command</label>
      <input name="command" value="pwd && ls -la" />
      <button class="cut-button primary" type="submit">RUN COMMAND</button>
    </form>
  `;
  const out = outputBlock('');
  wrap.appendChild(out);
  openToolModal(`SHELL ${name}`, wrap);
  wrap.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const payload = Object.fromEntries(new FormData(form).entries());
    setFormBusy(form, true, 'RUNNING...');
    try {
      out.textContent = 'RUNNING...';
      const data = await api(`/api/projects/${projectId}/exec`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      out.textContent = data.output || 'Command finished with no output.';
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
  Object.entries(settings).forEach(([key, value]) => {
    els.settings.appendChild(infoCard(key, [{ value: text(value), code: true }], 'CFG'));
  });
}

const loaders = {
  dashboard: loadDashboard,
  projects: loadProjects,
  domains: loadDomains,
  users: loadUsers,
  images: loadImages,
  networks: loadNetworks,
  volumes: loadVolumes,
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
    const data = await codexApi('/coding/sessions', {
      method: 'POST',
      body: JSON.stringify({
        title: '',
        model: 'gpt-5.3-codex',
        work_dir: '~/',
        sandbox_mode: 'write'
      })
    });
    activeCodexSessionId = data.session?.id || '';
    await loadCodexChat();
  } catch (err) {
    renderCodexError(els.codexChat, err);
  } finally {
    els.codexNewSessionBtn.disabled = false;
    els.codexNewSessionBtn.textContent = 'NEW CHAT SESSION';
  }
});

document.addEventListener('click', async (e) => {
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
    await loadCodexChat();
    return;
  }

  const refreshCodexChatBtn = e.target.closest('button[data-codex-refresh-chat]');
  if (refreshCodexChatBtn) {
    await loadCodexChat();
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
    return;
  }

  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  await api(`/api/projects/${btn.dataset.id}/${btn.dataset.action}`, { method: 'POST' });
  if (activeTab === 'dashboard') await loadDashboard();
  if (activeTab === 'projects') await loadProjects();
});

els.projectModalClose.addEventListener('click', closeProjectModal);
els.projectModal.addEventListener('click', (e) => {
  if (e.target === els.projectModal) closeProjectModal();
});

els.deleteProjectClose.addEventListener('click', closeDeleteProjectModal);
els.deleteProjectModal.addEventListener('click', (e) => {
  if (e.target === els.deleteProjectModal) closeDeleteProjectModal();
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
