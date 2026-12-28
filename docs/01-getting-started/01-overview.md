# 1.1 Overview and Scope

[Index](../README.md) · [Next: Local setup](02-local-setup.md)

Trace Flow answers three questions: Where is a batch after production? Who approved each stage? What evidence was attached? For example, two quality checks can run in parallel and packaging can open only after both pass.

| Term | Meaning |
| --- | --- |
| Batch | A record with an address, quantity, device, and workflow. Several batches may share an address; their record IDs remain distinct. |
| Device | A machine or work station that owns a batch and can have a default workflow for new registrations. |
| Workflow | An editable set of stages and dependencies that multiple devices can share. |
| Stage | A task with one or more responsible users and zero or more prerequisites. Display order is independent of execution order. |
| Approval | An event for one stage of one batch, with the approving account, server time, and optional note and files. |

A typical setup starts with a workflow and a device. An operator registers a batch, responsible users or managers approve ready stages, and the batch completes when its required route is finished. The device matrix, all-batch overview, and flow board show the same records in different ways.

The current implementation does not cover individual serial tracking, production or assembly operations, public registration, in-app recovery of deleted batches, or live synchronization between browsers. The server does not fetch or verify batch addresses.

See [batches and approvals](../02-user-guide/02-batches-and-approvals.md) for operational rules and [route calculation](../03-technical-reference/03-routing.md) for the underlying logic.
