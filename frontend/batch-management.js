export function createBatchManager({ byId, choices, state, api, notice, onWrite, refresh }) {
  function actionDialog(action, submitAction) {
    const dialog = byId(`${action}-batch-dialog`);
    const form = byId(`${action}-batch-form`);
    const cancel = byId(`cancel-${action}-batch`);
    const submit = form.querySelector('[type="submit"]');
    const output = byId(`${action}-batch-error`);
    let target;

    function showError(message = '') {
      output.textContent = message;
      output.hidden = !message;
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!target || submit.disabled) return;
      const batch = target;
      const fields = new FormData(form);
      submit.disabled = cancel.disabled = true;
      showError();
      try {
        const result = await submitAction(batch, fields);
        if (!dialog.open || target !== batch) return;
        dialog.close();
        onWrite(action, batch.id, result);
      } catch (error) {
        if (dialog.open && target === batch) {
          showError(error.message);
          if (error.status === 404 || error.status === 409) await refresh().catch(() => {});
        }
      } finally {
        submit.disabled = cancel.disabled = false;
      }
    });

    cancel.addEventListener('click', () => dialog.close());
    byId(`close-${action}-batch`)?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => {
      if (submit.disabled) event.preventDefault();
    });
    return {
      form,
      open(batch) { target = batch; showError(); dialog.showModal(); },
      getTarget() { return target; },
      reset() { target = null; dialog.close(); },
    };
  }

  const edit = actionDialog('edit', (batch, fields) => {
    const payload = {
      address: fields.get('address'),
      quantity: Number(fields.get('quantity')),
      device_id: edit.form.elements.device_id.disabled ? batch.device.id : Number(fields.get('device_id')),
      revision: batch.revision,
    };
    return api(`batches/${batch.id}`, 'PUT', payload);
  });
  const remove = actionDialog('delete', batch => api(`batches/${batch.id}`, 'DELETE'));
  byId('delete-from-edit-batch').addEventListener('click', () => {
    const batch = edit.getTarget();
    if (!batch) return;
    byId('edit-batch-dialog').close();
    byId('delete-batch-address').textContent = batch.address;
    remove.open(batch);
  });

  function openEdit(batch) {
    const fields = edit.form.elements;
    fields.address.value = batch.address;
    fields.quantity.value = batch.quantity;
    const devices = state.devices.some(device => device.id === batch.device.id) ? state.devices : [...state.devices, batch.device];
    choices(fields.device_id, devices.map(device => ({ id: device.id, label: device.name })), 'Select a device');
    fields.device_id.value = String(batch.device.id);
    const isLocked = batch.status === 'completed' || Boolean(batch.history && batch.history.length);
    fields.device_id.disabled = isLocked;
    byId('edit-batch-device-lock-hint').hidden = !isLocked;
    edit.open(batch);
  }

  return {
    openEdit,
    openDelete(batch) {
      byId('delete-batch-address').textContent = batch.address;
      remove.open(batch);
    },
    reset() {
      edit.form.elements.device_id.disabled = false;
      byId('edit-batch-device-lock-hint').hidden = true;
      edit.reset();
      remove.reset();
    },
  };
}
