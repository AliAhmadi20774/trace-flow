# 1.1 Understanding the product and scope

[Contents](../README.md) · [Next: Local setup](02-local-setup.md)

## What problem does Trace Flow solve?

Trace Flow tracks a batch's status after it is registered on a device and shows:

- which stage the batch is currently in;
- which stages are ready, waiting, or completed;
- who approved each stage;
- what explanation was recorded and which files were attached;
- if an approval was reverted, who reverted it and why.

The system is designed for processes with several independent or chained stages. For example, `Pressure test` and `Visual inspection` can run in parallel, while `Packing` becomes available only after both are approved.

## Core terms

| Term | Definition in code |
|---|---|
| `Batch` | A record with an address, quantity, device, workflow, and registration time. The address may be duplicated; the record ID is the primary identity. |
| `Device` | A device or workstation. Each device can have a `default_workflow`. |
| `Workflow` | A route definition containing stages and their dependencies. Multiple devices can use the same workflow. |
| `Stage` | A workflow task with one or more assignees and zero or more prerequisites. The stage's display order is not the same as its execution order. |
| `StageApproval` | An approval event for a stage and batch, including the approver, time, explanation, and files. |
| `StageRevertLog` | An event recording the reversion of an approval, including the actor, previous approver, time, and reason. |
| `UserFeedback` | A suggestion, bug report, or comment submitted by a signed-in user. |

## Typical workflow

1. An administrator creates a `Workflow` and assigns one or more active users to each `Stage`.
2. The administrator creates a `Device` and selects its default workflow.
3. The administrator registers a `Batch` on the device. The device's workflow is recorded on the batch at that moment.
4. Stage assignees or an administrator approve `active` stages.
5. If the prerequisites are not complete, the stage is `waiting` and cannot be approved.
6. When no required incomplete stages remain, the batch becomes `completed` and its route is stored in `completed_route`.
7. If necessary, the last approver or an administrator can revert an approval according to the reversion rules.

## What this version does not do

- Track serial numbers or individual units inside a batch;
- Record production, assembly, or warehouse inventory operations;
- Provide public registration or access without an account;
- Synchronize in real time with WebSocket or automatic polling; the user must click `Refresh`;
- Recover a deleted batch; deleting a batch is a hard delete;
- Validate or automatically open `address`; this value is only a reference string;
- Perform a complete database and file health check; the current health endpoint checks only the backend's HTTP response.

## High-level architecture

The browser receives static files from Nginx. Nginx forwards `/api/` requests to Django/Gunicorn. Django uses PostgreSQL and stores attached files in a separate volume.

See [architecture](../03-technical-reference/01-architecture.md), [routing rules](../03-technical-reference/04-routing.md), and [data model](../03-technical-reference/03-data-model.md) for details.