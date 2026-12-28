# 2.1 Workflows and devices

[Contents](../README.md) · [Previous: First run](../01-getting-started/03-first-run.md) · [Next: Batches and approvals](02-batches-and-approvals.md)

## Roles

Only managers may create, edit, or delete workflows and devices. Experts can read the list and details and use them in operations.

## Creating a workflow

1. In **Devices**, select **Manage workflows**.
2. Enter the workflow name.
3. Add a stage with **Add stage**.
4. For the selected stage, enter a name and assign at least one active responsible user.
5. Select prerequisites from the stage settings or connect them on the map with **Link steps**.
6. Click **Save workflow**.

Limits:

- Each workflow has at least 1 and at most 50 stages;
- A stage cannot be its own prerequisite;
- Cycles are not allowed;
- The responsible user must be active;
- `position` controls display order only, not execution rules;
- A stage can have multiple responsible users, and each of them can approve that stage.

The **Fit**, zoom, and **Expand** buttons help you read the map. **Duplicate** copies a stage with its responsible users and prerequisites. **Move earlier / Move later** change the display order only. **Undo** reverts draft changes.

## Dependencies and parallel paths

If `Packing` depends on `Pressure test` and `Inspection`, both prerequisite stages can be active at the same time. `Packing` becomes active only after both approvals have been recorded.

The API uses zero-based indexes to connect stages, while the user interface shows stage names. The backend rejects cycles with `TopologicalSorter`.

## Creating and editing a device

In **Devices → Add a device**:

- The device name is required and can contain at most 120 characters;
- Names are unique regardless of letter case;
- The default workflow is selected for registering future batches.

Changing the default workflow does not affect existing batches. If a device has even one batch, its workflow can no longer be changed and the device cannot be deleted. A workflow referenced by a device or batch cannot be deleted.

## Editing a workflow in use

A workflow can be edited, but the server checks `revision`. If another manager saved it before you, you receive `409` and must reload the latest version.

Retained stages keep their identifiers. A deleted stage becomes retired (`is_retired`) so that old approvals remain valid; recreating a stage with the same name creates a new identifier.

Changes apply to the incomplete part of the route. Do not rewrite previous approvals or the `completed_route` of a completed batch when changing the workflow definition.