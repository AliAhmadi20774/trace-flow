import { formatStageAge, stageEnteredAt } from './flow-board.js?v=70';
import { locale, translateText } from './i18n.js?v=80';

const EYE_OPEN = '<path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8s-2.4 4.5-6.5 4.5S1.5 8 1.5 8Z" stroke="currentColor" stroke-width="1.35"/><circle cx="8" cy="8" r="1.9" stroke="currentColor" stroke-width="1.35"/>';
const EYE_OFF = '<path d="M2 2l12 12M6.4 3.8A6.8 6.8 0 0 1 8 3.5c4.1 0 6.5 4.5 6.5 4.5a11.7 11.7 0 0 1-2.1 2.7M4.1 5.4A11.4 11.4 0 0 0 1.5 8s2.4 4.5 6.5 4.5c1 0 1.9-.2 2.7-.6" stroke="currentColor" stroke-width="1.35" stroke-linecap="round"/>';

function setPasswordToggle(button, input, visible) {
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-pressed', String(visible));
  button.setAttribute('aria-label', translateText(visible ? 'Hide password' : 'Show password'));
  button.innerHTML = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">${visible ? EYE_OFF : EYE_OPEN}</svg>`;
}

function accountAvatarIcon(isManager) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'account-avatar-icon');
  if (isManager) {
    svg.innerHTML = '<path d="M12 3.2 19 6v5.2c0 4.3-2.9 7.9-7 9.6-4.1-1.7-7-5.3-7-9.6V6l7-2.8Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="m9.4 11.9 1.8 1.8 3.6-3.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
  } else {
    svg.innerHTML = '<circle cx="12" cy="8.3" r="3.4" stroke="currentColor" stroke-width="1.8"/><path d="M5.4 19.6c.8-3.4 3.4-5.2 6.6-5.2s5.8 1.8 6.6 5.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
  }
  return svg;
}

function normalizeUserSearch(value) {
  return String(value || '')
    .trim()
    .toLocaleLowerCase()
    .replace(/[۰-۹]/g, ch => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch)))
    .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)));
}

function formatDurationShort(ms) {
  if (ms == null || Number.isNaN(ms)) return '—';
  const totalHours = Math.floor(Math.max(0, ms) / 3_600_000);
  const totalDays = Math.floor(Math.max(0, ms) / 86_400_000);
  if (totalHours < 1) return translateText('Less than 1 hour');
  if (totalDays < 1) return translateText(`${totalHours} ${totalHours === 1 ? 'hour' : 'hours'}`);
  return translateText(`${totalDays} ${totalDays === 1 ? 'day' : 'days'}`);
}

function buildUserScorecard(account, workflows, batches) {
  const userId = Number(account.id);
  const workflowMap = new Map(workflows.map(wf => [wf.id, wf]));
  const assignedStages = [];
  for (const wf of workflows) {
    for (const stage of wf.stages || []) {
      const ids = stage.responsible_ids || (stage.responsible_id ? [stage.responsible_id] : []);
      if (ids.some(id => Number(id) === userId)) {
        assignedStages.push({ workflowName: wf.name, stageName: stage.name, stageId: stage.id });
      }
    }
  }

  const pendingItems = [];
  const approvals = [];
  let totalResponseMs = 0;
  let responseCount = 0;

  for (const batch of batches) {
    const workflow = workflowMap.get(batch.workflow_id) || workflowMap.get(batch.device?.workflow_id);
    if (batch.status !== 'completed') {
      for (const stage of batch.stages || []) {
        if (stage.status === 'active' && (stage.responsible_ids || []).some(id => Number(id) === userId)) {
          const enteredAt = stageEnteredAt(batch, stage, workflow);
          const age = formatStageAge(enteredAt);
          pendingItems.push({
            batch,
            stage,
            enteredMs: enteredAt ? Date.parse(enteredAt) : 0,
            age,
          });
        }
      }
    }
    for (const event of batch.history || []) {
      if (event.approved_by_username !== account.username) continue;
      const enteredAt = stageEnteredAt(batch, { id: event.stage_id, name: event.stage }, workflow);
      const enteredMs = enteredAt ? Date.parse(enteredAt) : NaN;
      const approvedMs = event.approved_at ? Date.parse(event.approved_at) : NaN;
      let waitMs = null;
      if (!Number.isNaN(enteredMs) && !Number.isNaN(approvedMs) && approvedMs >= enteredMs) {
        waitMs = approvedMs - enteredMs;
        totalResponseMs += waitMs;
        responseCount += 1;
      }
      approvals.push({
        batch,
        event,
        approvedMs: Number.isNaN(approvedMs) ? 0 : approvedMs,
        waitMs,
      });
    }
  }

  pendingItems.sort((a, b) => (a.enteredMs || 0) - (b.enteredMs || 0));
  approvals.sort((a, b) => b.approvedMs - a.approvedMs);
  return {
    assignedStages,
    pendingItems,
    approvals,
    avgResponseMs: responseCount ? totalResponseMs / responseCount : null,
    latestApprovalAt: approvals[0]?.event?.approved_at || '',
  };
}

export function createUserManager({ byId, node, api, notice, onUpdated, getWorkflows, getBatches, getCurrentUserId }) {
  const list = byId('account-list');
  const dialog = byId('user-dialog');
  const form = byId('user-form');
  const cancel = byId('cancel-user');
  const submit = byId('save-user');
  const searchInput = byId('account-search');
  const roleFilter = byId('account-role-filter');
  const statusFilter = byId('account-status-filter');
  const countPill = byId('account-count');
  let cachedAccounts = [];
  let current = null;
  let requestId = 0;

  for (const button of document.querySelectorAll('.password-toggle')) {
    const input = byId(button.dataset.passwordTarget);
    if (!input) continue;
    setPasswordToggle(button, input, false);
    button.addEventListener('click', () => {
      setPasswordToggle(button, input, input.type === 'password');
      input.focus();
    });
  }

  function resetPasswordFields(root) {
    for (const button of root.querySelectorAll('.password-toggle')) {
      const input = byId(button.dataset.passwordTarget);
      if (input) setPasswordToggle(button, input, false);
    }
  }

  function showError(message = '') {
    const output = byId('user-error');
    output.textContent = message;
    output.hidden = !message;
  }

  const scorecardDialog = byId('user-scorecard-dialog');
  function openScorecard(account, cardData) {
    const numFmt = new Intl.NumberFormat(locale === 'fa' ? 'fa-IR' : 'en-US');
    const dateFmt = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR-u-ca-persian' : undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const qtyLabel = quantity => `${numFmt.format(quantity)} ${locale === 'fa' ? 'عدد' : 'units'}`;

    byId('scorecard-title').textContent = account.username;
    byId('scorecard-badges').replaceChildren(
      node('span', account.is_active ? 'Active' : 'Inactive', account.is_active ? 'pill active' : 'pill inactive'),
      node('span', account.is_manager ? 'Administrator' : 'Operator', `account-role-pill${account.is_manager ? ' is-manager' : ''}`),
    );

    const kpis = [
      { label: 'Approvals recorded', value: numFmt.format(cardData.approvals.length), tone: '' },
      { label: 'Pending now', value: numFmt.format(cardData.pendingItems.length), tone: cardData.pendingItems.length ? ' is-warn' : '' },
      { label: 'Avg response time', value: formatDurationShort(cardData.avgResponseMs), tone: '' },
      { label: 'Last activity', value: cardData.latestApprovalAt ? dateFmt.format(new Date(cardData.latestApprovalAt)) : translateText('No approvals recorded yet.'), tone: ' is-text' },
    ];
    byId('scorecard-kpis').replaceChildren(...kpis.map(item => {
      const box = document.createElement('div');
      box.className = `scorecard-kpi${item.tone}`;
      box.append(node('span', item.label, 'muted'), node('strong', item.value));
      return box;
    }));

    const pendingRoot = byId('scorecard-pending');
    if (!cardData.pendingItems.length) {
      pendingRoot.replaceChildren(node('p', 'No stages waiting for this user right now.', 'muted scorecard-empty'));
    } else {
      const ul = document.createElement('ul');
      ul.className = 'scorecard-list';
      for (const item of cardData.pendingItems) {
        const li = document.createElement('li');
        li.className = 'scorecard-item';
        const main = document.createElement('div');
        main.append(
          node('strong', item.stage.name),
          node('span', `${item.batch.device.name} · ${qtyLabel(item.batch.quantity)}`, 'muted'),
        );
        li.append(main);
        if (item.age) {
          const badge = document.createElement('span');
          badge.className = `matrix-wait-age${item.age.stale ? ' is-stale' : ''}`;
          badge.textContent = item.age.waitText;
          li.append(badge);
        }
        ul.append(li);
      }
      pendingRoot.replaceChildren(ul);
    }

    const recentRoot = byId('scorecard-recent');
    if (!cardData.approvals.length) {
      recentRoot.replaceChildren(node('p', 'No approvals recorded yet.', 'muted scorecard-empty'));
    } else {
      const ul = document.createElement('ul');
      ul.className = 'scorecard-list';
      for (const item of cardData.approvals.slice(0, 8)) {
        const li = document.createElement('li');
        li.className = 'scorecard-item';
        const main = document.createElement('div');
        main.append(
          node('strong', item.event.stage),
          node('span', `${item.batch.device.name} · ${qtyLabel(item.batch.quantity)}`, 'muted'),
        );
        const side = document.createElement('div');
        side.className = 'scorecard-item-side';
        side.append(node('span', dateFmt.format(new Date(item.event.approved_at)), 'muted'));
        if (item.waitMs != null) {
          const speed = document.createElement('span');
          speed.className = 'account-metric-pill';
          speed.textContent = formatDurationShort(item.waitMs);
          side.append(speed);
        }
        li.append(main, side);
        ul.append(li);
      }
      recentRoot.replaceChildren(ul);
    }

    const stagesRoot = byId('scorecard-stages');
    if (!cardData.assignedStages.length) {
      stagesRoot.replaceChildren(node('p', 'No assigned stages', 'muted scorecard-empty'));
    } else {
      const wrap = document.createElement('div');
      wrap.className = 'scorecard-stage-pills';
      for (const item of cardData.assignedStages) {
        const chip = document.createElement('span');
        chip.className = 'device-workflow-pill';
        chip.append(node('span', `${item.workflowName}:`, 'muted'), document.createTextNode(' '), node('strong', item.stageName));
        wrap.append(chip);
      }
      stagesRoot.replaceChildren(wrap);
    }

    scorecardDialog.showModal();
  }

  function render(accounts = cachedAccounts) {
    cachedAccounts = accounts;
    const term = normalizeUserSearch(searchInput.value);
    const roleValue = roleFilter?.value || '';
    const statusValue = statusFilter.value;
    const visible = cachedAccounts.filter(account =>
      (!term || normalizeUserSearch(account.username).includes(term))
      && (!roleValue || (roleValue === 'manager' ? account.is_manager : !account.is_manager))
      && (!statusValue || (statusValue === 'active' ? account.is_active : !account.is_active)),
    );
    const activeTotal = cachedAccounts.filter(account => account.is_active).length;
    countPill.textContent = translateText(
      term || roleValue || statusValue
        ? `${visible.length} of ${cachedAccounts.length} accounts`
        : `${cachedAccounts.length} ${cachedAccounts.length === 1 ? 'account' : 'accounts'} · ${activeTotal} active`,
    );

    const workflows = getWorkflows?.() || [];
    const batches = getBatches?.() || [];
    const meId = Number(getCurrentUserId?.() || 0);

    list.replaceChildren(...visible.map(account => {
      const isSelf = meId > 0 && Number(account.id) === meId;
      const cardData = buildUserScorecard(account, workflows, batches);
      const stages = cardData.assignedStages.length;
      const approvedCount = cardData.approvals.length;
      const pendingCount = cardData.pendingItems.length;
      const row = node('li', undefined, `account-row${isSelf ? ' is-self' : ''}${account.is_manager ? ' is-manager-row' : ''}${account.is_active ? '' : ' is-inactive'}`);

      const identity = node('div', undefined, 'account-identity');
      const avatar = document.createElement('span');
      avatar.className = `account-avatar${account.is_manager ? ' is-manager' : ''}`;
      avatar.setAttribute('aria-hidden', 'true');
      avatar.append(accountAvatarIcon(account.is_manager));

      const idBody = node('div', undefined, 'account-identity-body');
      const nameLine = node('div', undefined, 'account-name-line');
      const uname = document.createElement('strong');
      uname.dir = 'auto';
      uname.textContent = account.username;
      nameLine.append(uname);
      if (isSelf) nameLine.append(node('span', 'You', 'account-self-tag'));

      const metrics = node('div', undefined, 'account-metrics');
      metrics.append(
        node('span', stages ? `${stages} ${stages === 1 ? 'stage' : 'stages'}` : 'No stages', 'account-metric-pill'),
        node('span', approvedCount ? `${approvedCount} ${approvedCount === 1 ? 'approval' : 'approvals'}` : 'No approvals', `account-metric-pill${approvedCount ? ' is-good' : ''}`),
      );
      if (pendingCount > 0) {
        metrics.append(node('span', `${pendingCount} pending`, 'account-metric-pill is-pending'));
      }
      idBody.append(nameLine, metrics);
      identity.append(avatar, idBody);

      const badges = node('div', undefined, 'account-badges');
      badges.append(
        node('span', account.is_active ? 'Active' : 'Inactive', account.is_active ? 'pill active' : 'pill inactive'),
        node('span', account.is_manager ? 'Administrator' : 'Operator', `account-role-pill${account.is_manager ? ' is-manager' : ''}`),
      );

      const actions = node('div', undefined, 'account-actions');
      const scorecard = node('button', 'Scorecard', 'quiet account-edit-btn account-scorecard-btn');
      scorecard.type = 'button';
      scorecard.setAttribute('aria-label', translateText(`Scorecard for ${account.username}`));
      scorecard.addEventListener('click', () => openScorecard(account, cardData));
      actions.append(scorecard);

      if (!isSelf) {
        const edit = node('button', 'Edit', 'quiet account-edit-btn');
        edit.type = 'button';
        edit.setAttribute('aria-label', translateText(`Edit user ${account.username}`));
        edit.addEventListener('click', () => open(account));
        actions.append(edit);

        if (!account.is_manager) {
          const remove = node('button', 'Delete', 'danger-quiet account-edit-btn');
          remove.type = 'button';
          remove.setAttribute('aria-label', translateText(`Delete user ${account.username}`));
          if (stages > 0 || approvedCount > 0) {
            remove.disabled = true;
            remove.title = translateText('Users with workflow stages or approval history cannot be deleted.');
          } else {
            remove.addEventListener('click', () => openDelete(account));
          }
          actions.append(remove);
        }
      }
      row.append(identity, badges, actions);
      return row;
    }));

    const status = byId('account-list-status');
    status.hidden = Boolean(visible.length);
    status.textContent = visible.length
      ? ''
      : translateText(cachedAccounts.length ? 'No matching accounts.' : 'No accounts yet.');
  }

  async function load() {
    const id = ++requestId;
    const status = byId('account-list-status');
    status.hidden = false;
    status.textContent = translateText('Loading accounts…');
    try {
      const result = await api('user-management');
      if (id === requestId) render(result.users);
    } catch (error) {
      if (id === requestId) status.textContent = error.message;
    }
  }

  function open(account) {
    current = account;
    form.reset();
    resetPasswordFields(dialog);
    showError();
    const isEdit = Boolean(account);
    byId('user-dialog-title').textContent = translateText(isEdit ? 'Edit user' : 'Add user');
    byId('user-password-label').textContent = translateText(isEdit ? 'New password (optional)' : 'Password');
    byId('user-active-field').hidden = !isEdit;
    byId('user-login-hint').hidden = isEdit;
    form.elements.username.value = account?.username || '';
    form.elements.username.readOnly = isEdit;
    form.elements.password.required = !isEdit;
    form.elements.is_active.checked = account?.is_active ?? true;
    form.elements.role.value = account?.is_manager ? 'manager' : 'operator';
    submit.textContent = translateText(isEdit ? 'Save changes' : 'Create user');
    dialog.showModal();
    form.elements[isEdit ? 'password' : 'username'].focus();
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const target = current;
    submit.disabled = cancel.disabled = true;
    showError();
    const isManager = form.elements.role.value === 'manager';
    const payload = target
      ? { is_active: form.elements.is_active.checked, is_manager: isManager }
      : { username: form.elements.username.value, is_manager: isManager };
    if (form.elements.password.value) payload.password = form.elements.password.value;
    try {
      await api(target ? `user-management/${target.id}` : 'user-management', target ? 'PATCH' : 'POST', payload);
      dialog.close();
      await load();
      await onUpdated().catch(() => {});
      notice(target ? 'User updated.' : 'User created.');
    } catch (error) {
      if (dialog.open) showError(error.message);
      else notice(error.message, true);
    } finally {
      submit.disabled = cancel.disabled = false;
    }
  });

  searchInput.addEventListener('input', () => render());
  roleFilter?.addEventListener('change', () => render());
  statusFilter.addEventListener('change', () => render());
  byId('add-user').addEventListener('click', () => open(null));
  cancel.addEventListener('click', () => dialog.close());
  byId('close-user').addEventListener('click', () => dialog.close());
  byId('close-scorecard').addEventListener('click', () => scorecardDialog.close());
  byId('cancel-scorecard').addEventListener('click', () => scorecardDialog.close());
  dialog.addEventListener('cancel', event => { if (submit.disabled) event.preventDefault(); });
  dialog.addEventListener('close', () => {
    form.elements.password.value = '';
    resetPasswordFields(dialog);
    current = null;
  });

  const passwordDialog = byId('password-dialog');
  const passwordForm = byId('password-form');
  const passwordCancel = byId('cancel-password');
  const passwordError = byId('password-error');
  byId('open-password').addEventListener('click', () => {
    passwordForm.reset();
    resetPasswordFields(passwordDialog);
    passwordError.hidden = true;
    passwordDialog.showModal();
    passwordForm.elements.current_password.focus();
  });
  passwordCancel.addEventListener('click', () => passwordDialog.close());
  byId('close-password').addEventListener('click', () => passwordDialog.close());
  passwordDialog.addEventListener('cancel', event => { if (passwordCancel.disabled) event.preventDefault(); });
  passwordDialog.addEventListener('close', () => {
    passwordForm.reset();
    resetPasswordFields(passwordDialog);
  });
  passwordForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = passwordForm.querySelector('[type=submit]');
    button.disabled = passwordCancel.disabled = true;
    passwordError.hidden = true;
    try {
      await api('session/password', 'POST', Object.fromEntries(new FormData(passwordForm)));
      passwordDialog.close();
      notice('Your password was updated.');
    } catch (error) {
      if (passwordDialog.open) {
        passwordError.textContent = error.message;
        passwordError.hidden = false;
      } else {
        notice(error.message, true);
      }
    } finally {
      button.disabled = passwordCancel.disabled = false;
    }
  });

  const deleteDialog = byId('delete-user-dialog');
  const deleteForm = byId('delete-user-form');
  const deleteCancel = byId('cancel-delete-user');
  const deleteConfirm = byId('confirm-delete-user');
  const deleteError = byId('delete-user-error');
  let deletingAccount = null;

  function openDelete(account) {
    deletingAccount = account;
    byId('delete-user-name').textContent = account.username;
    deleteError.textContent = '';
    deleteError.hidden = true;
    deleteDialog.showModal();
  }

  deleteCancel.addEventListener('click', () => deleteDialog.close());
  byId('close-delete-user').addEventListener('click', () => deleteDialog.close());
  deleteDialog.addEventListener('cancel', event => { if (deleteConfirm.disabled) event.preventDefault(); });
  deleteDialog.addEventListener('close', () => { deletingAccount = null; });
  deleteForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!deletingAccount) return;
    const target = deletingAccount;
    deleteConfirm.disabled = deleteCancel.disabled = true;
    deleteError.hidden = true;
    try {
      await api(`user-management/${target.id}`, 'DELETE');
      deleteDialog.close();
      await load();
      await onUpdated().catch(() => {});
      notice('User deleted.');
    } catch (error) {
      if (deleteDialog.open) {
        deleteError.textContent = error.message;
        deleteError.hidden = false;
      } else {
        notice(error.message, true);
      }
    } finally {
      deleteConfirm.disabled = deleteCancel.disabled = false;
    }
  });

  function refreshView() {
    if (cachedAccounts.length) render(cachedAccounts);
  }

  function reset() {
    requestId++;
    cachedAccounts = [];
    deletingAccount = null;
    searchInput.value = '';
    if (roleFilter) roleFilter.value = '';
    statusFilter.value = '';
    countPill.textContent = '';
    if (dialog.open) dialog.close();
    if (passwordDialog.open) passwordDialog.close();
    if (deleteDialog.open) deleteDialog.close();
    if (scorecardDialog.open) scorecardDialog.close();
    list.replaceChildren();
  }

  return { load, refreshView, reset };
}
