import { locale } from './i18n.js';

const statuses = { active: 'Active', waiting: 'Waiting', approved: 'Approved', skipped: 'Not required' };
const displayDate = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : undefined, { dateStyle: 'medium', timeStyle: 'short' });

function formatBatchTitle(batch) {
  const quantity = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US').format(batch.quantity);
  return `${quantity} ${locale === 'fa' ? 'عدد' : 'units'} · ${batch.device.name}`;
}

function formatBatchDate(batch) {
  if (!batch.created_at) return '';
  return new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : undefined, { dateStyle: 'medium' }).format(new Date(batch.created_at));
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

export function renderBatchCard({ batch, node, openApproval, batchManager }) {
  const article = node('article', undefined, 'batch-card');
  const heading = node('div', undefined, 'batch-heading');
  const labels = node('div');
  const title = node('h3', undefined, 'batch-address');
  title.append(batchTitleNode(batch));
  title.id = `batch-details-${batch.id}`;
  title.tabIndex = -1;
  labels.append(title, node('p', formatBatchDate(batch), 'muted'));
  try {
    const url = new URL(batch.address);
    if (['http:', 'https:'].includes(url.protocol)) {
      const link = node('a', 'Open address', 'batch-address-link');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      labels.append(link);
    }
  } catch {
    // Internal references are shown as text and are never fetched by Trace Flow.
  }
  const complete = batch.status === 'completed';
  const actions = node('div', undefined, 'batch-actions');
  const addAction = (label, classes, handler) => {
    const button = node('button', label, classes);
    button.type = 'button';
    button.addEventListener('click', () => handler(batch, button));
    actions.append(button);
  };
  actions.append(node('span', complete ? 'Completed' : 'In progress', complete ? 'pill complete' : 'pill'));
  addAction('Edit batch', 'quiet', batchManager.openEdit);
  heading.append(labels, actions);

  const progress = node('p', undefined, 'batch-progress muted');
  const approved = batch.stages.filter(stage => stage.status === 'approved').length;
  const active = batch.stages.filter(stage => stage.status === 'active').map(stage => stage.name);
  const required = batch.stages.filter(stage => stage.status !== 'skipped').length;
  progress.append(node('strong', `${approved} / ${required} approved`));
  if (active.length && !batch.deleted_at) progress.append(node('span', `Active: ${active.join(', ')}`, 'current-stages'));

  const facts = node('dl', undefined, 'batch-facts');
  for (const [key, value] of [
    ['Device', batch.device.name], ['Quantity', `${batch.quantity} units`],
  ]) {
    const fact = node('div');
    fact.append(node('dt', key), node('dd', value));
    facts.append(fact);
  }

  const body = node('div', undefined, 'batch-detail-grid');
  const current = node('section');
  current.append(node('h4', 'Workflow stages'));
  const stages = node('ol', undefined, 'approval-stages');
  for (const stage of batch.stages) {
    const row = node('li', undefined, 'stage-line');
    const label = node('div');
    label.append(node('strong', stage.name), node('p', `Responsible: ${stage.responsible}`, 'muted'));
    const controls = node('div', undefined, 'stage-controls');
    const paused = batch.deleted_at && stage.status === 'active';
    controls.append(node('span', paused ? 'Paused' : statuses[stage.status], paused ? 'pill' : `pill ${stage.status}`));
    if (stage.status === 'active' && !batch.deleted_at) {
      const action = node('button', 'Approve', 'quiet approve-action');
      action.type = 'button';
      action.setAttribute('aria-label', `Approve ${stage.name}`);
      action.addEventListener('click', () => openApproval(batch, stage));
      controls.append(action);
    }
    row.append(label, controls);
    stages.append(row);
  }
  current.append(stages);

  const history = node('section', undefined, 'batch-history');
  history.append(node('h4', 'Approval history'));
  if (batch.history.length) {
    const timeline = node('ol');
    for (const event of batch.history) {
      const item = node('li', undefined, 'approval-event');
      const when = node('time', displayDate.format(new Date(event.approved_at)));
      when.dateTime = event.approved_at;
      const account = event.approved_by_username;
      const person = account && account !== event.approved_by ? `${event.approved_by} (${account})` : event.approved_by;
      const metadata = node('p', `Approved by ${person} · `, 'muted');
      metadata.append(when);
      item.append(node('strong', event.stage), metadata);
      if (event.note) item.append(node('p', event.note, 'approval-note'));
      if (event.attachments?.length) {
        const files = node('ul', undefined, 'attachment-links');
        for (const file of event.attachments) {
          const attachment = node('li');
          const link = node('a', file.name);
          link.href = file.url;
          link.download = file.name;
          attachment.append(link);
          files.append(attachment);
        }
        item.append(files);
      }
      timeline.append(item);
    }
    history.append(timeline);
  } else {
    history.append(node('p', 'No approvals recorded yet.', 'muted'));
  }
  body.append(current, history);
  article.append(heading, facts, progress, body);
  return article;
}
