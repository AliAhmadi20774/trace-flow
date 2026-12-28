# 3.4 Route calculation and concurrency

[Table of contents](../README.md) · [Previous: Data model](03-data-model.md) · [Next: API](05-api.md)

A workflow is a DAG. `position` controls display order only, while `prerequisites` edges determine readiness. Validation in `api.py` rejects cycles with `TopologicalSorter`, and `routing.py` calculates the batch status.

## Statuses

| Stage status | Meaning |
|---|---|
| `active` | The stage is required and all current prerequisites have approvals. |
| `waiting` | The stage is required, but at least one prerequisite is not approved. |
| `approved` | An approval exists for the batch/stage; the name and actor are read from the event. |
| `skipped` | The stage is not required in the batch's remaining route and cannot be approved. |

The batch status is `in_progress` unless no unfinished required stage remains; it is then `completed`.

## The `batch_route` algorithm

1. If `completed_route` exists, return that snapshot.
2. Only live stages (`is_retired=False`) enter the current graph; approval for a retired stage remains in history.
3. Walk backward from unapproved terminal stages toward their prerequisites.
4. An existing approval is a boundary, so traversal stops at that path.
5. Required stages become `active` or `waiting` based on whether their prerequisites are complete; other unapproved stages are `skipped`.
6. If an approval belongs to a retired stage or a stage outside the graph, append it to the end of the result to preserve history.

### Example

`Test` and `Inspection` are independent, and `Packing` requires both:

```text
Test ───────┐
            ├── Packing
Inspection ─┘
```

Changing the workflow and adding `Quality check` after `Packing` for a batch that has not yet approved `Packing` can add that check to the route. A completed batch keeps its previous route.

## Stage reverts

`downstream_approved_stages` finds the direct and indirect children of a stage and returns only those that have approvals.

- A regular user must be in the responsible set and must have recorded that same approval;
- if a downstream approval exists, a regular user is not authorized;
- a manager reverts the target and downstream approved stages in one operation;
- a `StageRevertLog` is created for each target stage, and then the `StageApproval` is deleted.

## Transactions and locks

- workflow edits lock the workflow and compare the submitted `revision` with the current revision;
- remaining stages keep their IDs, and deletions are retired;
- batch registration locks the workflow;
- approval and revert lock the batch with `select_for_update`;
- a database constraint prevents two approvals for the same batch/stage;
- batch edits use `revision` to prevent concurrent overwrites;
- approval does not increase the batch revision, but edits see approvals separately at decision time;
- file and database writes are inside a transaction with cleanup.

## Current concurrency limitation

The locks are designed for approvals and workflow edits, but the complete safety of device changes and batch registration across all concurrent interleavings must be measured with tests against real PostgreSQL. SQLite tests usually do not simulate PostgreSQL row-lock behavior. Any change to lock ordering must be checked with an integration test on PostgreSQL.
