# 2.3 Accounts and Permissions

[Index](../README.md) · [Previous: Batches and approvals](02-batches-and-approvals.md) · [Next: Architecture](../03-technical-reference/01-architecture.md)

Sign in with an internal username and password. Create the first manager with the `createsuperuser` command described in [local setup](../01-getting-started/02-local-setup.md).

| Action | Expert | Manager |
| --- | --- | --- |
| View workflows, devices, batches, history, and attachments | Yes | Yes |
| Create, edit, or delete workflows, devices, and batches | No | Subject to record restrictions |
| Approve an active stage | If assigned to the stage | Yes |
| Manage expert accounts | No | Yes |
| Change own password with the current password | Via API | Via API or **Users** |

An account with `is_staff` or `is_superuser` is a manager. Every other account is an expert. A signed-out visitor has no role and cannot access operational data. Approval history records the account that submitted the successful approval.

## Manage Accounts in the Interface

In **Users → Add user**, enter a username and password. Use **Edit** to reset an expert's password or change their active status. Managers can delete an expert only if no stage assignment or approval references that account. Manager accounts are read-only in this interface, and roles cannot be changed here.

A deactivated user cannot sign in or be selected for a new stage assignment. Existing approvals keep the names recorded at approval time. If the deactivated user was a stage's only assignee, assign an active user or ask a manager to approve the stage.

Use the language toggle in the top bar to switch between English and Persian. Persian mode switches the layout to right-to-left, uses Vazirmatn with system fallbacks, and localizes numbers and dates where supported. The browser remembers the selected language.
