import { formatStageAge, stageEnteredAt } from './flow-board.js?v=93';
import { locale, translateText } from './i18n.js?v=95';

const OVERVIEW_PAGE_SIZE = 30;

function pageTokens(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, idx) => idx + 1);
  const tokens = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) tokens.push('...');
  for (let p = left; p <= right; p += 1) tokens.push(p);
  if (right < total - 1) tokens.push('...');
  tokens.push(total);
  return tokens;
}

function compactIcon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = path;
  return svg;
}

function makeHistoryIconButton(batch, onOpenBatchHistory, extraClass = '') {
  const fileCount = (batch.history || []).reduce((total, item) => total + (item.attachments?.length || 0), 0);
  const history = document.createElement('button');
  history.type = 'button';
  history.className = `quiet row-icon-btn${fileCount > 0 ? ' has-files' : ''} ${extraClass}`.trim();
  history.setAttribute('aria-label', translateText(`History and files for batch ${batch.address}`));
  history.title = fileCount > 0
    ? `${translateText('Batch history & files')} (${new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(fileCount)})`
    : translateText('Batch history & files');
  history.append(compactIcon('<circle cx="8" cy="8" r="5.8" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.6V8l2.3 1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'));
  if (fileCount > 0) {
    const badge = document.createElement('span');
    badge.className = 'row-file-badge';
    badge.textContent = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(fileCount);
    history.append(badge);
  }
  history.addEventListener('click', () => onOpenBatchHistory(batch));
  return history;
}

function makeStageListButton(batch, onOpenBatchStages) {
  const stages = document.createElement('button');
  stages.type = 'button';
  stages.className = 'quiet row-stage-btn';
  stages.textContent = translateText('View stages');
  stages.setAttribute('aria-label', translateText('View stages'));
  stages.title = translateText('View stages');
  stages.addEventListener('click', () => onOpenBatchStages(batch));
  return stages;
}

function makeEditIconButton(batch, onEditBatch, extraClass = '') {
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = `quiet row-icon-btn ${extraClass}`.trim();
  edit.setAttribute('aria-label', translateText(`Edit batch ${batch.address}`));
  edit.title = translateText('Edit batch');
  edit.append(compactIcon('<path d="M11.3 2.5a1.5 1.5 0 0 1 2.1 2.1L5.2 12.8l-2.9.8.8-2.9 8.2-8.2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>'));
  edit.addEventListener('click', () => onEditBatch(batch));
  return edit;
}

export function matchesBatchSearch(batch, term) {
  return [batch.address, batch.device.name].some(value => value.toLocaleLowerCase().includes(term));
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

export function createBatchViews({
  byId,
  node,
  state,
  batchTitleNode,
  formatBatchDate,
  canApproveStage,
  canManageBatches,
  getCurrentUserId,
  onOpenApproval,
  onOpenStageDetails,
  onOpenBatchStages,
  onOpenBatchHistory,
  onEditBatch,
}) {
  let matrixMineOnly = false;
  let overviewMineOnly = false;
  let overviewPage = 1;

  function renderOverviewPagination(totalItems, totalPages, startIndex, shownCount) {
    const bar = byId('overview-pagination');
    if (!bar) return;
    if (totalPages <= 1 || !totalItems) {
      bar.hidden = true;
      bar.replaceChildren();
      return;
    }
    bar.hidden = false;
    const summary = node('span', `Showing ${startIndex + 1}–${startIndex + shownCount} of ${totalItems}`, 'overview-pagination-summary');
    const controls = node('div', undefined, 'overview-pagination-controls');
    const numFmt = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US');

    const goToPage = target => {
      overviewPage = target;
      renderOverview();
      byId('overview-view')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const prev = node('button', 'Previous', 'quiet overview-page-btn');
    prev.type = 'button';
    prev.disabled = overviewPage <= 1;
    prev.addEventListener('click', () => goToPage(overviewPage - 1));
    controls.append(prev);

    for (const token of pageTokens(overviewPage, totalPages)) {
      if (token === '...') {
        controls.append(node('span', '…', 'overview-page-ellipsis'));
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `quiet overview-page-btn${token === overviewPage ? ' is-active' : ''}`;
      btn.textContent = numFmt.format(token);
      if (token === overviewPage) btn.setAttribute('aria-current', 'page');
      btn.addEventListener('click', () => goToPage(token));
      controls.append(btn);
    }

    const next = node('button', 'Next', 'quiet overview-page-btn');
    next.type = 'button';
    next.disabled = overviewPage >= totalPages;
    next.addEventListener('click', () => goToPage(overviewPage + 1));
    controls.append(next);

    bar.replaceChildren(summary, controls);
  }

  function renderOverview() {
    const root = byId('overview-table');
    if (!root) return;
    const term = byId('overview-search').value.trim().toLocaleLowerCase();
    const deviceId = byId('overview-device-filter').value;
    const status = byId('overview-status-filter').value;
    const userId = getCurrentUserId();
    const deviceFiltered = state.batches.filter(batch => !deviceId || String(batch.device.id) === deviceId);
    const isMineBatch = batch => batch.status !== 'completed' && batch.stages.some(stage =>
      stage.status === 'active' && userId && (stage.responsible_ids || []).some(id => Number(id) === Number(userId)));
    const myBatchCount = deviceFiltered.filter(isMineBatch).length;
    const mineBtn = byId('overview-mine-filter');
    mineBtn.setAttribute('aria-pressed', String(overviewMineOnly));
    mineBtn.classList.toggle('is-active', overviewMineOnly);
    const numFmt = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US');
    byId('overview-mine-count').textContent = numFmt.format(myBatchCount);

    const visible = deviceFiltered.filter(batch =>
      (!status || batch.status === status)
      && (!overviewMineOnly || isMineBatch(batch))
      && matchesBatchSearch(batch, term),
    );
    byId('overview-count').textContent = translateText(`${visible.length} of ${state.batches.length} batches`);
    if (!visible.length) {
      overviewPage = 1;
      renderOverviewPagination(0, 1, 0, 0);
      if (overviewMineOnly) {
        const empty = node('div', undefined, 'flow-empty-state');
        empty.append(
          node('h2', 'No stages assigned to you'),
          node('p', 'No active batches in your stages match this filter.', 'muted'),
        );
        const reset = node('button', 'Show all stages', 'quiet');
        reset.type = 'button';
        reset.addEventListener('click', () => { overviewMineOnly = false; overviewPage = 1; renderOverview(); });
        empty.append(reset);
        root.replaceChildren(empty);
      } else {
        root.replaceChildren(node('p', 'No matching batches.', 'muted overview-empty'));
      }
      return;
    }

    const totalPages = Math.ceil(visible.length / OVERVIEW_PAGE_SIZE);
    overviewPage = Math.min(Math.max(1, overviewPage), totalPages);
    const startIndex = (overviewPage - 1) * OVERVIEW_PAGE_SIZE;
    const pageItems = visible.slice(startIndex, startIndex + OVERVIEW_PAGE_SIZE);

    const table = document.createElement('table');
    table.className = 'overview-table';
    const colgroup = document.createElement('colgroup');
    for (const width of ['13%', '8%', '22%', '27%', '11%', '9%', '10%']) {
      const col = document.createElement('col');
      col.style.width = width;
      colgroup.append(col);
    }
    table.append(colgroup);

    const head = document.createElement('thead');
    const headRow = document.createElement('tr');
    ['Device', 'Quantity', 'Address', 'Current stage', 'Progress', 'Registration date', 'Actions'].forEach(label => headRow.append(node('th', label)));
    head.append(headRow);

    const body = document.createElement('tbody');
    pageItems.forEach(batch => {
      const row = document.createElement('tr');
      if (isMineBatch(batch)) row.className = 'overview-row-mine';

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
          const stageMine = Boolean(userId && (stage.responsible_ids || []).some(id => Number(id) === Number(userId)));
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
            approve.addEventListener('click', () => onOpenApproval(batch, stage));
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
      const actionCell = document.createElement('td');
      const rowActions = document.createElement('div');
      rowActions.className = 'overview-row-actions';
      rowActions.append(makeStageListButton(batch, onOpenBatchStages), makeHistoryIconButton(batch, onOpenBatchHistory));
      if (canManageBatches()) {
        rowActions.append(makeEditIconButton(batch, onEditBatch));
      }
      actionCell.append(rowActions);
      row.append(actionCell);
      body.append(row);
    });
    table.append(head, body);
    root.replaceChildren(table);
    renderOverviewPagination(visible.length, totalPages, startIndex, pageItems.length);
  }

  function renderBatchMatrixTable(device, batches) {
    const userId = getCurrentUserId();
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
      const isMine = Boolean(userId && responsibleIds.some(id => Number(id) === Number(userId)));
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
      actions.append(makeHistoryIconButton(batch, onOpenBatchHistory, 'matrix-history-btn'));
      if (canManageBatches()) {
        actions.append(makeEditIconButton(batch, onEditBatch, 'matrix-edit-btn'));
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
              onOpenApproval(batch, stage);
            };
            cell.addEventListener('click', advance);
            cell.addEventListener('keydown', advance);
          } else if (stage.status === 'approved') {
            cell.classList.add('matrix-stage-cell-action', 'matrix-stage-cell-approved');
            cell.setAttribute('role', 'button');
            cell.tabIndex = 0;
            const showDetails = uiEvent => {
              if (uiEvent.type === 'keydown' && !['Enter', ' '].includes(uiEvent.key)) return;
              uiEvent.preventDefault();
              onOpenStageDetails(batch, stage, event);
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
    const userId = getCurrentUserId();
    const pool = state.batches;
    const deviceBatches = pool.filter(batch => Boolean(device) && String(batch.device.id) === device);
    const myActiveCount = deviceBatches.reduce((total, batch) => {
      if (batch.status === 'completed') return total;
      return total + batch.stages.filter(stage =>
        stage.status === 'active' && userId && (stage.responsible_ids || []).some(id => Number(id) === Number(userId)),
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

  function resetFilters() {
    matrixMineOnly = false;
    overviewMineOnly = false;
    overviewPage = 1;
    byId('batch-search').value = '';
    byId('batch-status-filter').value = '';
    byId('batch-device-filter').value = state.devices.length ? String(state.devices[0].id) : '';
  }

  byId('batch-search').addEventListener('input', renderBatches);
  byId('batch-device-filter').addEventListener('change', renderBatches);
  byId('batch-status-filter').addEventListener('change', () => renderBatches());
  byId('batch-mine-filter').addEventListener('click', () => {
    matrixMineOnly = !matrixMineOnly;
    renderBatches();
  });
  byId('overview-search').addEventListener('input', () => { overviewPage = 1; renderOverview(); });
  byId('overview-device-filter').addEventListener('change', () => { overviewPage = 1; renderOverview(); });
  byId('overview-status-filter').addEventListener('change', () => { overviewPage = 1; renderOverview(); });
  byId('overview-mine-filter').addEventListener('click', () => {
    overviewMineOnly = !overviewMineOnly;
    overviewPage = 1;
    renderOverview();
  });

  return { renderBatches, renderOverview, resetFilters };
}
