import { createBuilder } from './builder.js?v=93';
import { createBatchManager } from './batch-management.js?v=93';
import { createBatchViews, matchesBatchSearch } from './batch-views.js?v=95';
import { createDeviceWorkflowViews } from './device-workflow-views.js?v=93';
import { createFeedbackManager } from './feedback.js?v=93';
import { renderFlowBoard } from './flow-board.js?v=93';
import { applyLocale, locale, toggleLocale, translateText } from './i18n.js?v=95';
import { createStageModals } from './stage-modals.js?v=93';
import { createUserManager } from './user-management.js?v=93';

const byId = id => document.getElementById(id);
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = translateText(text);
  if (className) element.className = className;
  return element;
};
applyLocale();

const state = { users: [], workflows: [], devices: [], batches: [], stages: [], nextStage: 0, selectedStage: null, selectedBatch: null };
let flowDeviceId = '';
let flowMineOnly = false;
let canManageUsers = false;
let canManageBatches = false;
let currentUserId = null;

function canApproveStage(stage) {
  return Boolean(stage?.status === 'active' && (
    canManageBatches
    || (currentUserId && (stage.responsible_ids || []).some(id => Number(id) === Number(currentUserId)))
  ));
}

function batchTitleNode(batch) {
  const title = document.createElement('span');
  title.className = 'batch-title';
  title.dir = 'rtl';
  const quantity = document.createElement('span');
  quantity.dir = 'rtl';
  const device = document.createElement('span');
  device.dir = 'auto';
  device.textContent = batch.device.name;
  const separator = document.createElement('span');
  separator.textContent = ' · ';
  separator.setAttribute('aria-hidden', 'true');
  quantity.textContent = `${new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(batch.quantity)} ${locale === 'fa' ? 'عدد' : 'units'}`;
  title.append(device, separator, quantity);
  return title;
}

function formatBatchDate(batch) {
  if (!batch.created_at) return '';
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : undefined, { dateStyle: 'medium' }).format(new Date(batch.created_at));
}

function batchAddressNode(batch) {
  const wrapper = document.createElement('span');
  wrapper.className = 'batch-address-content';
  const label = document.createElement('span');
  label.textContent = `${translateText('Batch address')}: `;
  label.dir = 'rtl';
  const value = document.createElement('span');
  value.textContent = batch.address;
  value.dir = 'ltr';
  value.className = 'batch-address-value';
  wrapper.append(label, value);
  return wrapper;
}

function notice(text = '', failed = false) {
  byId('notice').textContent = translateText(text);
  byId('notice').classList.toggle('error', failed);
}

async function api(resource, method = 'GET', body) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') {
    const token = document.cookie.split('; ').find(value => value.startsWith('csrftoken='));
    if (token) headers['X-CSRFToken'] = token.slice('csrftoken='.length);
  }
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api/${resource}/`, { method, headers, body: multipart ? body : JSON.stringify(body) });
  if (response.status === 204) return null;
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload) {
    if (response.status === 401 && resource !== 'session') showSession(null);
    throw Object.assign(new Error(translateText(payload?.error || `Request failed (${response.status}).`)), { status: response.status });
  }
  return payload;
}

function renderResponsiblePills(container, responsibleText) {
  const names = String(responsibleText || '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);
  if (names.length <= 1) {
    container.textContent = names[0] || '—';
    return;
  }
  const wrap = document.createElement('div');
  wrap.className = 'responsible-pills';
  for (const name of names) {
    const pill = document.createElement('span');
    pill.className = 'responsible-pill';
    pill.textContent = name;
    wrap.append(pill);
  }
  container.replaceChildren(wrap);
}

function choices(select, options, placeholder, selectFirst = false) {
  const selection = select.value;
  const optionNodes = options.map(item => new Option(translateText(item.label), item.id));
  if (!selectFirst || !options.length) optionNodes.unshift(new Option(translateText(placeholder), ''));
  select.replaceChildren(...optionNodes);
  if (options.some(item => String(item.id) === selection)) select.value = selection;
  else if (selectFirst && options.length) select.value = String(options[0].id);
  else select.value = '';
}

const { addStage, selectStage, renderEditor, renderMap, drawConnections, clearHistory, fitZoom: fitMap } = createBuilder({ state, byId, node, choices });

const userManager = createUserManager({
  byId, node, api, notice, onUpdated: refresh,
  getWorkflows: () => state.workflows,
  getBatches: () => state.batches,
  getCurrentUserId: () => currentUserId,
});

function applyBatchWrite(action, id, record) {
  state.batches = state.batches.filter(batch => batch.id !== id);
  if (action === 'delete') {
    batchViews.renderBatches();
    renderFlow();
    batchViews.renderOverview();
    byId('batch-search').focus({ preventScroll: true });
    notice('Batch deleted permanently.');
    return;
  }
  state.batches.push(record);
  state.batches.sort((a, b) => b.id - a.id);
  const search = byId('batch-search');
  if (!matchesBatchSearch(record, search.value.trim().toLocaleLowerCase())) search.value = '';
  byId('batch-device-filter').value = String(record.device.id);
  state.selectedBatch = id;
  batchViews.renderBatches();
  renderFlow();
  batchViews.renderOverview();
  byId(`batch-details-${id}`)?.focus({ preventScroll: true });
  notice(action === 'edit' ? 'Batch changes saved.' : 'Batch written.');
}

const batchManager = createBatchManager({ byId, choices, state, api, notice, onWrite: applyBatchWrite, refresh });

const stageModals = createStageModals({
  byId,
  node,
  api,
  notice,
  state,
  batchTitleNode,
  batchAddressNode,
  renderResponsiblePills,
  canApproveStage,
  canManageBatches: () => canManageBatches,
  getCurrentUserId: () => currentUserId,
  onBatchUpdated: (updated, message) => {
    state.batches = state.batches.map(batch => (batch.id === updated.id ? updated : batch));
    batchViews.renderBatches();
    renderFlow();
    batchViews.renderOverview();
    byId(`batch-details-${updated.id}`)?.focus({ preventScroll: true });
    notice(message);
  },
  onRefresh: async () => {
    const updated = await api('batches');
    state.batches = updated.batches;
    batchViews.renderBatches();
    renderFlow();
    batchViews.renderOverview();
  },
});

const batchViews = createBatchViews({
  byId,
  node,
  state,
  batchTitleNode,
  formatBatchDate,
  canApproveStage,
  canManageBatches: () => canManageBatches,
  getCurrentUserId: () => currentUserId,
  onOpenApproval: (batch, stage) => stageModals.openApproval(batch, stage),
  onOpenStageDetails: (batch, stage, event) => stageModals.openStageDetails(batch, stage, event),
  onOpenBatchStages: batch => stageModals.openBatchStages(batch),
  onOpenBatchHistory: batch => stageModals.openBatchHistory(batch),
  onEditBatch: batch => batchManager.openEdit(batch),
});

const feedbackManager = createFeedbackManager({
  byId,
  node,
  api,
  notice,
  isManager: () => canManageBatches,
});

function bindForm(id, task) {
  const form = byId(id);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = event.submitter || form.querySelector('button:not([type="button"])');
    submit.disabled = true;
    notice();
    try { await task(form); }
    catch (error) { notice(error.message, true); }
    finally { submit.disabled = id === 'batch-form' && (!state.workflows.length || !state.devices.length); }
  });
}

async function refresh() {
  const results = await Promise.all(['users', 'workflows', 'batches', 'devices'].map(resource => api(resource)));
  Object.assign(state, ...results);
  renderRecords();
}

const deviceWorkflowViews = createDeviceWorkflowViews({
  byId,
  node,
  choices,
  state,
  api,
  notice,
  refresh,
  bindForm,
  builder: { addStage, selectStage, clearHistory },
  canManageBatches: () => canManageBatches,
});

function showSession(user, canManage = false, role = null, userId = null) {
  canManageUsers = Boolean(user && canManage);
  canManageBatches = Boolean(user && role === 'manager');
  currentUserId = user ? Number(userId) : null;
  byId('show-users').hidden = !canManageUsers;
  byId('open-feedback').hidden = !user;
  byId('new-batch').hidden = !canManageBatches;
  byId('overview-new-batch').hidden = !canManageBatches;
  byId('flow-new-batch').hidden = !canManageBatches;
  byId('workflow-form').hidden = !canManageBatches;
  byId('device-form-panel').hidden = !canManageBatches;
  byId('sign-in').hidden = Boolean(user);
  byId('workspace').hidden = !user;
  byId('account').hidden = !user;
  byId('username').textContent = user || '';
  if (user) {
    renderRecords();
    return;
  }
  userManager.reset();
  stageModals.reset();
  feedbackManager.reset();
  if (byId('login-error')) {
    byId('login-error').hidden = true;
    byId('login-error').textContent = '';
  }
  state.users = [];
  state.workflows = [];
  state.batches = [];
  state.stages = [];
  state.devices = [];
  state.selectedBatch = null;
  flowDeviceId = '';
  flowMineOnly = false;
  canManageBatches = false;
  currentUserId = null;
  batchManager.reset();
  if (byId('password-dialog').open) byId('password-dialog').close();
  deviceWorkflowViews.reset();
  byId('batch-form').reset();
  batchViews.resetFilters();
  closeBatchDialog();
  byId('stage-editor').replaceChildren();
  renderRecords();
}

function showBatchView(view) {
  localStorage.setItem('trace-flow-batch-view', view);
  for (const name of ['matrix', 'overview']) {
    byId(`${name}-view`).hidden = name !== view;
    byId(`show-${name}`).setAttribute('aria-pressed', String(name === view));
  }
  if (view === 'overview' && !byId('batches-view').hidden) batchViews.renderOverview();
}

function showView(view) {
  if (view === 'users' && !canManageUsers) return;
  localStorage.setItem('trace-flow-view-v2', view);
  for (const name of ['flow', 'batches', 'devices', 'workflows', 'users']) {
    const viewElement = byId(`${name}-view`);
    viewElement.hidden = name !== view;
    viewElement.setAttribute('aria-hidden', String(name !== view));
    const navigation = byId(`show-${name}`);
    if (navigation) {
      navigation.setAttribute('aria-selected', String(name === view));
      navigation.setAttribute('aria-pressed', String(name === view));
      navigation.tabIndex = name === view ? 0 : -1;
    }
  }
  if (view === 'batches' && !byId('overview-view').hidden) batchViews.renderOverview();
  if (view === 'flow') renderFlow();
  if (view === 'workflows') requestAnimationFrame(() => fitMap());
  if (view === 'users') userManager.load();
}

function renderFlowDetails(batch, stage, completed) {
  const detailStage = completed
    ? [...batch.stages].reverse().find(item => item.status === 'approved') || stage
    : stage;
  const approval = batch.history.find(item => item.stage_id === detailStage?.id || item.stage === detailStage?.name);
  stageModals.openStageDetails(batch, detailStage || { name: 'Stage', status: 'waiting' }, approval);
}

function flowStat(label, value) {
  const chip = node('div', undefined, 'flow-stat');
  chip.append(node('strong', String(value)), node('span', label));
  return chip;
}

function renderFlow() {
  const deviceSelect = byId('flow-device-filter');
  choices(deviceSelect, state.devices.map(device => ({ id: device.id, label: device.name })), 'All devices');
  flowDeviceId = deviceSelect.value;
  const result = renderFlowBoard({
    root: byId('flow-board'), summary: byId('flow-summary'), devices: state.devices, workflows: state.workflows, batches: state.batches,
    deviceId: flowDeviceId ? Number(flowDeviceId) : null,
    currentUserId,
    mineOnly: flowMineOnly,
    onResetMine: () => { flowMineOnly = false; renderFlow(); },
    node,
    onOpenDetails: renderFlowDetails,
    onOpenBatchHistory: batch => stageModals.openBatchHistory(batch),
    onApprove: (batch, stage) => stageModals.openApproval(batch, stage),
    canApprove: canApproveStage,
    onEdit: canManageBatches ? batchManager.openEdit : null,
    onDelete: canManageBatches ? batchManager.openDelete : null,
    onAddBatch: canManageBatches ? device => openBatchDialog(device.id) : null,
  });
  const mineToggle = byId('flow-mine-filter');
  mineToggle.setAttribute('aria-pressed', String(flowMineOnly));
  mineToggle.classList.toggle('is-active', flowMineOnly);
  byId('flow-mine-count').textContent = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(result.myActiveCount || 0);
  const visible = state.batches.filter(batch => !flowDeviceId || batch.device.id === Number(flowDeviceId));
  byId('flow-stats').replaceChildren(
    flowStat('Active now', visible.filter(batch => batch.status === 'in_progress').length),
    flowStat('Completed', visible.filter(batch => batch.status === 'completed').length),
    flowStat('Stages waiting', visible.reduce((total, batch) => total + batch.stages.filter(stage => stage.status === 'waiting').length, 0)),
  );
}

function renderRecords() {
  const options = state.devices.map(device => ({ id: device.id, label: device.name }));
  choices(byId('batch-device-filter'), options, 'Select a device', true);
  choices(byId('overview-device-filter'), options, 'All devices');
  byId('submit-batch').disabled = !state.devices.length;
  batchViews.renderBatches();
  batchViews.renderOverview();
  renderFlow();
  deviceWorkflowViews.renderDevices();
  userManager.refreshView();
  deviceWorkflowViews.renderWorkflows();
}

async function enter(session) {
  await refresh();
  if (!state.stages.length) deviceWorkflowViews.resetWorkflowEditor();
  const savedView = localStorage.getItem('trace-flow-view-v2');
  const view = savedView === 'overview' ? 'batches' : savedView;
  const batchView = savedView === 'overview' ? 'overview' : localStorage.getItem('trace-flow-batch-view');
  showBatchView(batchView === 'overview' ? 'overview' : 'matrix');
  showView(['flow', 'batches', 'devices', 'workflows', 'users'].includes(view) ? view : 'flow');
  showSession(session.user, session.can_manage_users, session.role, session.user_id);
}

byId('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = event.submitter || form.querySelector('button:not([type="button"])');
  const err = byId('login-error');
  submit.disabled = true;
  err.hidden = true;
  notice();
  try {
    const session = await api('session', 'POST', Object.fromEntries(new FormData(form)));
    form.reset();
    await enter(session);
  } catch (error) {
    err.textContent = error.message;
    err.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

const batchDialog = byId('batch-dialog');
const batchForm = byId('batch-form');
const batchError = byId('batch-error');

function closeBatchDialog() {
  if (batchDialog?.open) batchDialog.close();
}

function openBatchDialog(deviceId = '') {
  if (!state.devices.length || !state.devices.some(device => device.workflow_id)) {
    showView('devices');
    byId('device-form').elements.name.focus();
    notice('Register a device and assign its workflow before creating a batch.');
    return;
  }
  batchForm.reset();
  batchError.hidden = true;
  const assignable = state.devices.filter(device => device.workflow_id);
  choices(batchForm.elements.device_id, assignable.map(device => ({ id: device.id, label: device.name })), 'Select a device');
  if (deviceId && assignable.some(device => String(device.id) === String(deviceId))) {
    batchForm.elements.device_id.value = String(deviceId);
  }
  batchDialog.showModal();
  batchForm.elements.address.focus();
}

byId('flow-new-batch').addEventListener('click', () => openBatchDialog(byId('flow-device-filter').value));
byId('close-batch').addEventListener('click', closeBatchDialog);
byId('cancel-batch').addEventListener('click', closeBatchDialog);
batchDialog.addEventListener('cancel', event => {
  if (byId('submit-batch').disabled) event.preventDefault();
});

batchForm.addEventListener('submit', async event => {
  event.preventDefault();
  const submit = byId('submit-batch');
  const cancel = byId('cancel-batch');
  const close = byId('close-batch');
  submit.disabled = cancel.disabled = close.disabled = true;
  batchError.hidden = true;
  try {
    const payload = Object.fromEntries(new FormData(batchForm));
    payload.quantity = Number(payload.quantity);
    payload.device_id = Number(payload.device_id);
    const registered = await api('batches', 'POST', payload);
    state.selectedBatch = registered.id;
    closeBatchDialog();
    byId('batch-device-filter').value = String(registered.device.id);
    byId('batch-search').value = '';
    await refresh();
    notice('Batch registered.');
  } catch (error) {
    batchError.textContent = error.message;
    batchError.hidden = false;
  } finally {
    submit.disabled = cancel.disabled = close.disabled = false;
  }
});

byId('show-overview').addEventListener('click', () => { showBatchView('overview'); notice(); });
byId('show-matrix').addEventListener('click', () => { showBatchView('matrix'); notice(); });
byId('show-flow').addEventListener('click', () => { showView('flow'); notice(); });
byId('language-toggle').addEventListener('click', toggleLocale);
byId('show-batches').addEventListener('click', () => { showView('batches'); notice(); });
byId('show-devices').addEventListener('click', () => { showView('devices'); notice(); });
byId('manage-workflows').addEventListener('click', () => { showView('workflows'); notice(); });
byId('back-to-devices').addEventListener('click', () => { showView('devices'); notice(); });
byId('show-users').addEventListener('click', () => { showView('users'); notice(); });
byId('workflow-add-stage').addEventListener('click', () => addStage(true));
byId('new-batch').addEventListener('click', () => openBatchDialog(byId('batch-device-filter').value));
byId('overview-new-batch').addEventListener('click', () => openBatchDialog(byId('overview-device-filter').value));
byId('flow-device-filter').addEventListener('change', renderFlow);
byId('flow-mine-filter').addEventListener('click', () => {
  flowMineOnly = !flowMineOnly;
  renderFlow();
});
byId('refresh-flow').addEventListener('click', async event => {
  event.currentTarget.disabled = true;
  try { await refresh(); notice('Flow refreshed.'); }
  catch (error) { notice(error.message, true); }
  finally { event.currentTarget.disabled = false; }
});
new ResizeObserver(drawConnections).observe(byId('stage-map'));
byId('logout').addEventListener('click', async () => {
  try { await api('session', 'DELETE'); showSession(null); notice(); }
  catch (error) { notice(error.message, true); }
});

api('session').then(async session => {
  if (session.user) await enter(session);
  else showSession(null);
  notice();
}).catch(error => notice(error.message, true));
