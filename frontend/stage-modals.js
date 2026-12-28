import { locale, translateText } from './i18n.js?v=93';

export function createStageModals({
  byId,
  node,
  api,
  notice,
  state,
  batchTitleNode,
  batchAddressNode,
  renderResponsiblePills,
  canApproveStage,
  canManageBatches,
  getCurrentUserId,
  onBatchUpdated,
  onRefresh,
}) {
  const approvalDialog = byId('approval-dialog');
  const detailsDialog = byId('stage-details-dialog');
  const historyDialog = byId('batch-history-dialog');
  const stagesDialog = byId('batch-stages-dialog');
  let approvalTarget = null;
  let approvalFiles = [];
  let stageDetailsContext = null;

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
      approvalDialog.close();
      onBatchUpdated(updated, updated.status === 'completed' ? 'Stage approved. Batch completed.' : 'Stage approved.');
    } catch (error) {
      if (approvalDialog.open) showApprovalError(error.message);
      else notice(error.message, true);
      if (error.status === 409) await onRefresh().catch(() => {});
    } finally {
      confirm.disabled = cancel.disabled = input.disabled = false;
    }
  }

  function downstreamApprovedStages(batch, stageId) {
    const workflow = state.workflows.find(item => item.id === batch.workflow_id);
    if (!workflow) return [];
    const stageIndex = workflow.stages.findIndex(item => item.id === stageId);
    if (stageIndex === -1) return [];

    const dependents = Array.from({ length: workflow.stages.length }, () => []);
    workflow.stages.forEach((item, idx) => {
      for (const reqIdx of item.requires || []) dependents[reqIdx]?.push(idx);
    });

    const downstreamIndices = new Set();
    const queue = [...dependents[stageIndex]];
    while (queue.length) {
      const idx = queue.pop();
      if (downstreamIndices.has(idx) || idx === stageIndex) continue;
      downstreamIndices.add(idx);
      queue.push(...dependents[idx]);
    }

    const approvedIds = new Set(
      (batch.stages || []).filter(item => item.status === 'approved').map(item => item.id),
    );
    return workflow.stages.filter((item, idx) => downstreamIndices.has(idx) && approvedIds.has(item.id));
  }

  function canRevertStage(batch, stage, event) {
    if (stage?.status !== 'approved' || !event) return false;
    const workflow = state.workflows.find(item => item.id === batch.workflow_id);
    const workflowStage = workflow?.stages.find(item => item.id === stage.id);
    if (!workflowStage) return false;
    if (canManageBatches()) return true;
    const userId = Number(getCurrentUserId() || 0);
    const isOwner = Boolean(userId && (workflowStage.responsible_ids || []).some(id => Number(id) === userId));
    const isOwnApproval = Boolean(userId && Number(event.approved_by_id) === userId);
    return isOwner && isOwnApproval && downstreamApprovedStages(batch, stage.id).length === 0;
  }

  function openStageDetails(batch, stage, event) {
    const approved = Boolean(event) || stage.status === 'approved';
    const approvalEvent = event || batch.history.find(item => item.stage_id === stage.id || item.stage === stage.name);
    stageDetailsContext = { batch, stage, event: approvalEvent };

    byId('stage-details-title').textContent = translateText(approved ? 'Approval details' : 'Stage details');
    byId('stage-details-batch').replaceChildren(batchTitleNode(batch));
    byId('stage-details-address').replaceChildren(batchAddressNode(batch));
    byId('stage-details-stage').textContent = stage.name || translateText('Stage');
    byId('stage-details-status').textContent = translateText(stage.status === 'active' ? 'Active' : approved ? 'Approved' : 'Waiting');
    renderResponsiblePills(byId('stage-details-responsible'), stage.responsible);
    byId('stage-details-approved-by').textContent = approvalEvent?.approved_by || '—';
    byId('stage-details-approved-at').textContent = approvalEvent?.approved_at
      ? new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(approvalEvent.approved_at))
      : '—';
    byId('stage-details-note').textContent = approvalEvent?.note
      || (stage.status === 'active' ? translateText('Waiting for approval') : translateText('No note recorded.'));

    const attachments = byId('stage-details-attachments');
    attachments.replaceChildren();
    if (approvalEvent?.attachments?.length) {
      for (const attachment of approvalEvent.attachments) {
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

    const lastRevert = (batch.reversions || []).find(item => item.stage_id === stage.id);
    const revertSection = byId('stage-details-reversions');
    if (lastRevert) {
      const revertTime = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(lastRevert.reverted_at));
      const summary = `${translateText('Reverted by')} ${lastRevert.reverted_by} · ${revertTime}`;
      byId('stage-details-revert-summary').textContent = lastRevert.reason ? `${summary} — ${lastRevert.reason}` : summary;
      revertSection.hidden = false;
    } else {
      revertSection.hidden = true;
    }

    const revertForm = byId('revert-stage-form');
    const actionsRow = byId('stage-details-actions');
    revertForm.reset();
    revertForm.hidden = true;
    byId('revert-error').hidden = true;
    byId('revert-cascade-warning').hidden = true;
    actionsRow.hidden = false;

    byId('revert-stage-details').hidden = !canRevertStage(batch, stage, approvalEvent);

    const approve = byId('approve-stage-details');
    approve.hidden = !canApproveStage(stage);
    approve.onclick = () => {
      detailsDialog.close();
      openApproval(batch, stage);
    };
    detailsDialog.showModal();
  }

  function openBatchStages(batch) {
    byId('batch-stages-batch').replaceChildren(batchTitleNode(batch));
    byId('batch-stages-address').replaceChildren(batchAddressNode(batch));
    const list = byId('batch-stages-list');
    const dateFmt = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const statusLabels = { active: 'Active', waiting: 'Waiting', approved: 'Approved', skipped: 'Not required' };
    list.replaceChildren();
    if (!(batch.stages || []).length) {
      list.append(node('li', 'No stages', 'muted batch-stages-empty'));
    } else {
      for (const stage of batch.stages) {
        const event = (batch.history || []).find(item => item.stage_id === stage.id || item.stage === stage.name);
        const item = document.createElement('li');
        item.className = `batch-stage-item is-${stage.status}`;
        const head = document.createElement('div');
        head.className = 'batch-stage-item-head';
        head.append(
          node('h3', stage.name),
          node('span', statusLabels[stage.status] || stage.status, `pill ${stage.status === 'approved' ? 'approved' : stage.status === 'active' ? 'active' : ''}`),
        );
        const facts = document.createElement('dl');
        facts.className = 'batch-stage-facts';
        const factRows = [
          ['Responsible', stage.responsible || '—'],
          ['Approved by', event?.approved_by || '—'],
          ['Approved at', event?.approved_at ? dateFmt.format(new Date(event.approved_at)) : '—'],
        ];
        facts.replaceChildren(...factRows.map(([label, value]) => {
          const row = document.createElement('div');
          row.className = 'batch-stage-fact';
          row.append(node('dt', label), node('dd', value));
          return row;
        }));
        item.append(head, facts);
        if (event?.note) {
          const note = document.createElement('p');
          note.className = 'batch-stage-note';
          note.append(node('strong', 'Note'), document.createTextNode(` ${event.note}`));
          item.append(note);
        } else if (!event && stage.status !== 'skipped') {
          item.append(node('p', 'No approval yet.', 'muted batch-stage-note'));
        }
        if (event?.attachments?.length) {
          const files = document.createElement('ul');
          files.className = 'batch-stage-files';
          for (const attachment of event.attachments) {
            const link = document.createElement('a');
            link.href = attachment.url;
            link.target = '_blank';
            link.rel = 'noopener';
            link.textContent = attachment.name;
            const file = document.createElement('li');
            file.append(link);
            files.append(file);
          }
          item.append(node('strong', 'Attachments'), files);
        }
        list.append(item);
      }
    }
    stagesDialog.showModal();
  }

  function openBatchHistory(batch) {
    byId('batch-history-batch').replaceChildren(batchTitleNode(batch));
    byId('batch-history-address').replaceChildren(batchAddressNode(batch));

    const approvals = (batch.history || []).map(item => ({ ...item, type: 'approval', at: item.approved_at }));
    const reversions = (batch.reversions || []).map(item => ({ ...item, type: 'revert', at: item.reverted_at }));
    const events = [...approvals, ...reversions]
      .filter(item => item.at)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

    const allFiles = [];
    for (const item of approvals) {
      for (const file of item.attachments || []) {
        allFiles.push({ ...file, stage: item.stage });
      }
    }

    const summaryEl = byId('batch-history-summary');
    summaryEl.replaceChildren(
      node('span', translateText(`${approvals.length} ${approvals.length === 1 ? 'approval' : 'approvals'}`), 'history-stat-pill is-good'),
      node('span', translateText(`${allFiles.length} ${allFiles.length === 1 ? 'file' : 'files'}`), `history-stat-pill${allFiles.length ? ' is-files' : ''}`),
    );
    if (reversions.length) {
      summaryEl.append(node('span', translateText(`${reversions.length} ${reversions.length === 1 ? 'revert' : 'reverts'}`), 'history-stat-pill is-revert'));
    }

    const filesBox = byId('batch-history-files-section');
    const filesList = byId('batch-history-all-files');
    filesList.replaceChildren();
    if (allFiles.length) {
      for (const file of allFiles) {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.href = file.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = file.name;
        const stageTag = node('span', file.stage, 'muted');
        li.append(link, stageTag);
        filesList.append(li);
      }
      filesBox.hidden = false;
    } else {
      filesBox.hidden = true;
    }

    const timeline = byId('batch-history-timeline');
    timeline.replaceChildren();
    if (!events.length) {
      timeline.append(node('li', 'No history recorded yet.', 'muted batch-history-empty'));
    } else {
      const dateFmt = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' });
      for (const event of events) {
        const item = document.createElement('li');
        item.className = `batch-history-entry is-${event.type}`;

        const marker = document.createElement('span');
        marker.className = 'batch-history-marker';
        marker.setAttribute('aria-hidden', 'true');

        const content = document.createElement('div');
        content.className = 'batch-history-entry-content';

        const header = document.createElement('div');
        header.className = 'batch-history-entry-head';
        const titleWrap = document.createElement('div');
        titleWrap.className = 'batch-history-entry-title';
        titleWrap.append(
          node('h3', event.stage),
          node('span', event.type === 'approval' ? 'Approved' : 'Reverted', `pill ${event.type === 'approval' ? 'approved' : 'inactive'}`),
        );
        const dateEl = node('time', dateFmt.format(new Date(event.at)), 'batch-history-date muted');
        header.append(titleWrap, dateEl);

        const actor = event.type === 'approval' ? event.approved_by : event.reverted_by;
        const actorLine = node('p', `${translateText(event.type === 'approval' ? 'Approved by' : 'Reverted by')}: ${actor || '—'}`, 'batch-history-actor');
        content.append(header, actorLine);

        const text = event.type === 'approval' ? event.note : event.reason;
        if (text) content.append(node('p', text, 'batch-history-note'));

        if (event.type === 'approval' && event.attachments?.length) {
          const files = document.createElement('ul');
          files.className = 'batch-history-files';
          for (const file of event.attachments) {
            const link = node('a', file.name);
            link.href = file.url;
            link.target = '_blank';
            link.rel = 'noopener';
            const fileItem = document.createElement('li');
            fileItem.append(link);
            files.append(fileItem);
          }
          content.append(files);
        }
        item.append(marker, content);
        timeline.append(item);
      }
    }
    historyDialog.showModal();
  }

  byId('approval-form').addEventListener('submit', submitApproval);
  byId('approval-attachments').addEventListener('change', addApprovalFiles);
  byId('cancel-approval').addEventListener('click', () => approvalDialog.close());
  byId('close-stage-details').addEventListener('click', () => detailsDialog.close());
  byId('close-batch-history').addEventListener('click', () => historyDialog.close());
  byId('close-batch-history-x')?.addEventListener('click', () => historyDialog.close());
  byId('close-batch-stages').addEventListener('click', () => stagesDialog.close());
  byId('close-batch-stages-x')?.addEventListener('click', () => stagesDialog.close());
  byId('stage-details-history')?.addEventListener('click', () => {
    if (!stageDetailsContext) return;
    const { batch } = stageDetailsContext;
    detailsDialog.close();
    openBatchHistory(batch);
  });

  byId('revert-stage-details').addEventListener('click', () => {
    if (!stageDetailsContext) return;
    const { batch, stage } = stageDetailsContext;
    const downstream = downstreamApprovedStages(batch, stage.id);
    const warning = byId('revert-cascade-warning');
    if (downstream.length) {
      warning.textContent = `${translateText('These later approved stages will also be reverted:')} ${downstream.map(item => item.name).join('، ')}`;
      warning.hidden = false;
    } else {
      warning.hidden = true;
    }
    byId('revert-error').hidden = true;
    byId('stage-details-actions').hidden = true;
    byId('revert-stage-form').hidden = false;
    byId('revert-reason').focus();
  });

  byId('cancel-revert-stage').addEventListener('click', () => {
    byId('revert-stage-form').hidden = true;
    byId('revert-error').hidden = true;
    byId('stage-details-actions').hidden = false;
  });

  detailsDialog.addEventListener('cancel', event => {
    if (byId('confirm-revert-stage').disabled) event.preventDefault();
  });
  detailsDialog.addEventListener('close', () => {
    stageDetailsContext = null;
  });

  byId('revert-stage-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!stageDetailsContext) return;
    const { batch, stage } = stageDetailsContext;
    const confirmBtn = byId('confirm-revert-stage');
    const cancelBtn = byId('cancel-revert-stage');
    const err = byId('revert-error');
    const reason = byId('revert-reason').value.trim();
    confirmBtn.disabled = cancelBtn.disabled = true;
    err.hidden = true;
    try {
      const hadDownstream = downstreamApprovedStages(batch, stage.id).length > 0;
      const updated = await api(`batches/${batch.id}/stages/${stage.id}/revert`, 'POST', reason ? { reason } : {});
      detailsDialog.close();
      onBatchUpdated(updated, hadDownstream ? 'Stage and dependent stages reverted.' : 'Stage approval reverted.');
    } catch (error) {
      err.textContent = error.message;
      err.hidden = false;
    } finally {
      confirmBtn.disabled = cancelBtn.disabled = false;
    }
  });

  approvalDialog.addEventListener('cancel', event => {
    if (byId('confirm-approval').disabled) event.preventDefault();
  });
  approvalDialog.addEventListener('close', () => {
    if (!approvalDialog.open && approvalTarget) {
      const summary = byId(`batch-details-${approvalTarget.batchId}`);
      if (summary && !byId('workspace').hidden && !byId('batches-view').hidden && !byId('matrix-view').hidden) summary.focus();
      approvalTarget = null;
      approvalFiles = [];
      renderApprovalFiles();
    }
  });

  function reset() {
    if (approvalDialog.open) approvalDialog.close();
    if (detailsDialog.open) detailsDialog.close();
    if (historyDialog.open) historyDialog.close();
    if (stagesDialog.open) stagesDialog.close();
    approvalTarget = null;
    approvalFiles = [];
    stageDetailsContext = null;
    renderApprovalFiles();
  }

  return { openApproval, openStageDetails, openBatchHistory, openBatchStages, reset };
}
