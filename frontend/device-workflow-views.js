import { localizeDigits, translateText } from './i18n.js?v=93';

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

export function createDeviceWorkflowViews({
  byId,
  node,
  choices,
  state,
  api,
  notice,
  refresh,
  bindForm,
  builder,
  canManageBatches,
}) {
  let editingWorkflow;
  let draftBaseline;
  let editingDeviceId = null;
  let deletingDevice = null;
  let deletingWorkflow = null;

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
      if (inUse) remove.title = translateText('Workflows in use by devices or batches cannot be deleted.');
      remove.addEventListener('click', () => {
        if (inUse) return;
        deletingWorkflow = flow;
        byId('delete-workflow-name').textContent = flow.name;
        byId('delete-workflow-error').hidden = true;
        byId('delete-workflow-dialog').showModal();
      });

      if (canManageBatches()) actions.append(edit, remove);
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

    byId('workflow-count').textContent = query
      ? translateText(`${filtered.length} of ${state.workflows.length} saved`)
      : translateText(`${state.workflows.length} saved`);

    if (!state.workflows.length) workflowList.append(node('p', 'Saved workflows appear here.', 'empty'));
    else if (!filtered.length) workflowList.append(node('p', 'No matching workflows.', 'empty'));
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
      if (canManageBatches()) actions.append(edit, remove);
      row.append(main, actions);
      return row;
    }));
    const deviceWorkflow = byId('device-workflow');
    choices(deviceWorkflow, state.workflows.map(workflow => ({ id: workflow.id, label: workflow.name })), 'Select a workflow');
    byId('device-submit').disabled = !state.workflows.length;
    if (!visible.length) list.append(node('p', state.devices.length ? 'No matching devices.' : 'No devices have been registered.', 'muted'));
  }

  function workflowPayload() {
    const positions = new Map(state.stages.map((stage, index) => [stage.id, index]));
    return {
      name: byId('workflow-form').elements.name.value,
      revision: editingWorkflow?.revision,
      stages: state.stages.map(stage => ({
        id: stage.savedId,
        name: stage.name,
        responsible_ids: (stage.owners || (stage.owner ? [stage.owner] : [])).map(Number),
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
    builder.clearHistory();
    state.stages = [];
    builder.addStage();
    draftBaseline = JSON.stringify(workflowPayload());
  }

  function canDiscardWorkflowDraft() {
    return !byId('save-workflow').disabled && (
      JSON.stringify(workflowPayload()) === draftBaseline
      || window.confirm(translateText('Discard the unsaved changes to this workflow?'))
    );
  }

  function openWorkflowEditor(flow) {
    if (!canDiscardWorkflowDraft()) return;
    setWorkflowMode(flow);
    builder.clearHistory();
    const owners = new Set(state.users.map(user => user.id));
    state.stages = flow.stages.map(stage => ({
      id: ++state.nextStage,
      savedId: stage.id,
      name: stage.name,
      owners: (stage.responsible_ids || [stage.responsible_id]).filter(id => owners.has(id)).map(String),
      requires: new Set(),
    }));
    for (const [index, stage] of flow.stages.entries()) {
      state.stages[index].requires = new Set(stage.requires.map(position => state.stages[position].id));
    }
    const field = byId('workflow-form').elements.name;
    field.value = flow.name;
    builder.selectStage(state.stages[0].id);
    draftBaseline = JSON.stringify(workflowPayload());
    notice();
    byId('workflow-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    field.focus();
  }

  function reset() {
    if (byId('delete-device-dialog').open) byId('delete-device-dialog').close();
    if (byId('delete-workflow-dialog').open) byId('delete-workflow-dialog').close();
    deletingDevice = null;
    deletingWorkflow = null;
    resetDeviceForm();
    byId('device-search').value = '';
    if (byId('workflow-search')) byId('workflow-search').value = '';
    byId('workflow-form').reset();
    setWorkflowMode(null);
  }

  bindForm('workflow-form', async () => {
    const missing = state.stages.findIndex(stage => {
      const assignedOwners = stage.owners || (stage.owner ? [stage.owner] : []);
      return !stage.name.trim() || !assignedOwners.length;
    });
    if (missing !== -1) {
      const draft = state.stages[missing];
      builder.selectStage(draft.id);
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

  byId('device-search').addEventListener('input', renderDevices);
  byId('workflow-search').addEventListener('input', renderWorkflows);
  byId('cancel-workflow-edit').addEventListener('click', () => {
    if (!canDiscardWorkflowDraft()) return;
    const id = editingWorkflow?.id;
    resetWorkflowEditor();
    notice();
    byId(`edit-workflow-${id}`)?.focus();
  });

  return { renderDevices, renderWorkflows, resetWorkflowEditor, reset };
}
