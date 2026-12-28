import { translateText, locale } from './i18n.js?v=93';

const COLUMN_PREVIEW_LIMIT = 3;
const COMPLETED_PREVIEW_LIMIT = 2;
const COMPLETED_MAX_LIMIT = 5;
const MAX_HEADER_OWNERS = 2;
const expandedColumns = new Set();

function svgIcon(markup, className = '') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  svg.innerHTML = markup;
  return svg;
}

function isStageOwnedBy(stage, userId) {
  if (!userId || !stage) return false;
  return (stage.responsible_ids || []).some(id => Number(id) === Number(userId));
}

function stageOwnerNames(stage) {
  return [...new Set(
    String(stage?.responsible || '')
      .split(',')
      .map(name => name.trim())
      .filter(Boolean),
  )];
}

export function stageEnteredAt(batch, stage, workflow) {
  const workflowStage = workflow?.stages?.find(item => item.id === stage?.id || item.name === stage?.name);
  const prereqIndices = workflowStage?.requires || [];
  if (prereqIndices.length && Array.isArray(batch.history)) {
    const prereqStages = prereqIndices.map(index => workflow.stages[index]).filter(Boolean);
    let latestMs = 0;
    for (const prereq of prereqStages) {
      const event = batch.history.find(item => item.stage_id === prereq.id || item.stage === prereq.name);
      if (event?.approved_at) {
        const ms = Date.parse(event.approved_at);
        if (!Number.isNaN(ms) && ms > latestMs) latestMs = ms;
      }
    }
    if (latestMs > 0) return new Date(latestMs).toISOString();
    const fallbackLatest = latestApprovalTimestamp(batch);
    if (fallbackLatest > 0) return new Date(fallbackLatest).toISOString();
  }
  return batch.created_at || '';
}

export function formatStageAge(enteredAt) {
  if (!enteredAt) return null;
  const enteredMs = Date.parse(enteredAt);
  if (Number.isNaN(enteredMs)) return null;
  const diffMs = Math.max(0, Date.now() - enteredMs);
  const totalHours = Math.floor(diffMs / 3_600_000);
  const totalDays = Math.floor(diffMs / 86_400_000);
  let text;
  let waitText;
  if (totalHours < 1) {
    text = translateText('Less than 1 hour in stage');
    waitText = translateText('Less than 1 hour');
  } else if (totalDays < 1) {
    text = translateText(`${totalHours} ${totalHours === 1 ? 'hour' : 'hours'} in stage`);
    waitText = translateText(`${totalHours} ${totalHours === 1 ? 'hour' : 'hours'} waiting`);
  } else {
    text = translateText(`${totalDays} ${totalDays === 1 ? 'day' : 'days'} in stage`);
    waitText = translateText(`${totalDays} ${totalDays === 1 ? 'day' : 'days'} waiting`);
  }
  const exact = new Intl.DateTimeFormat(
    locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined,
    { dateStyle: 'medium', timeStyle: 'short' },
  ).format(new Date(enteredMs));
  return {
    text,
    waitText,
    title: `${translateText('Entered stage')}: ${exact}`,
    stale: totalDays >= 3,
  };
}

function formatNumber(value) {
  return new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(value);
}

function formatBatchDate(batch) {
  if (!batch.created_at) return '';
  const formatted = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium' }).format(new Date(batch.created_at));
  return `${translateText('Batch date')}: ${formatted}`;
}

function latestApprovalTimestamp(batch) {
  let latest = 0;
  for (const item of batch.history || []) {
    if (!item.approved_at) continue;
    const ms = Date.parse(item.approved_at);
    if (!Number.isNaN(ms) && ms > latest) latest = ms;
  }
  return latest;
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
  quantity.textContent = `${formatNumber(batch.quantity)} ${locale === 'fa' ? 'عدد' : 'units'}`;
  title.append(device, separator, quantity);
  return title;
}

function flowBatchCard({ batch, node, stage, workflow, completed, onOpenDetails, onOpenBatchHistory, onApprove, canApprove, onEdit }) {
  const card = node('article', undefined, `flow-batch-card${completed ? ' flow-batch-card-completed' : ''}`);
  const open = node('button', undefined, 'flow-card-open');
  open.type = 'button';
  open.setAttribute('aria-label', translateText(`View details for batch ${batch.address}`));
  open.addEventListener('click', () => onOpenDetails(batch, stage, completed));
  const identity = node('span', undefined, 'flow-card-identity');
  const title = node('strong');
  title.append(batchTitleNode(batch));
  identity.append(title, node('span', formatBatchDate(batch), 'muted'));

  const attachmentCount = (batch.history || []).reduce((total, item) => total + (item.attachments?.length || 0), 0);
  const metaChips = document.createElement('span');
  metaChips.className = 'flow-card-chips';

  if (!completed && stage?.status === 'active') {
    const stageAge = formatStageAge(stageEnteredAt(batch, stage, workflow));
    if (stageAge) {
      const age = document.createElement('span');
      age.className = `flow-card-age${stageAge.stale ? ' is-stale' : ''}`;
      age.title = stageAge.title;
      age.append(
        svgIcon('<circle cx="8" cy="8" r="5.8" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.7V8l2.2 1.3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'),
        document.createTextNode(stageAge.text),
      );
      metaChips.append(age);
    }
  }
  if (attachmentCount > 0) {
    const filesChip = document.createElement('span');
    filesChip.className = 'flow-card-files-chip';
    filesChip.title = translateText(`${attachmentCount} ${attachmentCount === 1 ? 'file' : 'files'}`);
    filesChip.append(
      svgIcon('<path d="M11.5 6.8 6.8 11.5a2.1 2.1 0 1 1-3-3l5.3-5.3a1.4 1.4 0 0 1 2 2L5.9 10.4a.7.7 0 0 1-1-1l4.6-4.6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>'),
      document.createTextNode(formatNumber(attachmentCount)),
    );
    metaChips.append(filesChip);
  }
  if (metaChips.childElementCount) identity.append(metaChips);

  const cue = document.createElement('span');
  cue.className = 'flow-card-cue';
  cue.setAttribute('aria-hidden', 'true');
  cue.append(
    document.createTextNode(translateText('Details')),
    svgIcon('<path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>'),
  );
  open.append(identity, cue);

  const actions = node('div', undefined, 'flow-card-actions');
  const hasApprove = Boolean(!completed && stage?.status === 'active' && onApprove && canApprove?.(stage));
  if (hasApprove) {
    const approve = node('button', 'Approve', 'flow-approve');
    approve.type = 'button';
    approve.setAttribute('aria-label', translateText(`Approve ${stage.name} for batch ${batch.address}`));
    approve.addEventListener('click', () => onApprove(batch, stage));
    actions.append(approve);
  }

  if (onOpenBatchHistory) {
    const historyBtn = document.createElement('button');
    historyBtn.type = 'button';
    historyBtn.className = hasApprove ? 'flow-card-icon-btn' : 'flow-card-history-pill';
    historyBtn.setAttribute('aria-label', translateText(`History and files for batch ${batch.address}`));
    historyBtn.title = translateText('Batch history & files');
    historyBtn.append(svgIcon('<circle cx="8" cy="8" r="5.8" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.6V8l2.3 1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>'));
    if (!hasApprove) {
      const label = document.createElement('span');
      label.textContent = translateText('History');
      historyBtn.append(label);
    }
    if (attachmentCount > 0 && hasApprove) {
      const dot = document.createElement('span');
      dot.className = 'flow-card-badge-dot';
      historyBtn.append(dot);
    }
    historyBtn.addEventListener('click', event => { event.stopPropagation(); onOpenBatchHistory(batch); });
    actions.append(historyBtn);
  }

  if (onEdit) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'flow-card-icon-btn';
    edit.setAttribute('aria-label', translateText(`Edit batch ${batch.address}`));
    edit.title = translateText('Edit batch');
    edit.append(svgIcon('<path d="M11.3 2.5a1.5 1.5 0 0 1 2.1 2.1L5.2 12.8l-2.9.8.8-2.9 8.2-8.2Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>'));
    edit.addEventListener('click', event => { event.stopPropagation(); onEdit(batch); });
    actions.append(edit);
  }
  card.append(open);
  if (actions.childElementCount) card.append(actions);
  return card;
}

function column({ columnKey, title, owners = [], isMine = false, batches, stage, workflow, node, onOpenDetails, onOpenBatchHistory, onApprove, canApprove, onEdit, completed = false }) {
  const active = !completed && batches.some(batch => batch.stages.some(item =>
    item.status === 'active' && (item.id === stage?.id || item.name === title)));
  const section = node(
    'section',
    undefined,
    `flow-column${active ? ' flow-column-active' : ''}${isMine ? ' flow-column-mine' : ''}${completed ? ' flow-column-completed' : ''}`,
  );
  section.setAttribute('aria-label', `${title} stage`);

  const heading = node('div', undefined, 'flow-column-heading');
  const headTop = node('div', undefined, 'flow-column-head-top');
  const titleWrap = node('div');
  titleWrap.append(node('h3', title));
  const countBadge = document.createElement('span');
  countBadge.className = 'flow-column-count';
  countBadge.textContent = formatNumber(batches.length);
  headTop.append(titleWrap, countBadge);
  heading.append(headTop);
  if (owners.length || isMine) {
    const ownerRow = document.createElement('div');
    ownerRow.className = 'flow-column-owners';
    if (owners.length) ownerRow.title = `${translateText('Responsible')}: ${owners.join(', ')}`;
    ownerRow.append(svgIcon('<circle cx="8" cy="5.2" r="2.5" stroke="currentColor" stroke-width="1.4"/><path d="M3.2 13.5a4.8 4.8 0 0 1 9.6 0" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>', 'flow-owner-icon'));
    const shown = owners.slice(0, MAX_HEADER_OWNERS);
    for (const owner of shown) {
      const chip = document.createElement('span');
      chip.className = 'flow-column-owner';
      chip.dir = 'auto';
      chip.textContent = owner;
      ownerRow.append(chip);
    }
    if (owners.length > MAX_HEADER_OWNERS) {
      const extra = document.createElement('span');
      extra.className = 'flow-column-owner flow-column-owner-more';
      extra.textContent = translateText(`${owners.length - MAX_HEADER_OWNERS} more`);
      ownerRow.append(extra);
    }
    if (isMine) {
      const mineTag = document.createElement('span');
      mineTag.className = 'flow-column-mine-tag';
      mineTag.textContent = translateText('Assigned to you');
      ownerRow.append(mineTag);
    }
    heading.append(ownerRow);
  }

  const body = document.createElement('div');
  body.className = 'flow-column-body';

  function renderBody() {
    const total = batches.length;
    const previewLimit = completed ? COMPLETED_PREVIEW_LIMIT : COLUMN_PREVIEW_LIMIT;
    const maxVisible = completed ? Math.min(total, COMPLETED_MAX_LIMIT) : total;
    const hasOverflow = maxVisible > previewLimit;
    const expanded = hasOverflow && expandedColumns.has(columnKey);
    section.classList.toggle('flow-column-expanded', expanded);
    section.classList.toggle('flow-column-collapsed', hasOverflow && !expanded);

    const visibleBatches = hasOverflow && !expanded
      ? batches.slice(0, previewLimit)
      : batches.slice(0, maxVisible);
    const expandCount = maxVisible - previewLimit;

    const fragment = document.createDocumentFragment();
    if (expanded && visibleBatches.length > 6) {
      const topCollapse = document.createElement('button');
      topCollapse.type = 'button';
      topCollapse.className = 'flow-column-collapse-top';
      topCollapse.setAttribute('aria-expanded', 'true');
      const label = document.createElement('span');
      label.textContent = translateText(`Show top ${previewLimit}`);
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '▴';
      topCollapse.append(label, arrow);
      topCollapse.addEventListener('click', () => {
        expandedColumns.delete(columnKey);
        renderBody();
      });
      fragment.append(topCollapse);
    }

    const cards = node('div', undefined, 'flow-column-cards');
    if (visibleBatches.length) {
      cards.append(...visibleBatches.map(batch => {
        const batchStage = batch.stages.find(item => item.id === stage?.id || item.name === title) || stage;
        return flowBatchCard({ batch, node, stage: batchStage, workflow, completed, onOpenDetails, onOpenBatchHistory, onApprove, canApprove, onEdit });
      }));
    } else {
      cards.append(node('p', 'No batches', 'flow-empty'));
    }
    fragment.append(cards);

    if (completed && expanded && total > COMPLETED_MAX_LIMIT) {
      const capNote = document.createElement('p');
      capNote.className = 'flow-column-cap-note muted';
      capNote.textContent = translateText(`Showing ${COMPLETED_MAX_LIMIT} most recent of ${total}`);
      fragment.append(capNote);
    }

    if (hasOverflow) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = `flow-column-more${expanded ? ' is-expanded' : ''}`;
      toggle.setAttribute('aria-expanded', String(expanded));

      const label = document.createElement('span');
      label.textContent = expanded
        ? translateText(`Show top ${previewLimit}`)
        : translateText(`Show ${expandCount} more`);

      const chevron = document.createElement('span');
      chevron.className = 'flow-more-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = expanded ? '▴' : '▾';

      toggle.append(label, chevron);
      toggle.addEventListener('click', () => {
        if (expanded) expandedColumns.delete(columnKey);
        else expandedColumns.add(columnKey);
        renderBody();
      });
      fragment.append(toggle);
    }

    body.replaceChildren(fragment);
  }

  renderBody();
  section.append(heading, body);
  return section;
}

function deviceLane({ device, workflow, batches, currentUserId, mineOnly, node, onOpenDetails, onOpenBatchHistory, onApprove, canApprove, onEdit, onAddBatch }) {
  const stageEntries = workflow.stages
    .map(stage => {
      const inStage = batches.filter(batch => batch.status !== 'completed' && batch.stages.some(item =>
        item.status === 'active' && (item.id === stage.id || item.name === stage.name)));
      const representative = batches.flatMap(batch => batch.stages).find(item =>
        item.name === stage.name && ['active', 'waiting', 'approved'].includes(item.status));
      const isMine = isStageOwnedBy(stage, currentUserId);
      return { stage, inStage, representative, isMine };
    })
    .filter(entry => !mineOnly || entry.isMine);

  if (mineOnly && !stageEntries.length) return null;

  const lane = node('section', undefined, 'flow-lane');
  lane.setAttribute('aria-label', `Device ${device.name}`);
  const heading = node('div', undefined, 'flow-lane-heading');
  const title = node('div');
  title.append(node('h2', device.name));
  const actions = node('div', undefined, 'flow-lane-actions');
  if (onAddBatch) {
    const add = node('button', '+', 'flow-lane-add');
    add.type = 'button';
    add.setAttribute('aria-label', translateText(`Add a batch to device ${device.name}`));
    add.title = translateText('Add batch');
    add.addEventListener('click', () => onAddBatch(device));
    actions.append(add);
  }
  const visibleCount = mineOnly
    ? stageEntries.reduce((total, entry) => total + entry.inStage.length, 0)
    : batches.length;
  heading.append(title, node('span', `${visibleCount} ${visibleCount === 1 ? 'batch' : 'batches'}`, 'muted'));
  if (actions.childElementCount) heading.append(actions);

  const board = node('div', undefined, 'flow-lane-board');
  const columns = stageEntries.map(({ stage, inStage, representative, isMine }) => column({
    columnKey: `${device.id}:${workflow.id}:stage:${stage.id}`,
    title: stage.name,
    owners: stageOwnerNames(stage),
    isMine,
    batches: inStage,
    stage: representative || { status: 'waiting' },
    workflow,
    node,
    onOpenDetails,
    onOpenBatchHistory,
    onApprove,
    canApprove,
    onEdit,
  }));

  if (!mineOnly) {
    const completedBatches = batches
      .filter(batch => batch.status === 'completed')
      .sort((a, b) => (latestApprovalTimestamp(b) - latestApprovalTimestamp(a)) || (b.id - a.id));

    columns.push(column({
      columnKey: `${device.id}:${workflow.id}:completed`,
      title: 'Completed',
      batches: completedBatches,
      stage: { name: 'Completed', status: 'approved' },
      workflow,
      node,
      onOpenDetails,
      onOpenBatchHistory,
      onApprove,
      onEdit,
      completed: true,
    }));
  }
  board.append(...columns);
  lane.append(heading, board);
  return lane;
}

export function renderFlowBoard({ root, summary, devices, workflows, batches, deviceId, currentUserId, mineOnly = false, onResetMine, node, onOpenDetails, onOpenBatchHistory, onApprove, canApprove, onEdit, onAddBatch }) {
  const filtered = batches.filter(batch => !deviceId || batch.device.id === deviceId);
  const visibleDevices = devices.filter(device => !deviceId || device.id === deviceId);
  const lanes = [];
  let myActiveCount = 0;
  for (const device of visibleDevices) {
    const deviceBatches = filtered.filter(batch => batch.device.id === device.id);
    const workflowIds = [...new Set(deviceBatches.map(batch => batch.workflow_id))];
    const ids = workflowIds.length ? workflowIds : device.workflow_id ? [device.workflow_id] : [];
    for (const workflowId of ids) {
      const workflow = workflows.find(item => item.id === workflowId);
      if (!workflow) continue;
      const laneBatches = deviceBatches.filter(batch => batch.workflow_id === workflow.id);
      for (const stage of workflow.stages) {
        if (!isStageOwnedBy(stage, currentUserId)) continue;
        myActiveCount += laneBatches.filter(batch => batch.status !== 'completed' && batch.stages.some(item =>
          item.status === 'active' && (item.id === stage.id || item.name === stage.name))).length;
      }
      const lane = deviceLane({
        device,
        workflow,
        batches: laneBatches,
        currentUserId,
        mineOnly,
        node,
        onOpenDetails,
        onOpenBatchHistory,
        onApprove,
        canApprove,
        onEdit,
        onAddBatch,
      });
      if (lane) lanes.push(lane);
    }
  }
  root.replaceChildren(...lanes);
  if (!lanes.length) {
    const empty = node('div', undefined, 'flow-empty-state');
    if (mineOnly) {
      empty.append(
        node('h2', 'No stages assigned to you'),
        node('p', 'No stages assigned to you match the selected filter.', 'muted'),
      );
      if (onResetMine) {
        const reset = node('button', 'Show all stages', 'quiet');
        reset.type = 'button';
        reset.addEventListener('click', onResetMine);
        empty.append(reset);
      }
    } else {
      empty.append(node('h2', 'No devices yet'), node('p', 'Register a device and assign a workflow to see its live flow.', 'muted'));
    }
    root.append(empty);
  }
  const activeCount = filtered.filter(batch => batch.status === 'in_progress').length;
  summary.textContent = translateText(`${filtered.length} ${filtered.length === 1 ? 'batch' : 'batches'} · ${activeCount} in progress`);
  return { myActiveCount };
}
