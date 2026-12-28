# 3.3 Data model

[Table of contents](../README.md) · [Previous: Folder structure](02-folder-structure.md) · [Next: Route calculation](04-routing.md)

The authoritative model source is `backend/trace_flow/models.py`, and the schema evolution source is the `backend/trace_flow/migrations/` directory.

## Models and relationships

| Model | Fields and relationships | Important rule |
|---|---|---|
| `Workflow` | `name`, `revision`, and its set of `Stage` objects | `revision` starts at 1 and increases after a successful edit. |
| `Stage` | `workflow`, `name`, `position`, `responsible`, `responsible_users`, `prerequisites`, `is_retired` | The positions of live stages are unique within each workflow. |
| `Device` | `name`, `default_workflow`, `legacy_code`, `is_active` | The name is case-insensitively unique with `Lower(name)`. The workflow cannot be deleted because of `PROTECT`. |
| `Batch` | `address`, `quantity`, `created_at`, `workflow`, `device`, `completed_route`, `deleted_at`, `revision`, and legacy fields | `quantity` is at least 1; `address` is not unique. Current deletion is a hard delete. |
| `StageApproval` | `batch`, `stage`, `approved_by`, snapshot names, `approved_at`, `note` | Only one approval exists for each batch/stage pair. |
| `StageRevertLog` | batch, stage, reverted_by, names, previous approval time, revert time, and reason | Keeps the revert history after deleting the approval. |
| `ApprovalAttachment` | approval, `file` path, original name, and `size` | The record and file are deleted when the approval is deleted. |
| `UserFeedback` | nullable author, `author_name`, `category`, `message`, `created_at` | The author uses `SET_NULL`; the name snapshot remains. |
| `FeedbackAttachment` | feedback, file, name, size | Cascades when the feedback is deleted. |

## Stage owners

`responsible` remains as the primary owner for compatibility. `responsible_users` is the actual set of authorized users. When saving a workflow:

- at least one active user is required;
- `responsible` is synchronized with the user with the lowest ID in the selected list;
- permissions use the `responsible_users` set;
- if the set is empty, the system falls back to `responsible`.

In `StageApproval`, `responsible_name` is a snapshot of the primary owner's name, and `approver_name` is a snapshot of the actual approver's name.

## Batch deletion status

`deleted_at` remains a legacy field in the model and read filters, but the current `DELETE /api/batches/<id>/` endpoint permanently deletes the record. Therefore:

- the deleted record cannot be recovered from the list;
- cascaded approvals, reverts, and attachments are also deleted;
- there is no real restore endpoint;
- old statements about deleted/restore must not be documented as current capabilities.

## Completed route

`completed_route` is a JSON snapshot of the workflow, status, and route stages at completion time. It prevents later workflow changes from altering the display and history of a completed batch. Reverting a completed batch sets the snapshot to null so the route is calculated again.

## Constraints and deletion behavior

- workflow → stage uses `CASCADE`;
- workflow/device → batch uses `PROTECT`;
- stage → approval/revert uses `PROTECT`;
- batch → approval/revert uses `CASCADE`;
- user → approval/revert uses `PROTECT`;
- user → feedback uses `SET_NULL`;
- feedback → feedback attachment uses `CASCADE`;
- `one_approval_per_batch_stage` prevents duplicate approvals;
- `positive_batch_quantity` constrains the `quantity` value;
- `unique_live_stage_position` covers only non-retired stages.

## Indexes and identity

Django IDs use `BigAutoField`. An address, stage name, or workflow name is not an identity key. Use `id` for batches with duplicate addresses.

## Files

Django stores only metadata, including path/name/size, in PostgreSQL. The file itself is stored in `MEDIA_ROOT`. A restorable backup must include a database dump and a volume archive from the same coordinated time range.

## Maintenance note

If a field is removed from a model, removing only its declaration is not enough; review the migration, serializer, frontend, fixture, tests, and dependent documentation at the same time.
