# 2.2 Batches, approvals, and history

[Contents](../README.md) · [Previous: Workflows and devices](01-workflows-and-devices.md) · [Next: Accounts and permissions](03-accounts-and-permissions.md)

## Registering a batch

Use **Batches → New batch** or **Live flow → New batch**. The form has three values:

- `Batch address`: a link or internal reference code, up to 512 characters;
- `Quantity`: a positive integer;
- `Device`: the destination device.

Addresses may be duplicated. Use `batch.id`, not address alone, for definitive identification.

The batch workflow is determined when the batch is registered. The user interface does not provide a separate workflow selection for a batch; the device determines the route. If the device has no default workflow, the batch cannot be registered through the regular form, and the API must receive an explicit valid workflow as well.

## Operational views

### Batch matrix

In **Batch matrix**, first select a device. Each row is a batch on that device, and each column is a stage in its route. Cells show these statuses:

- `active`: ready for approval;
- `waiting`: waiting for a prerequisite;
- `approved`: already approved;
- `skipped`: not required for the remaining route.

Clicking an active cell or using the keyboard opens the approval dialog. An approved cell shows read-only details. A waiting cell has no action.

### Overview

This is a summary view of all devices and is suitable for searching and filtering by status and device. In the current version, table actions include batch history and manager editing; there is no standalone `View stages` action or row expansion. Incompatible stages from different devices are not merged into the shared table; stage details are available from history or other views.

### Live flow

Batches are displayed in device lanes, and cards show the current stage and status. A batch with multiple parallel active stages may appear in several columns. This view does not use live push; click **Refresh** to load new data.

## Approving a stage

Only one of these can approve a stage:

- A user in `responsible_users` for that stage;
- A manager (`is_staff` or `is_superuser`).

The backend enforces this rule independently of the user interface. A non-responsible expert must receive `403` even when sending a manually constructed request.

In the approval dialog:

- `note` is optional and can contain at most 2,000 characters;
- At most 5 files can be attached;
- Each file must be non-empty and at most 20 MiB;
- The entire request is limited to 102 MiB.

For an approval, `approved_by` and `approver_name` are taken from the actual user who submitted the request. `responsible_name` is the name of the primary responsible user stored on the stage. The server records the time using the active timezone.

A stage whose prerequisites are incomplete, a skipped stage, or a completed batch cannot be approved. The last required approval completes the batch, and its route is snapshotted in `completed_route`.

## Viewing files and notes

Stage details and **Batch history** include the actor, time, note, and file links. Under the current policy, batch content and approval files are not private, and any signed-in user can download an approval file from an allowed URL. The main protections apply to writing and approving.

## Reverting an approval

Reverting a stage does not hide the current approval through a simple deletion. The system first creates a `StageRevertLog` and then deletes the targeted approvals.

- The user who recorded the approval can revert it only if that user is responsible for the same stage and no downstream stage has been approved;
- A manager can revert a stage and its approved downstream approvals at the same time;
- If downstream approvals exist, an expert receives `409`, and only a manager is allowed to proceed;
- The revert reason is optional and can contain at most 2,000 characters;
- If the batch was already completed, `completed_route` is cleared so the route can be recalculated;
- The timeline shows both approvals and reverts.

## Editing and deleting a batch

A manager can edit the address, quantity, and device. `revision` is checked to prevent concurrent overwrites.

- Changing the device is allowed before the first approval;
- After an approval or completion, the device and workflow are locked;
- Moving a batch to a new device must be compatible with its default workflow;
- Deleting a batch is permanent, and its approvals and related files are also deleted;
- The current version has no actual restore feature, although some old interface text may still contain `Restore batch` and should be treated as stale.