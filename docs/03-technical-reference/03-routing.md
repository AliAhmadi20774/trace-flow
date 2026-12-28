# 3.3 Route Calculation and Concurrency

[Index](../README.md) · [Previous: Data model](02-data-model.md) · [Next: API reference](04-api.md)

A workflow is a directed acyclic graph. Stage positions control display order; dependencies control readiness. Before saving, [api.py](../../backend/trace_flow/api.py) verifies that prerequisites refer to stages in the draft, assignees are active, and no cycles exist. [routing.py](../../backend/trace_flow/routing.py) calculates each batch's route from current stages and approvals for that batch.

## Status Values

| Stage status | Meaning |
| --- | --- |
| `active` | The stage is required, and all its current prerequisites are approved. |
| `waiting` | The stage is required, and at least one prerequisite remains unapproved. |
| `approved` | An approval exists. Display names come from the recorded event. |
| `skipped` | The batch no longer needs this stage in its remaining route. It cannot be approved. |

A batch is `in_progress` or `completed`. It completes when no required stage remains unfinished.

## Calculate the Remaining Route

1. If `completed_route` exists, return that snapshot.
2. Exclude retired stages from the current graph. Keep their past approvals in history.
3. Walk backwards through the prerequisites of unapproved terminal stages. An existing approval stops traversal along that path.
4. Mark each unfinished required stage as active or waiting based on its prerequisites. Mark unapproved stages outside the remaining route as `skipped`.

For example, **Test** and **Inspection** run in parallel, and **Packing** requires both. If **Quality check** becomes a new prerequisite of Packing, batches that have not approved Packing must complete the new check. A batch that already approved Packing needs the check only if another unfinished branch requires it. A completed batch keeps its original snapshot.

## Concurrent Edits and Approvals

- A workflow edit locks the workflow and checks the submitted `revision`. The operation locks affected batches without snapshots, freezes any routes that completed before the edit, updates the graph, then freezes newly completed routes.
- A retained stage keeps its ID. Removing a stage from the definition retires it, preserving earlier approvals. Re-adding a stage with the same name creates a new ID.
- Batch registration locks the selected workflow. An approval locks the batch before it recalculates readiness. A database constraint prevents a second approval for the same batch and stage.
- A batch edit uses `revision` to prevent concurrent edits from overwriting each other. An approval does not increment the batch revision. The edit operation checks approvals separately when deciding whether a workflow change is allowed.
- If file storage fails while recording an approval, the transaction rolls back and the request cleans up any files it already saved.

See [test_workflow_edits.py](../../backend/trace_flow/test_workflow_edits.py), [test_approvals.py](../../backend/trace_flow/test_approvals.py), and [test_approval_attachments.py](../../backend/trace_flow/test_approval_attachments.py) for the main scenarios.
