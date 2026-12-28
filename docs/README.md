# Trace Flow Documentation

Trace Flow tracks batches after production. Each batch belongs to a device, moves through a workflow, and keeps a record of its approvals. These guides describe the current implementation.

| Section | Pages | Use it to |
| --- | --- | --- |
| 01. Getting Started | [Overview and scope](01-getting-started/01-overview.md) · [Local setup](01-getting-started/02-local-setup.md) | Understand the product and run your first instance. |
| 02. User Guide | [Workflows and devices](02-user-guide/01-workflows-and-devices.md) · [Batches and approvals](02-user-guide/02-batches-and-approvals.md) · [Accounts and permissions](02-user-guide/03-accounts-and-permissions.md) | Set up the workspace and manage day-to-day work. |
| 03. Technical Reference | [Architecture and code map](03-technical-reference/01-architecture.md) · [Data model](03-technical-reference/02-data-model.md) · [Route calculation](03-technical-reference/03-routing.md) · [API reference](03-technical-reference/04-api.md) | Develop the application, inspect its rules, or build an API client. |
| 04. Operations | [Deployment and configuration](04-operations/01-deployment.md) · [Backup and restore](04-operations/02-backup-and-restore.md) · [Verification and demo data](04-operations/03-verification-and-demo.md) | Deploy, maintain, and troubleshoot an instance. |

For your first run, start with [local setup](01-getting-started/02-local-setup.md), then [create a workflow and device](02-user-guide/01-workflows-and-devices.md) and [register and approve your first batch](02-user-guide/02-batches-and-approvals.md).

When changing behavior, update the relevant page alongside the code and tests. Keep operational rules in the user guide and route reference, request and response contracts in the API reference, and environment settings in the deployment guide.
