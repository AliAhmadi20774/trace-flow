# 3.6 Migration chain

[Table of contents](../README.md) · [Previous: API](05-api.md) · [Next: Deployment](../04-operations/01-deployment.md)

Migrations define the schema change order and include some of the project's data migrations. Do not rename, delete, or squash an applied migration without a separate migration plan.

## Complete list

| Number | File | Main change |
|---:|---|---|
| `0001` | `0001_initial.py` | Creates the base workflow, stage, and user-reference models. |
| `0002` | `0002_batch.py` | Adds `Batch`. |
| `0003` | `0003_stageapproval.py` | Adds `StageApproval`. |
| `0004` | `0004_remove_stage_unique_stage_position_and_more.py` | Adjusts position constraints and related fields. |
| `0005` | `0005_backfill_responsible_names.py` | Backfills responsible/approver names in old approvals. |
| `0006` | `0006_machine.py` | Adds the machine/device transition for old data. |
| `0007` | `0007_device_batch_address.py` | Converts Machine to Device and changes the batch code to address; keeps legacy fields. |
| `0008` | `0008_approvalattachment.py` | Adds approval files. |
| `0009` | `0009_batch_management.py` | Adds batch management fields and old deletion/management behavior. |
| `0010` | `0010_device_workflow_assignment.py` | Adds the device's default workflow. |
| `0011` | `0011_alter_batch_address.py` | Allows duplicate addresses. |
| `0012` | `0012_batch_created_at.py` | Adds the batch creation time. |
| `0013` | `0013_stage_responsible_users.py` | Adds support for multiple stage owners. |
| `0014` | `0014_clear_user_display_names.py` | Clears old display names so the current label is used. |
| `0015` | `0015_backfill_stage_responsible_users.py` | Backfills `responsible_users` from the former single owner. |
| `0016` | `0016_stagerevertlog.py` | Adds `StageRevertLog` for approval revert history. |
| `0017` | `0017_userfeedback.py` | Adds `UserFeedback`. |
| `0018` | `0018_feedbackattachment.py` | Adds `FeedbackAttachment` and feedback files. |
| `0019` | `0019_remove_unused_feedback_fields.py` | Removes unused reply/status/context fields from feedback. |

## Checking migrations

From the project root:

```sh
docker compose exec backend python manage.py showmigrations trace_flow
docker compose exec backend python manage.py makemigrations --check --dry-run
docker compose exec backend python manage.py migrate --plan
```

For a new environment, the chain must be applicable from `0001` through `0019` without gaps. `makemigrations --check` must not report unregistered model changes.

## A new migration

1. Change the model and relationship in `models.py`.
2. Add a migration/data-conversion test.
3. Run it with the same backend image:

```sh
docker compose exec backend python manage.py makemigrations trace_flow
docker compose exec backend python manage.py migrate --plan
docker compose exec backend python manage.py migrate --noinput
```

4. Commit the generated migration with the code, tests, and documentation.
5. First practice restoring and running the migration on a backup or staging copy.

## Data migration notes

- A backfill must be idempotent or safe inside a transaction;
- usernames and approval history are audit data and must not be rewritten without a reason;
- a schema migration must not depend on runtime volume files;
- if a migration deletes data, take a backup before running it;
- the target PostgreSQL must support the required version and extensions.
