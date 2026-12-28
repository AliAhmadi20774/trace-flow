import { locale, translateText } from './i18n.js?v=93';

const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

const CATEGORY_LABELS = {
  suggestion: 'Suggestion',
  bug: 'Bug report',
  comment: 'Comment',
};

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function createFeedbackManager({ byId, node, api, notice, isManager }) {
  const dialog = byId('feedback-dialog');
  const form = byId('feedback-form');
  const openBtn = byId('open-feedback');
  const messageInput = byId('feedback-message');
  const fileInput = byId('feedback-attachments');
  const selectedFilesList = byId('feedback-selected-files');
  const errorBox = byId('feedback-error');
  const submitBtn = byId('submit-feedback');
  const listTitle = byId('feedback-list-title');
  const listEl = byId('feedback-list');

  let selectedFiles = [];
  let lastData = { items: [], is_manager: false };

  function renderSelectedFiles() {
    if (!selectedFiles.length) {
      selectedFilesList.hidden = true;
      selectedFilesList.replaceChildren();
      return;
    }
    selectedFilesList.hidden = false;
    selectedFilesList.replaceChildren(...selectedFiles.map((file, index) => {
      const li = document.createElement('li');
      li.className = 'feedback-selected-file-pill';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'feedback-selected-file-name';
      nameSpan.dir = 'auto';
      nameSpan.textContent = file.name;
      const sizeSpan = node('span', formatFileSize(file.size), 'muted feedback-file-size');
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'feedback-remove-file';
      removeBtn.setAttribute('aria-label', `${translateText('Remove file')}: ${file.name}`);
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => {
        selectedFiles = selectedFiles.filter((_, idx) => idx !== index);
        renderSelectedFiles();
      });
      li.append(nameSpan, sizeSpan, removeBtn);
      return li;
    }));
  }

  function renderItem(item) {
    const card = document.createElement('li');
    card.className = 'feedback-card';
    card.dataset.feedbackId = String(item.id);

    const head = document.createElement('div');
    head.className = 'feedback-card-head';

    const badges = document.createElement('div');
    badges.className = 'feedback-card-badges';
    badges.append(
      node('span', CATEGORY_LABELS[item.category] || item.category, `feedback-cat-pill is-${item.category}`),
    );

    const meta = document.createElement('div');
    meta.className = 'feedback-card-meta';
    const dateFmt = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    meta.append(
      node('strong', item.author_name, 'feedback-author'),
      node('time', dateFmt.format(new Date(item.created_at)), 'muted feedback-time'),
    );
    if (item.can_delete) {
      const del = node('button', 'Delete', 'quiet feedback-delete-btn');
      del.type = 'button';
      del.addEventListener('click', async () => {
        del.disabled = true;
        try {
          await api(`feedback/${item.id}`, 'DELETE');
          await load();
          notice('Feedback removed.');
        } catch (error) {
          notice(error.message, true);
          del.disabled = false;
        }
      });
      meta.append(del);
    }

    head.append(badges, meta);
    const body = document.createElement('p');
    body.className = 'feedback-card-message';
    body.dir = 'auto';
    body.textContent = item.message;

    card.append(head, body);

    if ((item.attachments || []).length) {
      const filesList = document.createElement('ul');
      filesList.className = 'feedback-card-files';
      for (const att of item.attachments) {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.href = att.url;
        link.target = '_blank';
        link.rel = 'noopener';
        link.dir = 'auto';
        link.textContent = att.name;
        li.append(link);
        const sz = formatFileSize(att.size);
        if (sz) li.append(node('span', sz, 'muted feedback-file-size'));
        filesList.append(li);
      }
      card.append(filesList);
    }

    return card;
  }

  function renderList() {
    listTitle.textContent = translateText(isManager() ? 'Team feedback inbox' : 'My submitted feedback');
    if (!lastData.items.length) {
      listEl.replaceChildren(node('li', 'No feedback submitted yet.', 'muted feedback-empty'));
      return;
    }
    listEl.replaceChildren(...lastData.items.map(renderItem));
  }

  async function load() {
    const data = await api('feedback');
    lastData = data;
    if (dialog.open) renderList();
  }

  async function open() {
    errorBox.hidden = true;
    dialog.showModal();
    renderList();
    renderSelectedFiles();
    messageInput.focus();
    try {
      await load();
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    }
  }

  function close() {
    if (dialog.open) dialog.close();
  }

  function reset() {
    close();
    selectedFiles = [];
    lastData = { items: [], is_manager: false };
    form.reset();
    renderSelectedFiles();
    errorBox.hidden = true;
  }

  openBtn?.addEventListener('click', open);
  byId('close-feedback-x')?.addEventListener('click', close);
  byId('close-feedback')?.addEventListener('click', close);

  fileInput?.addEventListener('change', () => {
    const added = Array.from(fileInput.files || []);
    fileInput.value = '';
    if (!added.length) return;
    errorBox.hidden = true;
    if (selectedFiles.length + added.length > MAX_FILES) {
      errorBox.textContent = translateText('Attach at most 5 files.');
      errorBox.hidden = false;
      return;
    }
    if (added.some(file => file.size < 1 || file.size > MAX_FILE_BYTES)) {
      errorBox.textContent = translateText('Each attachment must be nonempty and no larger than 20 MB.');
      errorBox.hidden = false;
      return;
    }
    selectedFiles = [...selectedFiles, ...added];
    renderSelectedFiles();
  });

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const category = form.elements.category.value || 'suggestion';
    const message = messageInput.value;
    errorBox.hidden = true;
    submitBtn.disabled = true;
    try {
      let body;
      if (selectedFiles.length) {
        const fd = new FormData();
        fd.append('category', category);
        fd.append('message', message);
        for (const file of selectedFiles) fd.append('attachments', file);
        body = fd;
      } else {
        body = { category, message };
      }
      await api('feedback', 'POST', body);
      form.reset();
      selectedFiles = [];
      renderSelectedFiles();
      await load();
      notice('Feedback sent. Thank you!');
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  return { open, close, reset, load };
}
