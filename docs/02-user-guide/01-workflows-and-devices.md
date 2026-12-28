# 2.1 Workflows and Devices

[Index](../README.md) · [Previous: Local setup](../01-getting-started/02-local-setup.md) · [Next: Batches and approvals](02-batches-and-approvals.md)

## Build a Workflow

1. In **Devices**, select **Manage workflows** and enter a workflow name.
2. In **Stage details**, enter a stage name and assign at least one active user. Use **Add stage** for an independent stage or **Next step** to create a stage that depends on the selected one.
3. Add prerequisites through the stage picker or **Link steps** on the map. The application rejects self-dependencies and cycles.
4. Select **Save workflow**. A workflow must have between 1 and 50 stages.

For example, create **Pressure test** and **Visual inspection** with no prerequisites. Make both prerequisites of **Packing**. A newly registered batch opens the first two stages in parallel. Packing remains blocked until both have been approved.

Use **Fit**, the zoom controls, and **Expand** to make the map easier to read. **Duplicate** copies a stage's assignees and prerequisites. **Move earlier / Move later** changes display order; edit dependencies separately. **Undo** reverses recent structural changes in the draft.

## Assign the Workflow to a Device

In **Devices → Add a device**, enter a name and select a workflow. Device names are unique regardless of letter case. **Edit device** uses the same form, and the device list shows the current assignment.

Changing a device's default workflow affects future registrations. Existing batches retain their assigned workflows. A device with batches cannot be deleted. A workflow cannot be deleted while a device or batch refers to it.

## Edit a Workflow in Use

Under **Saved workflows**, select **Edit workflow**. You can rename and reorder stages, change assignees, and update prerequisites. Changes apply to the unfinished portion of the route. Earlier approvals and stored routes for completed batches remain intact.

If another user saves the workflow first, the server rejects the older revision. Keep a record of any draft edits you need to reapply to the latest version.

For examples involving parallel branches and edits to an active route, see [route calculation](../03-technical-reference/03-routing.md).
