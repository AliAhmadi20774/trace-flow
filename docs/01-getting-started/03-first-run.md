# 1.3 First full run

[Contents](../README.md) · [Previous: Local setup](02-local-setup.md) · [Next: Workflows and devices](../02-user-guide/01-workflows-and-devices.md)

This scenario is for manually checking an empty installation and does not require demo data.

## 1. Create a workflow

1. Open **Devices**.
2. Click **Manage workflows**.
3. Enter a name such as `Pump quality control`.
4. Create three stages:
   - `Pressure test` with no prerequisites;
   - `Visual inspection` with no prerequisites;
   - `Packing` with the previous two stages as prerequisites.
5. Select at least one active user for each stage.
6. Click **Save workflow**.

If the first two stages are independent, they become `active` at the same time for a new batch, while the third stage remains `waiting` until both are approved.

## 2. Create a device

1. Return to **Devices**.
2. Enter a device name such as `Test line 1`.
3. Select the workflow you created.
4. Click **Add device**.

The device's default workflow is used only for future batches; previous batches retain their recorded workflow.

## 3. Register a batch

1. Go to **Batches** or **Live flow**.
2. Click **New batch**.
3. Enter `Batch address`, a positive `Quantity`, and the device.
4. Click **Register batch**.

In the matrix, you should see one row for the batch and three columns for the stages. The first two cells are active, and the Packing cell is waiting.

## 4. Approve a stage and view its history

Open an active cell, add an explanation and up to five attachments if needed, and click **Confirm approval**. Clicking an approved cell shows the approver's details, time, explanation, and files. The **Batch history** button opens the batch's complete timeline.

## 5. Check access control

- With an account that is not assigned to the stage, the approval button should not be able to complete an approval, and the API should return `403`.
- An administrator account can approve any active stage.
- An operator can only read data and approve assigned stages; they cannot create, edit, or delete workflows, devices, or batches.

The user interface hides controls to improve the experience, but the backend is the security boundary; no authorization decision should depend only on JavaScript.