# 3.2 Data Model

[Index](../README.md) · [Previous: Architecture](01-architecture.md) · [Next: Route calculation](03-routing.md)

See the [Django models](../../backend/trace_flow/models.py) and [migration history](../../backend/trace_flow/migrations/) for the source definitions.

| Model | Data and relationships | Main constraint |
| --- | --- | --- |
| `Workflow` | Name, `revision`, and a collection of stages. | The revision starts at 1 and increments after a successful edit. |
| `Stage` | Workflow, name, position, primary assignee, assignee list, directed prerequisites, and `is_retired`. | Current stage positions are unique per workflow. Retired stages can remain in approval history. |
| `Device` | Name, active status, legacy code, and nullable default workflow. | Names are case-insensitively unique. An assigned workflow is protected from deletion. |
| `Batch` | Address, quantity, registration time, device, workflow, `revision`, and `completed_route`. | Quantity must be at least 1. Addresses can repeat. Referenced devices and workflows are protected from deletion. |
| `StageApproval` | Batch, stage, approving account, recorded stage and display names, timestamp, and note. | One approval per batch and stage. History sorts by timestamp and then ID. |
| `ApprovalAttachment` | Approval, stored path, display name, and size in bytes. | Deleting the approval deletes its attachment records. File deletion is scheduled after commit. |
| `User` | Django's standard account model, including active status and manager flags. | Display labels fall back to the username when the full name is empty. |

`Stage.responsible_users` is the list of assigned users. When it is empty, permission checks fall back to `responsible`. Saving a workflow synchronizes `responsible` with the lowest ID in the selected list. On approval, the server records that primary assignee's label as `responsible_name` and the actual approver's label separately as `approver_name`.

`Batch.completed_route` is a JSON snapshot of the workflow name, batch status, and stages at completion. `deleted_at` remains in the model and API and filters out older records marked as deleted. The current delete operation removes the row instead of setting that field.

## Schema History

| Migration | Main change |
| --- | --- |
| `0001` to `0003` | Introduce workflows, stages, batches, and approvals. |
| `0004` to `0005` | Add workflow revisions, retired stages, and completed route snapshots; backfill approval assignee names. |
| `0006` to `0007` | Add machines for existing batches, rename Machine to Device, and rename the batch code to address. Keep the old product and production end time in legacy fields. |
| `0008` to `0010` | Add attachments, batch management fields, and the default workflow on devices. |
| `0011` to `0013` | Allow duplicate addresses, add batch registration times, and add multiple stage assignees. |

Migration `0006` can create an inactive placeholder device for older batches with no machine. Migration `0007` preserves the old device code in `legacy_code`. Migration `0013` does not backfill the new assignee list; the single assignee field remains as a fallback.

See [backup and restore](../04-operations/02-backup-and-restore.md) for database and attachment retention.
