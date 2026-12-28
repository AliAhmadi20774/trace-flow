import { createBuilder } from './builder.js?v=75';
import { renderBatchCard } from './batch-card.js?v=5';
import { createBatchManager } from './batch-management.js?v=7';
import { formatStageAge, renderFlowBoard, stageEnteredAt } from './flow-board.js?v=70';
import { applyLocale, localizeDigits, locale, toggleLocale, translateText } from './i18n.js?v=80';
import { createUserManager } from './user-management.js?v=11';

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
let matrixMineOnly = false;
let overviewMineOnly = false;
const approvalDialog = byId('approval-dialog');
let approvalTarget;
let approvalFiles = [];
let editingWorkflow;
let draftBaseline;
let editingDeviceId = null;
let deletingDevice = null;
let deletingWorkflow = null;
let canManageUsers = false;
let canManageBatches = false;
let currentUserId = null;

function canApproveStage(stage) {
  return Boolean(stage?.status === 'active' && (
    canManageBatches
    || (currentUserId && (stage.responsible_ids || []).some(id => Number(id) === Number(currentUserId)))
  ));
}

function formatBatchTitle(batch) {
  const quantity = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(batch.quantity);
  return `${quantity} ${locale === 'fa' ? 'عدد' : 'units'} · ${batch.device.name}`;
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

function formatBatchAddress(batch) {
  return `${translateText('Batch address')}: ${batch.address}`;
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

function showSession(user, canManage = false, role = null, userId = null) {
  canManageUsers = Boolean(user && canManage);
  canManageBatches = Boolean(user && role === 'manager');
  currentUserId = user ? Number(userId) : null;
  byId('show-users').hidden = !canManageUsers;
  byId('new-batch').hidden = !canManageBatches;
  byId('overview-new-batch').hidden = !canManageBatches;
  byId('flow-new-batch').hidden = !canManageBatches;
  byId('workflow-form').hidden = !canManageBatches;
  byId('device-form-panel').hidden = !canManageBatches;
  byId('sign-in').hidden = Boolean(user);
  byId('workspace').hidden = !user;
  byId('account').hidden = !user;
  byId('username').textContent = user || '';
  if (user) renderRecords();
  if (!user) {
    userManager.reset();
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
    matrixMineOnly = false;
    overviewMineOnly = false;
    canManageBatches = false;
    currentUserId = null;
    batchManager.reset();
    if (approvalDialog.open) approvalDialog.close();
    if (byId('password-dialog').open) byId('password-dialog').close();
    if (byId('delete-device-dialog').open) byId('delete-device-dialog').close();
    if (byId('delete-workflow-dialog').open) byId('delete-workflow-dialog').close();
    deletingDevice = null;
    deletingWorkflow = null;
    resetDeviceForm();
    byId('device-search').value = '';
    if (byId('workflow-search')) byId('workflow-search').value = '';
    byId('workflow-form').reset();
    setWorkflowMode(null);
    byId('batch-form').reset();
    resetBatchFilters();
    closeBatchDialog();
    byId('stage-editor').replaceChildren();
    renderRecords();
  }
}

function showBatchView(view) {
  localStorage.setItem('trace-flow-batch-view', view);
  for (const name of ['matrix', 'overview']) {
    byId(`${name}-view`).hidden = name !== view;
    byId(`show-${name}`).setAttribute('aria-pressed', String(name === view));
  }
  if (view === 'overview' && !byId('batches-view').hidden) renderOverview();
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
  if (view === 'batches' && !byId('overview-view').hidden) renderOverview();
  if (view === 'flow') renderFlow();
  if (view === 'workflows') requestAnimationFrame(() => fitMap());
  if (view === 'users') userManager.load();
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

function stageRecord(title, detail, label, active = false) {
  const row = node('li', undefined, 'stage-line');
  const main = document.createElement('div');
  main.className = 'stage-record-main';
  const name = document.createElement('strong');
  name.className = 'stage-record-name';
  name.textContent = title;
  const owners = document.createElement('div');
  owners.className = 'stage-owner-tags';
  for (const person of String(detail || '').split(',').map(item => item.trim()).filter(Boolean)) {
    const tag = document.createElement('span');
    tag.className = 'stage-owner-tag';
    tag.textContent = person;
    owners.append(tag);
  }
  main.append(name, owners);
  row.append(main, node('span', label, active ? 'pill active' : 'pill'));
  return row;
}

function renderRecords() {
  const batchForm = byId('batch-form');
  const options = state.devices.map(device => ({ id: device.id, label: device.name }));
  choices(batchForm.elements.device_id, options, 'Select a device');
  choices(byId('batch-device-filter'), options, 'Select a device', true);
  choices(byId('overview-device-filter'), options, 'All devices');
  byId('submit-batch').disabled = !state.devices.length;
  renderBatches();
  renderOverview();
  renderFlow();
  renderDevices();
  userManager.refreshView();
  renderWorkflows();
}

function workflowWaves(stages) {
  const depths = [];
  function depthOf(index, seen = new Set()) {
    if (depths[index] !== undefined) return depths[index];
    if (seen.has(index)) return 0;
    seen.add(index);
    const reqs = stages[index]?.requires || [];
    const depth = reqs.length ? Math.max(...reqs.map(reqIdx => depthOf(reqIdx, new Set(seen)))) + 1 : 0;
    depths[index] = depth;
    return depth;
  }
  stages.forEach((_, idx) => depthOf(idx));
  const waves = [];
  stages.forEach((stage, idx) => {
    const waveIdx = depths[idx] || 0;
    (waves[waveIdx] ??= []).push({ stage, idx });
  });
  return waves.filter(Boolean);
}

function renderWorkflows() {
  const workflowList = byId('workflow-list');
  const query = (byId('workflow-search')?.value || '').trim().toLowerCase();
  const filtered = state.workflows.filter(flow => (
    !query
    || flow.name.toLowerCase().includes(query)
    || flow.stages.some(stage => stage.name.toLowerCase().includes(query))
  ));

  workflowList.replaceChildren(...filtered.map(flow => {
    const linkedDevices = state.devices.filter(device => Number(device.workflow_id) === Number(flow.id));
    const linkedBatches = state.batches.filter(batch => Number(batch.workflow_id) === Number(flow.id));
    const inUse = linkedDevices.length > 0 || linkedBatches.length > 0;
    const isEditing = editingWorkflow && Number(editingWorkflow.id) === Number(flow.id);

    const card = node('article', undefined, isEditing ? 'wf-card is-editing' : 'wf-card');
    const head = node('div', undefined, 'wf-card-head');

    const titleGroup = node('div', undefined, 'wf-card-title-group');
    const titleRow = node('div', undefined, 'wf-card-title-row');
    const title = document.createElement('h3');
    title.textContent = flow.name;
    titleRow.append(title);
    if (isEditing) titleRow.append(node('span', 'Editing now', 'wf-card-editing-pill'));

    const badges = node('div', undefined, 'wf-card-badges');
    const waves = workflowWaves(flow.stages);
    badges.append(
      node('span', `${flow.stages.length} ${flow.stages.length === 1 ? 'stage' : 'stages'}`, 'wf-card-badge'),
      node('span', `${waves.length || 1} ${waves.length === 1 ? 'wave' : 'waves'}`, 'wf-card-badge muted-badge'),
      node('span', `${linkedDevices.length} ${linkedDevices.length === 1 ? 'device' : 'devices'}`, linkedDevices.length ? 'wf-card-badge accent-badge' : 'wf-card-badge muted-badge'),
    );
    if (linkedBatches.length) {
      badges.append(node('span', `${linkedBatches.length} ${linkedBatches.length === 1 ? 'batch' : 'batches'}`, 'wf-card-badge'));
    }
    titleGroup.append(titleRow, badges);

    const actions = node('div', undefined, 'record-actions');
    const edit = node('button', 'Edit workflow', 'quiet device-action-btn');
    edit.id = `edit-workflow-${flow.id}`;
    edit.type = 'button';
    edit.setAttribute('aria-label', translateText(`Edit workflow ${flow.name}`));
    edit.addEventListener('click', () => openWorkflowEditor(flow));

    const remove = node('button', 'Delete workflow', 'danger-quiet device-action-btn');
    remove.type = 'button';
    remove.disabled = inUse;
    if (inUse) {
      remove.title = translateText('Workflows in use by devices or batches cannot be deleted.');
    }
    remove.addEventListener('click', () => {
      if (inUse) return;
      deletingWorkflow = flow;
      byId('delete-workflow-name').textContent = flow.name;
      byId('delete-workflow-error').hidden = true;
      byId('delete-workflow-dialog').showModal();
    });

    if (canManageBatches) actions.append(edit, remove);
    head.append(titleGroup, actions);

    const pipeline = node('div', undefined, 'wf-card-pipeline');
    for (const [waveIndex, entries] of waves.entries()) {
      const col = node('div', undefined, 'wf-wave-col');
      col.append(node('span', `Wave ${waveIndex + 1}`, 'wf-wave-label'));
      for (const { stage, idx } of entries) {
        const pill = node('div', undefined, 'wf-stage-pill');
        const stepHeader = node('div', undefined, 'wf-stage-pill-top');
        stepHeader.append(
          node('span', localizeDigits(String(idx + 1).padStart(2, '0')), 'wf-stage-pill-num'),
          node('strong', stage.name, 'wf-stage-pill-name'),
        );
        const ownerNames = String(stage.responsible || '').split(',').map(part => part.trim()).filter(Boolean);
        const owners = node('span', ownerNames.join('، ') || translateText('Unassigned'), 'wf-stage-pill-owners');
        pill.append(stepHeader, owners);
        col.append(pill);
      }
      pipeline.append(col);
    }

    card.append(head, pipeline);
    return card;
  }));

  const countText = query
    ? translateText(`${filtered.length} of ${state.workflows.length} saved`)
    : translateText(`${state.workflows.length} saved`);
  byId('workflow-count').textContent = countText;

  if (!state.workflows.length) {
    workflowList.append(node('p', 'Saved workflows appear here.', 'empty'));
  } else if (!filtered.length) {
    workflowList.append(node('p', 'No matching workflows.', 'empty'));
  }
  // workflow-count rendered inside renderWorkflows()
}

function renderOverview() {
  const root = byId('overview-table');
  if (!root) return;
  const term = byId('overview-search').value.trim().toLocaleLowerCase();
  const deviceId = byId('overview-device-filter').value;
  const status = byId('overview-status-filter').value;
  const deviceFiltered = state.batches.filter(batch => !deviceId || String(batch.device.id) === deviceId);
  const isMineBatch = batch => batch.status !== 'completed' && batch.stages.some(stage =>
    stage.status === 'active' && currentUserId && (stage.responsible_ids || []).some(id => Number(id) === Number(currentUserId)));
  const myBatchCount = deviceFiltered.filter(isMineBatch).length;
  const mineBtn = byId('overview-mine-filter');
  mineBtn.setAttribute('aria-pressed', String(overviewMineOnly));
  mineBtn.classList.toggle('is-active', overviewMineOnly);
  const numFmt = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US');
  byId('overview-mine-count').textContent = numFmt.format(myBatchCount);

  const visible = deviceFiltered.filter(batch =>
    (!status || batch.status === status)
    && (!overviewMineOnly || isMineBatch(batch))
    && [batch.address, batch.device.name].some(value => value.toLocaleLowerCase().includes(term))
  );
  byId('overview-count').textContent = translateText(`${visible.length} of ${state.batches.length} batches`);
  if (!visible.length) {
    if (overviewMineOnly) {
      const empty = node('div', undefined, 'flow-empty-state');
      empty.append(
        node('h2', 'No stages assigned to you'),
        node('p', 'No active batches in your stages match this filter.', 'muted'),
      );
      const reset = node('button', 'Show all stages', 'quiet');
      reset.type = 'button';
      reset.addEventListener('click', () => { overviewMineOnly = false; renderOverview(); });
      empty.append(reset);
      root.replaceChildren(empty);
    } else {
      root.replaceChildren(node('p', 'No matching batches.', 'muted overview-empty'));
    }
    return;
  }
  const table = document.createElement('table');
  table.className = 'overview-table';
  const colgroup = document.createElement('colgroup');
  for (const width of ['13%', '8%', '19%', '25%', '11%', '9%', '15%']) {
    const col = document.createElement('col');
    col.style.width = width;
    colgroup.append(col);
  }
  table.append(colgroup);

  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  ['Device', 'Quantity', 'Address', 'Current stage', 'Progress', 'Registration date', 'Details'].forEach(label => headRow.append(node('th', label)));
  head.append(headRow);
  const body = document.createElement('tbody');
  visible.forEach(batch => {
    const row = document.createElement('tr');
    const rowMine = isMineBatch(batch);
    if (rowMine) row.className = 'overview-row-mine';

    const approved = batch.stages.filter(stage => stage.status === 'approved').length;
    const required = batch.stages.filter(stage => stage.status !== 'skipped').length;
    const workflow = state.workflows.find(item => item.id === batch.workflow_id)
      || state.workflows.find(item => item.id === batch.device.workflow_id);

    const deviceCell = node('td', batch.device.name, 'overview-device-cell');
    const quantityCell = node('td', `${numFmt.format(batch.quantity)} ${locale === 'fa' ? 'عدد' : 'units'}`, 'overview-quantity-cell');
    const addressCell = document.createElement('td');
    addressCell.className = 'overview-address-cell';
    const addressText = document.createElement('span');
    addressText.className = 'overview-address-text';
    addressText.dir = 'auto';
    addressText.title = batch.address;
    addressText.textContent = batch.address;
    addressCell.append(addressText);

    const currentStages = batch.stages.filter(stage => stage.status === 'active');
    const currentCell = document.createElement('td');
    currentCell.className = 'overview-current-stage-cell';
    if (currentStages.length) {
      for (const stage of currentStages) {
        const stageRow = document.createElement('div');
        stageRow.className = 'overview-stage-action-row';
        const info = document.createElement('div');
        info.className = 'overview-stage-info';
        info.append(node('span', stage.name, 'overview-stage-name'));

        const meta = document.createElement('div');
        meta.className = 'overview-stage-meta-tags';
        const owners = [...new Set(String(stage.responsible || '').split(',').map(part => part.trim()).filter(Boolean))];
        const stageMine = Boolean(currentUserId && (stage.responsible_ids || []).some(id => Number(id) === Number(currentUserId)));
        if (owners.length || stageMine) {
          const ownerGroup = document.createElement('span');
          ownerGroup.className = 'overview-stage-owners';
          if (owners.length) ownerGroup.title = `${translateText('Responsible')}: ${owners.join(', ')}`;
          ownerGroup.append(matrixOwnerIcon());
          for (const owner of owners.slice(0, 2)) {
            const chip = document.createElement('span');
            chip.className = 'flow-column-owner';
            chip.dir = 'auto';
            chip.textContent = owner;
            ownerGroup.append(chip);
          }
          if (owners.length > 2) {
            const extra = document.createElement('span');
            extra.className = 'flow-column-owner flow-column-owner-more';
            extra.textContent = translateText(`${owners.length - 2} more`);
            ownerGroup.append(extra);
          }
          if (stageMine) {
            const mineTag = document.createElement('span');
            mineTag.className = 'flow-column-mine-tag';
            mineTag.textContent = translateText('Assigned to you');
            ownerGroup.append(mineTag);
          }
          meta.append(ownerGroup);
        }
        const stageAge = formatStageAge(stageEnteredAt(batch, stage, workflow));
        if (stageAge) {
          const age = document.createElement('span');
          age.className = `matrix-wait-age${stageAge.stale ? ' is-stale' : ''}`;
          age.title = stageAge.title;
          age.textContent = stageAge.waitText;
          meta.append(age);
        }
        if (meta.childElementCount) info.append(meta);
        stageRow.append(info);

        if (canApproveStage(stage)) {
          const approve = node('button', 'Approve', 'overview-approve');
          approve.type = 'button';
          approve.setAttribute('aria-label', `${translateText('Approve stage')}: ${stage.name}`);
          approve.addEventListener('click', () => openApproval(batch, stage));
          stageRow.append(approve);
        }
        currentCell.append(stageRow);
      }
    } else if (batch.status === 'completed') {
      currentCell.append(node('span', 'Completed', 'matrix-status approved'));
    } else {
      currentCell.append(node('span', 'Waiting', 'matrix-status waiting'));
    }

    const progressCell = document.createElement('td');
    progressCell.className = 'overview-progress-cell';
    const progressBox = document.createElement('div');
    progressBox.className = 'overview-progress-box';
    const progressValue = node('strong', `${approved} of ${required} stages`);
    const progressTrack = document.createElement('span');
    progressTrack.className = 'overview-progress-track';
    const progressFill = document.createElement('span');
    const isComplete = required > 0 && approved >= required;
    progressFill.className = `overview-progress-fill${isComplete ? ' is-complete' : ''}`;
    progressFill.style.setProperty('--progress', `${required ? Math.round((approved / required) * 100) : 100}%`);
    progressTrack.append(progressFill);
    progressBox.append(progressValue, progressTrack);
    progressCell.append(progressBox);

    row.append(deviceCell, quantityCell, addressCell, currentCell, progressCell, node('td', formatBatchDate(batch)));
    const details = node('button', 'View stages', 'quiet');
    details.type = 'button';
    details.addEventListener('click', () => openOverviewDetails(batch));
    const actionCell = document.createElement('td');
    const rowActions = document.createElement('div');
    rowActions.className = 'overview-row-actions';
    rowActions.append(details);
    if (canManageBatches) {
      const edit = node('button', 'Edit batch', 'quiet');
      edit.type = 'button';
      edit.addEventListener('click', () => batchManager.openEdit(batch));
      rowActions.append(edit);
    }
    actionCell.append(rowActions);
    row.append(actionCell);
    body.append(row);
  });
  table.append(head, body);
  root.replaceChildren(table);
}

function openBatchFromFlow(id) {
  state.selectedBatch = id;
  showView('batches');
  showBatchView('matrix');
  renderBatches();
  byId(`batch-details-${id}`)?.focus({ preventScroll: true });
}

function openOverviewDetails(batch) {
  const dialog = byId('overview-details-dialog');
  byId('overview-details-batch').replaceChildren(batchTitleNode(batch));
  byId('overview-details-address').replaceChildren(batchAddressNode(batch));
  byId('overview-details-device').textContent = `${translateText('Device')}: ${batch.device.name}`;
  const root = byId('overview-details-stages');
  root.replaceChildren(...batch.stages.map(stage => {
    const event = batch.history.find(item => item.stage_id === stage.id || item.stage === stage.name);
    const card = document.createElement('article');
    card.className = 'overview-stage-detail';
    const header = document.createElement('header');
    header.append(node('h3', stage.name), node('span', translateText(stage.status === 'approved' ? 'Approved' : stage.status === 'active' ? 'Active' : stage.status === 'waiting' ? 'Waiting' : 'Not required'), `pill ${stage.status}`));
    const facts = document.createElement('dl');
    facts.className = 'overview-stage-meta';
    const addFact = (label, value) => { const item = document.createElement('div'); item.append(node('dt', label), node('dd', value || '—')); facts.append(item); };
    const ownerItem = document.createElement('div');
    const ownerValue = document.createElement('dd');
    renderResponsiblePills(ownerValue, stage.responsible);
    ownerItem.append(node('dt', 'Stage owner'), ownerValue);
    facts.append(ownerItem);
    addFact('Approved by', event?.approved_by);
    addFact('Approved at', event?.approved_at ? new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.approved_at)) : '—');
    addFact('Files', event?.attachments?.length ? String(event.attachments.length) : translateText('No files'));
    card.append(header, facts);
    if (event?.note) card.append(node('p', event.note, 'overview-stage-note'));
    if (event?.attachments?.length) { const files = document.createElement('ul'); files.className = 'overview-stage-files'; event.attachments.forEach(file => { const item = document.createElement('li'); const link = node('a', file.name); link.href = file.url; link.target = '_blank'; link.rel = 'noopener'; item.append(link); files.append(item); }); card.append(files); }
    return card;
  }));
  dialog.showModal();
}

function openFlowDetails(batch, stage, completed) {
  const detailStage = completed
    ? [...batch.stages].reverse().find(item => item.status === 'approved') || stage
    : stage;
  const approval = batch.history.find(item => item.stage_id === detailStage?.id || item.stage === detailStage?.name);
  openStageDetails(batch, detailStage || { name: 'Stage', status: 'waiting' }, approval);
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
    node, onOpenDetails: openFlowDetails, onApprove: openApproval, canApprove: canApproveStage,
    onEdit: canManageBatches ? batchManager.openEdit : null,
    onDelete: canManageBatches ? batchManager.openDelete : null,
    onAddBatch: canManageBatches ? device => openFlowBatchDialog(device.id) : null,
  });
  const mineToggle = byId('flow-mine-filter');
  mineToggle.setAttribute('aria-pressed', String(flowMineOnly));
  mineToggle.classList.toggle('is-active', flowMineOnly);
  byId('flow-mine-count').textContent = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(result.myActiveCount || 0);
  const visible = state.batches.filter(batch => !flowDeviceId || batch.device.id === Number(flowDeviceId));
  const stats = byId('flow-stats');
  stats.replaceChildren(
    flowStat('Active now', visible.filter(batch => batch.status === 'in_progress').length),
    flowStat('Completed', visible.filter(batch => batch.status === 'completed').length),
    flowStat('Stages waiting', visible.reduce((total, batch) => total + batch.stages.filter(stage => stage.status === 'waiting').length, 0)),
  );
}

function flowStat(label, value) {
  const chip = node('div', undefined, 'flow-stat');
  chip.append(node('strong', String(value)), node('span', label));
  return chip;
}

function resetDeviceForm() {
  editingDeviceId = null;
  const form = byId('device-form');
  form.reset();
  form.elements.workflow_id.disabled = false;
  byId('device-workflow-lock-hint').hidden = true;
  byId('device-form-heading').textContent = translateText('Add a device');
  byId('device-submit').textContent = translateText('Add device');
  byId('cancel-device-edit').hidden = true;
  byId('device-edit-banner').hidden = true;
  byId('device-form-panel').classList.remove('is-editing');
}

function openDeleteDevice(device) {
  deletingDevice = device;
  byId('delete-device-name').textContent = device.name;
  const err = byId('delete-device-error');
  err.textContent = '';
  err.hidden = true;
  byId('delete-device-dialog').showModal();
}

function renderDevices() {
  const term = byId('device-search').value.trim().toLocaleLowerCase();
  const visible = state.devices.filter(device =>
    [device.name, device.workflow || ''].some(value => value.toLocaleLowerCase().includes(term)),
  );
  byId('device-count').textContent = translateText(
    term ? `${visible.length} of ${state.devices.length} devices` : `${state.devices.length} registered`,
  );
  const list = byId('device-list');
  list.replaceChildren(...visible.map(device => {
    const isEditing = editingDeviceId === device.id;
    const row = node('article', undefined, `record device-card${isEditing ? ' is-editing' : ''}`);
    const main = node('div', undefined, 'device-card-main');
    const titleRow = node('div', undefined, 'device-card-title');
    titleRow.append(node('h3', device.name));
    if (isEditing) titleRow.append(node('span', 'Editing', 'pill active'));

    const meta = node('div', undefined, 'device-card-meta');
    const workflowChip = node('span', undefined, 'device-workflow-pill');
    workflowChip.append(node('span', 'Workflow:', 'muted'), document.createTextNode(' '), node('strong', device.workflow || '—'));
    meta.append(workflowChip);

    const workflow = state.workflows.find(item => item.id === device.workflow_id);
    if (workflow) {
      const stagesCount = workflow.stages.length;
      meta.append(node('span', `${stagesCount} ${stagesCount === 1 ? 'stage' : 'stages'}`, 'device-stat-pill'));
    }
    const deviceBatches = state.batches.filter(batch => batch.device.id === device.id);
    const activeCount = deviceBatches.filter(batch => batch.status === 'in_progress').length;
    const batchSummary = deviceBatches.length
      ? `${translateText(`${activeCount} active`)} · ${translateText(`${deviceBatches.length} total`)}`
      : translateText('No batches');
    const batchPill = node('span', undefined, `device-stat-pill${activeCount ? ' has-active' : ''}`);
    batchPill.textContent = batchSummary;
    meta.append(batchPill);
    main.append(titleRow, meta);

    const actions = node('div', undefined, 'device-card-actions');
    const edit = node('button', 'Edit device', 'quiet device-action-btn');
    edit.type = 'button';
    edit.addEventListener('click', () => {
      editingDeviceId = device.id;
      const form = byId('device-form');
      form.elements.name.value = device.name;
      choices(form.elements.workflow_id, state.workflows.map(item => ({ id: item.id, label: item.name })), 'Select a workflow');
      form.elements.workflow_id.value = String(device.workflow_id || '');
      const lockWorkflow = deviceBatches.length > 0;
      form.elements.workflow_id.disabled = lockWorkflow;
      byId('device-workflow-lock-hint').hidden = !lockWorkflow;
      byId('device-form-heading').textContent = translateText('Edit device');
      byId('device-submit').textContent = translateText('Save device');
      byId('cancel-device-edit').hidden = false;
      byId('device-edit-name').textContent = `${translateText('Editing device')}: ${device.name}`;
      byId('device-edit-banner').hidden = false;
      byId('device-form-panel').classList.add('is-editing');
      renderDevices();
      form.elements.name.focus();
    });
    const remove = node('button', 'Delete device', 'danger-quiet device-action-btn');
    remove.type = 'button';
    if (deviceBatches.length > 0) {
      remove.disabled = true;
      remove.title = translateText('Devices with batches cannot be deleted.');
    } else {
      remove.addEventListener('click', () => openDeleteDevice(device));
    }
    if (canManageBatches) {
      actions.append(edit, remove);
    }
    row.append(main, actions);
    return row;
  }));
  const deviceWorkflow = byId('device-workflow');
  choices(deviceWorkflow, state.workflows.map(workflow => ({ id: workflow.id, label: workflow.name })), 'Select a workflow');
  byId('device-submit').disabled = !state.workflows.length;
  if (!visible.length) list.append(node('p', state.devices.length ? 'No matching devices.' : 'No devices have been registered.', 'muted'));
}

function resetBatchFilters() {
  byId('batch-search').value = '';
  byId('batch-status-filter').value = '';
  byId('batch-device-filter').value = state.devices.length ? String(state.devices[0].id) : '';
}

function matchesBatchSearch(batch, term) {
  return [batch.address, batch.device.name].some(value => value.toLocaleLowerCase().includes(term));
}

function openStageDetails(batch, stage, event) {
  const dialog = byId('stage-details-dialog');
  const approved = Boolean(event) || stage.status === 'approved';
  byId('stage-details-title').textContent = translateText(approved ? 'Approval details' : 'Stage details');
  byId('stage-details-batch').replaceChildren(batchTitleNode(batch));
  byId('stage-details-address').replaceChildren(batchAddressNode(batch));
  byId('stage-details-stage').textContent = stage.name || translateText('Stage');
  byId('stage-details-status').textContent = translateText(stage.status === 'active' ? 'Active' : approved ? 'Approved' : 'Waiting');
  renderResponsiblePills(byId('stage-details-responsible'), stage.responsible);
  byId('stage-details-approved-by').textContent = event?.approved_by || '—';
  byId('stage-details-approved-at').textContent = event?.approved_at
    ? new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(event.approved_at))
    : '—';
  byId('stage-details-note').textContent = event?.note
    || (stage.status === 'active' ? translateText('Waiting for approval') : translateText('No note recorded.'));
  const attachments = byId('stage-details-attachments');
  attachments.replaceChildren();
  if (event?.attachments?.length) {
    for (const attachment of event.attachments) {
      const link = document.createElement('a');
      link.href = attachment.url;
      link.textContent = attachment.name;
      link.target = '_blank';
      link.rel = 'noopener';
      const item = document.createElement('li');
      item.append(link);
      attachments.append(item);
    }
  } else {
    attachments.append(node('li', 'No attachments.', 'muted'));
  }
  const approve = byId('approve-stage-details');
  approve.hidden = !canApproveStage(stage);
  approve.onclick = () => {
    dialog.close();
    openApproval(batch, stage);
  };
  const revert = byId('revert-stage-details');
  const approvalEvent = event || batch.history.find(item => item.stage_id === stage.id || item.stage === stage.name);
  const canRevert = Boolean(
    stage.status === 'approved'
    && approvalEvent
    && (canManageBatches || Number(approvalEvent.approved_by_id) === currentUserId),
  );
  revert.hidden = !canRevert;
  revert.disabled = false;
  revert.onclick = async () => {
    revert.disabled = true;
    try {
      const updated = await api(`batches/${batch.id}/stages/${stage.id}/revert`, 'POST', { reason: '' });
      Object.assign(batch, updated);
      dialog.close();
      await refresh();
      notice('Stage reverted.');
    } catch (error) {
      revert.disabled = false;
      notice(error.message, true);
    }
  };
  dialog.showModal();
}

function matrixOwnerIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'flow-owner-icon');
  svg.innerHTML = '<circle cx="8" cy="5.2" r="2.5" stroke="currentColor" stroke-width="1.4"/><path d="M3.2 13.5a4.8 4.8 0 0 1 9.6 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>';
  return svg;
}

function renderBatchMatrixTable(device, batches) {
  const workflow = state.workflows.find(item => item.id === device.workflow_id)
    || state.workflows.find(item => item.id === batches[0]?.workflow_id);
  const stageNames = [...new Set([
    ...(workflow?.stages || []).map(stage => stage.name),
    ...batches.flatMap(batch => batch.stages.map(stage => stage.name)),
  ])];
  const stageColumns = stageNames.map(name => {
    const wfStage = (workflow?.stages || []).find(item => item.name === name);
    const sampleStage = batches.flatMap(batch => batch.stages).find(item => item.name === name && (item.responsible || item.responsible_ids?.length));
    const responsible = wfStage?.responsible || sampleStage?.responsible || '';
    const responsibleIds = wfStage?.responsible_ids || sampleStage?.responsible_ids || [];
    const owners = [...new Set(String(responsible).split(',').map(part => part.trim()).filter(Boolean))];
    const isMine = Boolean(currentUserId && responsibleIds.some(id => Number(id) === Number(currentUserId)));
    return { name, owners, responsible, isMine };
  });
  const visibleColumns = matrixMineOnly ? stageColumns.filter(col => col.isMine) : stageColumns;
  if (matrixMineOnly && !visibleColumns.length) {
    const empty = node('div', undefined, 'flow-empty-state');
    empty.append(
      node('h2', 'No stages assigned to you'),
      node('p', 'No stages assigned to you for this device.', 'muted'),
    );
    const reset = node('button', 'Show all stages', 'quiet');
    reset.type = 'button';
    reset.addEventListener('click', () => { matrixMineOnly = false; renderBatches(); });
    empty.append(reset);
    return empty;
  }

  const section = document.createElement('section');
  section.className = 'batch-device-matrix';
  section.dataset.deviceId = String(device.id);
  const heading = node('div', undefined, 'batch-device-heading');
  const headingId = `batch-device-heading-${device.id}`;
  heading.id = headingId;
  heading.append(node('h3', device.name), node('span', `${batches.length} ${batches.length === 1 ? 'batch' : 'batches'}`, 'muted'));
  section.setAttribute('aria-labelledby', headingId);

  const table = document.createElement('table');
  table.className = 'batch-matrix';
  table.setAttribute('aria-label', `${translateText('Batch matrix for device')} ${device.name}`);
  const columns = document.createElement('colgroup');
  const identityColumn = document.createElement('col');
  identityColumn.style.width = visibleColumns.length <= 2 ? '34%' : '22%';
  columns.append(identityColumn);
  const stageWidth = (visibleColumns.length <= 2 ? 66 : 78) / Math.max(visibleColumns.length, 1);
  for (const _ of visibleColumns) {
    const stageColumn = document.createElement('col');
    stageColumn.style.width = `${stageWidth}%`;
    columns.append(stageColumn);
  }
  table.append(columns);
  const head = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const thBatch = node('th', 'Batch');
  const stageHeaders = visibleColumns.map(col => {
    const th = document.createElement('th');
    if (col.isMine) th.className = 'matrix-col-mine';
    const wrap = document.createElement('div');
    wrap.className = 'matrix-th-wrap';
    wrap.append(node('span', col.name, 'matrix-th-title'));
    if (col.owners.length || col.isMine) {
      const ownerRow = document.createElement('div');
      ownerRow.className = 'matrix-th-owners';
      if (col.owners.length) ownerRow.title = `${translateText('Responsible')}: ${col.owners.join(', ')}`;
      ownerRow.append(matrixOwnerIcon());
      for (const owner of col.owners.slice(0, 2)) {
        const chip = document.createElement('span');
        chip.className = 'flow-column-owner';
        chip.dir = 'auto';
        chip.textContent = owner;
        ownerRow.append(chip);
      }
      if (col.owners.length > 2) {
        const extra = document.createElement('span');
        extra.className = 'flow-column-owner flow-column-owner-more';
        extra.textContent = translateText(`${col.owners.length - 2} more`);
        ownerRow.append(extra);
      }
      if (col.isMine) {
        const mineTag = document.createElement('span');
        mineTag.className = 'flow-column-mine-tag';
        mineTag.textContent = translateText('Assigned to you');
        ownerRow.append(mineTag);
      }
      wrap.append(ownerRow);
    }
    th.append(wrap);
    return th;
  });
  headerRow.append(thBatch, ...stageHeaders);
  head.append(headerRow);
  const body = document.createElement('tbody');
  const numFmt = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US');
  const dateFmt = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' });
  for (const batch of batches) {
    const row = document.createElement('tr');
    const identity = node('td', undefined, 'matrix-batch-identity');
    const title = node('strong');
    title.append(batchTitleNode(batch));
    const approved = batch.stages.filter(stage => stage.status === 'approved').length;
    const required = batch.stages.filter(stage => stage.status !== 'skipped').length;
    const progress = document.createElement('div');
    progress.className = 'matrix-progress';
    const progressText = document.createElement('span');
    progressText.className = 'matrix-progress-label';
    progressText.textContent = translateText(`${approved} of ${required} stages`);
    const progressTrack = document.createElement('span');
    progressTrack.className = 'overview-progress-track';
    const progressFill = document.createElement('span');
    progressFill.className = 'overview-progress-fill';
    progressFill.style.setProperty('--progress', `${required ? Math.round((approved / required) * 100) : 100}%`);
    progressTrack.append(progressFill);
    progress.append(progressText, progressTrack);
    identity.append(title, node('small', formatBatchDate(batch), 'muted'), progress);

    const actions = node('div', undefined, 'matrix-row-actions');
    const details = node('button', 'Details', 'quiet matrix-details-btn');
    details.type = 'button';
    details.addEventListener('click', () => openOverviewDetails(batch));
    actions.append(details);
    if (canManageBatches) {
      const edit = node('button', 'Edit batch', 'quiet matrix-edit-btn');
      edit.type = 'button';
      edit.addEventListener('click', () => batchManager.openEdit(batch));
      actions.append(edit);
    }
    identity.append(actions);
    row.append(identity);

    for (const col of visibleColumns) {
      const stage = batch.stages.find(item => item.name === col.name);
      const cell = node('td', undefined, `matrix-stage-cell${col.isMine ? ' matrix-col-mine' : ''}`);
      if (!stage) {
        cell.append(node('span', '—', 'matrix-empty'));
      } else {
        const actionable = stage.status === 'active' && canApproveStage(stage);
        const status = node(
          'span',
          stage.status === 'approved' ? 'Approved' : stage.status === 'active' ? 'Active' : stage.status === 'waiting' ? 'Waiting' : 'Not required',
          `matrix-status ${stage.status}${stage.status === 'active' && !actionable ? ' is-readonly' : ''}`,
        );
        const event = batch.history.find(item => item.stage_id === stage.id || item.stage === stage.name);
        const stageAge = stage.status === 'active' ? formatStageAge(stageEnteredAt(batch, stage, workflow)) : null;
        let tooltipLines = null;
        let ariaSummary;
        if (event) {
          tooltipLines = [
            `${translateText('Approved by:')} ${event.approved_by}`,
            `${translateText('Approved at:')} ${dateFmt.format(new Date(event.approved_at))}`,
          ];
          if (event.note) {
            const cleanNote = event.note.trim().replace(/\s+/g, ' ');
            tooltipLines.push(`${translateText('Note:')} ${cleanNote.length > 70 ? `${cleanNote.slice(0, 69)}…` : cleanNote}`);
          }
          if (event.attachments?.length) {
            tooltipLines.push(`${translateText('Attachments:')} ${numFmt.format(event.attachments.length)}`);
          }
          ariaSummary = tooltipLines.join(' · ');
        } else if (stage.status === 'active') {
          tooltipLines = [translateText('Waiting for approval')];
          if (stageAge) tooltipLines.push(`${translateText('Waiting time:')} ${stageAge.waitText}`);
          if (!actionable) tooltipLines.push(`${translateText('Responsible:')} ${stage.responsible || col.responsible || '—'}`);
          ariaSummary = tooltipLines.join(' · ');
        } else {
          ariaSummary = stage.status === 'waiting' ? translateText('Waiting for previous stage') : translateText('Not required');
        }
        if (tooltipLines) cell.setAttribute('data-tooltip', tooltipLines.join('\n'));
        cell.setAttribute('aria-label', `${col.name}: ${ariaSummary}`);
        if (actionable) {
          cell.classList.add('matrix-stage-cell-action');
          cell.setAttribute('role', 'button');
          cell.tabIndex = 0;
          const advance = uiEvent => {
            if (uiEvent.type === 'keydown' && !['Enter', ' '].includes(uiEvent.key)) return;
            uiEvent.preventDefault();
            openApproval(batch, stage);
          };
          cell.addEventListener('click', advance);
          cell.addEventListener('keydown', advance);
        } else if (stage.status === 'approved') {
          cell.classList.add('matrix-stage-cell-action', 'matrix-stage-cell-approved');
          cell.setAttribute('role', 'button');
          cell.tabIndex = 0;
          const approvalEvent = event;
          const showDetails = uiEvent => {
            if (uiEvent.type === 'keydown' && !['Enter', ' '].includes(uiEvent.key)) return;
            uiEvent.preventDefault();
            openStageDetails(batch, stage, approvalEvent);
          };
          cell.addEventListener('click', showDetails);
          cell.addEventListener('keydown', showDetails);
        }
        if (stageAge) {
          const stack = document.createElement('div');
          stack.className = 'matrix-cell-stack';
          const waitBadge = document.createElement('span');
          waitBadge.className = `matrix-wait-age${stageAge.stale ? ' is-stale' : ''}`;
          waitBadge.textContent = stageAge.waitText;
          stack.append(status, waitBadge);
          cell.append(stack);
        } else {
          cell.append(status);
        }
      }
      row.append(cell);
    }
    body.append(row);
  }
  table.append(head, body);
  section.append(heading, table);
  return section;
}

function renderBatches() {
  const matrix = byId('batch-matrix');
  const term = byId('batch-search').value.trim().toLocaleLowerCase();
  const device = byId('batch-device-filter').value;
  const status = byId('batch-status-filter').value;
  const pool = state.batches;
  const deviceBatches = pool.filter(batch => Boolean(device) && String(batch.device.id) === device);
  const myActiveCount = deviceBatches.reduce((total, batch) => {
    if (batch.status === 'completed') return total;
    return total + batch.stages.filter(stage =>
      stage.status === 'active' && currentUserId && (stage.responsible_ids || []).some(id => Number(id) === Number(currentUserId)),
    ).length;
  }, 0);
  const mineBtn = byId('batch-mine-filter');
  mineBtn.setAttribute('aria-pressed', String(matrixMineOnly));
  mineBtn.classList.toggle('is-active', matrixMineOnly);
  byId('batch-mine-count').textContent = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(myActiveCount);

  const visible = deviceBatches.filter(batch => (!status || batch.status === status) && matchesBatchSearch(batch, term));
  byId('batch-count').textContent = translateText(`${visible.length} of ${pool.length} batches`);
  const groups = visible.length
    ? [...new Map(visible.map(batch => [batch.device.id, {
      device: batch.device,
      batches: visible.filter(item => item.device.id === batch.device.id),
    }])).values()]
    : device ? [{ device: state.devices.find(item => String(item.id) === device), batches: [] }].filter(group => group.device) : [];
  matrix.replaceChildren(...groups.map(group => renderBatchMatrixTable(group.device, group.batches)));
  if (!visible.length && !matrix.querySelector('.flow-empty-state')) {
    matrix.append(node('p', pool.length ? 'No matching batches.' : 'No batches yet.', 'muted queue-empty'));
  }
}

function applyBatchWrite(action, id, record) {
  state.batches = state.batches.filter(batch => batch.id !== id);
  if (action === 'delete') {
    renderBatches();
    renderFlow();
    renderOverview();
    byId('batch-search').focus({ preventScroll: true });
    notice('Batch deleted permanently.');
    return;
  }
  state.batches.push(record);
  state.batches.sort((a, b) => b.id - a.id);
  const search = byId('batch-search');
  if (!matchesBatchSearch(record, search.value.trim().toLocaleLowerCase())) search.value = '';
  const device = byId('batch-device-filter');
  device.value = String(record.device.id);
  state.selectedBatch = id;
  renderBatches();
  renderFlow();
  renderOverview();
  byId(`batch-details-${id}`)?.focus({ preventScroll: true });
  notice(action === 'edit' ? 'Batch changes saved.' : 'Batch written.');
}

function showApprovalError(message = '') {
  const output = byId('approval-error');
  output.textContent = message;
  output.hidden = !message;
}

function renderApprovalFiles() {
  const list = byId('approval-file-list');
  list.replaceChildren(...approvalFiles.map((file, index) => {
    const item = node('li');
    const remove = node('button', 'Remove', 'quiet');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${file.name}`);
    remove.addEventListener('click', () => {
      if (byId('confirm-approval').disabled) return;
      approvalFiles.splice(index, 1);
      renderApprovalFiles();
      byId('approval-attachments').focus();
    });
    item.append(node('span', file.name), remove);
    return item;
  }));
  list.hidden = !approvalFiles.length;
}

function addApprovalFiles(event) {
  const selected = Array.from(event.target.files);
  event.target.value = '';
  if (!selected.length) return;
  if (approvalFiles.length + selected.length > 5) {
    showApprovalError('Attach at most 5 files per stage.');
    return;
  }
  if (selected.some(file => !file.size || file.size > 20 * 1024 * 1024)) {
    showApprovalError('Each attachment must be nonempty and no larger than 20 MB.');
    return;
  }
  approvalFiles.push(...selected);
  showApprovalError();
  renderApprovalFiles();
}

function openApproval(batch, stage) {
  if (!canApproveStage(stage)) {
    notice('Only the stage owner or a manager can approve this stage.', true);
    return;
  }
  approvalTarget = { batchId: batch.id, stageId: stage.id };
  byId('approval-form').reset();
  approvalFiles = [];
  renderApprovalFiles();
  byId('approval-batch').replaceChildren(batchTitleNode(batch));
  byId('approval-stage').textContent = stage.name;
  showApprovalError();
  approvalDialog.showModal();
  byId('approval-form').elements.note.focus();
}

async function submitApproval(event) {
  event.preventDefault();
  if (!approvalTarget) return;
  const { batchId, stageId } = approvalTarget;
  const confirm = byId('confirm-approval');
  const cancel = byId('cancel-approval');
  const input = byId('approval-attachments');
  confirm.disabled = cancel.disabled = input.disabled = true;
  showApprovalError();
  notice();
  try {
    const body = new FormData();
    body.set('note', event.currentTarget.elements.note.value);
    for (const file of approvalFiles) body.append('attachments', file);
    const updated = await api(`batches/${batchId}/stages/${stageId}/approve`, 'POST', body);
    state.batches = state.batches.map(batch => batch.id === batchId ? updated : batch);
    approvalDialog.close();
    renderBatches();
    renderFlow();
    renderOverview();
    byId(`batch-details-${batchId}`)?.focus();
    notice(updated.status === 'completed' ? 'Stage approved. Batch completed.' : 'Stage approved.');
  } catch (error) {
    if (approvalDialog.open) showApprovalError(error.message);
    else notice(error.message, true);
    if (error.status === 409) {
      const updated = await api('batches').catch(() => null);
      if (updated) {
        state.batches = updated.batches;
        renderBatches();
        renderFlow();
        renderOverview();
      }
    }
  } finally {
    confirm.disabled = cancel.disabled = input.disabled = false;
  }
}

function openFlowBatchDialog(deviceId = '') {
  openBatchDialog(deviceId);
}

const { addStage, selectStage, renderEditor, renderMap, drawConnections, clearHistory, fitZoom: fitMap } = createBuilder({ state, byId, node, choices });
const userManager = createUserManager({
  byId, node, api, notice, onUpdated: refresh,
  getWorkflows: () => state.workflows,
  getBatches: () => state.batches,
  getCurrentUserId: () => currentUserId,
});
const batchManager = createBatchManager({ byId, choices, state, api, notice, onWrite: applyBatchWrite, refresh });

function workflowPayload() {
  const positions = new Map(state.stages.map((stage, index) => [stage.id, index]));
  return {
    name: byId('workflow-form').elements.name.value,
    revision: editingWorkflow?.revision,
    stages: state.stages.map(stage => ({
      id: stage.savedId, name: stage.name, responsible_ids: (stage.owners || (stage.owner ? [stage.owner] : [])).map(Number),
      requires: [...stage.requires].map(id => positions.get(id)).sort((a, b) => a - b),
    })),
  };
}

function setWorkflowMode(workflow) {
  editingWorkflow = workflow;
  byId('workflow-edit-banner').hidden = !workflow;
  byId('workflow-edit-title').textContent = workflow ? translateText(`Editing ${workflow.name}`) : '';
  byId('save-workflow').textContent = translateText(workflow ? 'Save changes' : 'Save workflow');
  renderWorkflows();
}

function resetWorkflowEditor() {
  byId('workflow-form').reset();
  setWorkflowMode(null);
  clearHistory();
  state.stages = [];
  addStage();
  draftBaseline = JSON.stringify(workflowPayload());
}

function canDiscardWorkflowDraft() {
  return !byId('save-workflow').disabled && (JSON.stringify(workflowPayload()) === draftBaseline ||
    window.confirm(translateText('Discard the unsaved changes to this workflow?')));
}

function openWorkflowEditor(flow) {
  if (!canDiscardWorkflowDraft()) return;
  setWorkflowMode(flow);
  clearHistory();
  const owners = new Set(state.users.map(user => user.id));
  state.stages = flow.stages.map(stage => ({
    id: ++state.nextStage, savedId: stage.id, name: stage.name,
    owners: (stage.responsible_ids || [stage.responsible_id]).filter(id => owners.has(id)).map(String),
    requires: new Set(),
  }));
  for (const [index, stage] of flow.stages.entries()) {
    state.stages[index].requires = new Set(stage.requires.map(position => state.stages[position].id));
  }
  const field = byId('workflow-form').elements.name;
  field.value = flow.name;
  selectStage(state.stages[0].id);
  draftBaseline = JSON.stringify(workflowPayload());
  notice();
  byId('workflow-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  field.focus();
}

async function refresh() {
  const results = await Promise.all(['users', 'workflows', 'batches', 'devices'].map(resource => api(resource)));
  Object.assign(state, ...results);
  renderRecords();
}

async function enter(session) {
  await refresh();
  if (!state.stages.length) resetWorkflowEditor();
  const savedView = localStorage.getItem('trace-flow-view-v2');
  const view = savedView === 'overview' ? 'batches' : savedView;
  const batchView = savedView === 'overview' ? 'overview' : localStorage.getItem('trace-flow-batch-view');
  showBatchView(batchView === 'overview' ? 'overview' : 'matrix');
  showView(['flow', 'batches', 'devices', 'users'].includes(view) ? view : 'flow');
  showSession(session.user, session.can_manage_users, session.role, session.user_id);
}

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

bindForm('workflow-form', async () => {
  const missing = state.stages.findIndex(stage => {
    const assignedOwners = stage.owners || (stage.owner ? [stage.owner] : []);
    return !stage.name.trim() || !assignedOwners.length;
  });
  if (missing !== -1) {
    const draft = state.stages[missing];
    selectStage(draft.id);
    byId(draft.name.trim() ? 'stage-owner' : 'stage-name').focus();
    throw new Error(`Add a name and responsible user to stage ${missing + 1}.`);
  }
  const existing = editingWorkflow;
  try {
    await api(existing ? `workflows/${existing.id}` : 'workflows', existing ? 'PUT' : 'POST', workflowPayload());
  } catch (error) {
    if (existing && error.status === 409) await refresh().catch(() => {});
    throw error;
  }
  resetWorkflowEditor();
  await refresh();
  if (existing) byId(`edit-workflow-${existing.id}`)?.focus({ preventScroll: true });
  notice(existing ? 'Workflow changes saved.' : 'Workflow saved.');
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

byId('cancel-device-edit').addEventListener('click', () => {
  resetDeviceForm();
  renderDevices();
});

byId('cancel-delete-device').addEventListener('click', () => {
  deletingDevice = null;
  byId('delete-device-dialog').close();
});

byId('delete-device-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!deletingDevice) return;
  const target = deletingDevice;
  const confirmBtn = byId('confirm-delete-device');
  const cancelBtn = byId('cancel-delete-device');
  const err = byId('delete-device-error');
  confirmBtn.disabled = cancelBtn.disabled = true;
  err.hidden = true;
  try {
    await api(`devices/${target.id}`, 'DELETE');
    if (editingDeviceId === target.id) resetDeviceForm();
    deletingDevice = null;
    byId('delete-device-dialog').close();
    await refresh();
    notice('Device deleted.');
  } catch (error) {
    err.textContent = error.message;
    err.hidden = false;
  } finally {
    confirmBtn.disabled = cancelBtn.disabled = false;
  }
});

bindForm('device-form', async form => {
  const payload = Object.fromEntries(new FormData(form));
  if (!form.elements.workflow_id.disabled) payload.workflow_id = Number(payload.workflow_id);
  else delete payload.workflow_id;
  const endpoint = editingDeviceId ? `devices/${editingDeviceId}` : 'devices';
  const method = editingDeviceId ? 'PATCH' : 'POST';
  await api(endpoint, method, payload);
  resetDeviceForm();
  await refresh();
  notice(method === 'PATCH' ? 'Device changes saved.' : 'Device registered.');
});

byId('cancel-delete-workflow').addEventListener('click', () => {
  deletingWorkflow = null;
  byId('delete-workflow-dialog').close();
});

byId('delete-workflow-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!deletingWorkflow) return;
  const target = deletingWorkflow;
  const confirmBtn = byId('confirm-delete-workflow');
  const cancelBtn = byId('cancel-delete-workflow');
  const err = byId('delete-workflow-error');
  confirmBtn.disabled = cancelBtn.disabled = true;
  err.hidden = true;
  try {
    await api(`workflows/${target.id}`, 'DELETE');
    if (editingWorkflow?.id === target.id) resetWorkflowEditor();
    deletingWorkflow = null;
    byId('delete-workflow-dialog').close();
    await refresh();
    notice('Workflow deleted.');
  } catch (error) {
    err.textContent = error.message;
    err.hidden = false;
  } finally {
    confirmBtn.disabled = cancelBtn.disabled = false;
  }
});

byId('show-overview').addEventListener('click', () => { showBatchView('overview'); notice(); });
byId('show-matrix').addEventListener('click', () => { showBatchView('matrix'); notice(); });
byId('show-flow').addEventListener('click', () => { showView('flow'); notice(); });
byId('language-toggle').addEventListener('click', toggleLocale);
byId('show-batches').addEventListener('click', () => { showView('batches'); notice(); });
byId('show-devices').addEventListener('click', () => { showView('devices'); notice(); });
byId('device-search').addEventListener('input', renderDevices);
byId('manage-workflows').addEventListener('click', () => { showView('workflows'); notice(); });
byId('back-to-devices').addEventListener('click', () => { showView('devices'); notice(); });
byId('workflow-search').addEventListener('input', renderWorkflows);
byId('show-users').addEventListener('click', () => { showView('users'); notice(); });
byId('workflow-add-stage').addEventListener('click', () => addStage(true));
byId('cancel-workflow-edit').addEventListener('click', () => {
  if (!canDiscardWorkflowDraft()) return;
  const id = editingWorkflow?.id;
  resetWorkflowEditor();
  notice();
  byId(`edit-workflow-${id}`)?.focus();
});
byId('new-batch').addEventListener('click', () => openBatchDialog(byId('batch-device-filter').value));
byId('overview-new-batch').addEventListener('click', () => openBatchDialog(byId('overview-device-filter').value));
byId('batch-search').addEventListener('input', renderBatches);
byId('batch-device-filter').addEventListener('change', renderBatches);
byId('batch-status-filter').addEventListener('change', () => renderBatches());
byId('batch-mine-filter').addEventListener('click', () => {
  matrixMineOnly = !matrixMineOnly;
  renderBatches();
});
byId('overview-search').addEventListener('input', renderOverview);
byId('overview-device-filter').addEventListener('change', renderOverview);
byId('overview-status-filter').addEventListener('change', renderOverview);
byId('overview-mine-filter').addEventListener('click', () => {
  overviewMineOnly = !overviewMineOnly;
  renderOverview();
});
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
byId('approval-form').addEventListener('submit', submitApproval);
byId('approval-attachments').addEventListener('change', addApprovalFiles);
byId('cancel-approval').addEventListener('click', () => approvalDialog.close());
byId('close-stage-details').addEventListener('click', () => byId('stage-details-dialog').close());
byId('close-overview-details').addEventListener('click', () => byId('overview-details-dialog').close());
approvalDialog.addEventListener('cancel', event => {
  if (byId('confirm-approval').disabled) event.preventDefault();
});
approvalDialog.addEventListener('close', () => {
  if (!approvalDialog.open && approvalTarget) {
    const summary = byId(`batch-details-${approvalTarget.batchId}`);
    if (summary && !byId('workspace').hidden && !byId('batches-view').hidden && !byId('matrix-view').hidden) summary.focus();
    approvalTarget = undefined;
    approvalFiles = [];
    renderApprovalFiles();
  }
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
