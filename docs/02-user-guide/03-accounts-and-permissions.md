# 2.3 Accounts and permissions

[Contents](../README.md) · [Previous: Batches and approvals](02-batches-and-approvals.md) · [Next: Feedback](04-feedback.md)

## Role definitions

In the backend, any user with `is_staff` or `is_superuser` is considered a `manager`. Other active users are `experts`. This definition is centralized in `identity.py`.

| Capability | Expert | Manager |
|---|---:|---:|
| Sign in and read workflows, devices, batches, history, and approval files | Yes | Yes |
| Approve an assigned stage | Yes | Yes |
| Approve any active stage | No | Yes |
| Create/edit/delete workflows | No | Yes |
| Create/edit/delete devices | No | Yes |
| Create/edit/delete batches | No | Yes |
| Manage accounts | No | Yes |
| Change their own password with the current password | Yes | Yes |
| Submit feedback | Yes | Yes |

An inactive account cannot sign in. The UI hides management forms from experts, but the API checks actual permissions.

## Account management by managers

In **Users**, a manager can:

- Create a new expert or manager account;
- Reset a user's password;
- Set a user to active or inactive;
- Delete an unreferenced expert account;
- View the approval record and assigned stages.

A manager account cannot be deleted from this section. Changing the role or editing the account of the current manager or a superuser is restricted. The system does not allow the last active manager to be deactivated or demoted.

A user referenced by a stage or by approval/revert history cannot be deleted; deactivate the account instead. The actor's name is stored as a snapshot in approvals and reverts so that the history remains meaningful when the account's status changes.

## Passwords

`POST /api/session/password/` verifies the current password and keeps the current session valid. The `TRACE_FLOW_LOCAL_DEMO=1` setting selects demo mode. Password validation has no restrictions in either mode: `AUTH_PASSWORD_VALIDATORS=[]` applies in both normal and demo modes. Demo mode is not suitable for production environments.

## Interface language and direction

The interface is bilingual, and the default language is `fa`. The user's selection is stored in `localStorage` under the key `trace-flow-locale`. In Persian mode:

- `document.lang = fa` and `dir = rtl`;
- Displayed numbers and dates are localized;
- The toggle button changes to `English`.

For full details, see [Language and interface](05-language-and-interface.md).