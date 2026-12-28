# 2.2 Batches and Approvals

[Index](../README.md) · [Previous: Workflows and devices](01-workflows-and-devices.md) · [Next: Accounts and permissions](03-accounts-and-permissions.md)

## Register and Find a Batch

Open **Batches → Batch matrix → New batch** or **Live flow → New batch**. Enter an address of up to 512 characters, a positive whole-number quantity, and a device. The address can be a URL or an internal reference. If multiple batches share one address, confirm the device, quantity, and registration date. API clients can use the batch ID to identify a record. The device sets the workflow for the new batch.

Use the controls inside the **Batches** tab to switch between **Batch matrix** and **Overview**. The browser remembers the selected view. Each view keeps its own filters while you switch between them.

| View | Use it to |
| --- | --- |
| **Batches → Overview** | See batches across devices, search by address or device name, filter by status, and open **View stages** for status and history. The current stage column shows only one active stage at a time. |
| **Batches → Batch matrix** | Work in the selected device's matrix. Each row is a batch and each stage column corresponds to a stage name. An active cell opens approval; an approved cell opens its recorded details. |
| **Live flow** | See devices on a flow board with columns for active stages and completed batches. A batch with parallel active stages can appear in several columns. A device can appear in separate lanes when its batches use different workflows. |

**Live flow** counts in-progress batches, completed batches, and waiting stages. Select **Refresh** to see changes made by other users; the board does not receive updates automatically.

## Approve a Stage and Download Evidence

Open the approval dialog from an active matrix cell or the **Approve** button on a flow card. Only an assigned user or a manager can approve. The server enforces this rule even when the control is visible to another user.

A note is optional and can have up to 2,000 characters. You can attach up to five nonempty files, each no larger than 20 MiB. The server records the approver's display name, approval time, stage name, note, and attachments. Signed-in users can download the files from the approval details. The last required approval completes the batch.

## Edit or Delete a Batch

- In **Edit batch**, change the address, quantity, or device. Moving a batch to another device in this form leaves its workflow assignment intact. The API accepts an explicit workflow change only before the first approval and before completion.
- To delete a batch, select **Delete batch** in the edit dialog and verify the record before confirming. Deletion removes the batch, approvals, and attachments. There is no recovery option in the interface.
- If a concurrent change causes a conflict, refresh the data and try again from the latest version.
