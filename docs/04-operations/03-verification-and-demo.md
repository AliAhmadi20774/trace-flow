# 4.3 Verification and Demo Data

[Index](../README.md) · [Previous: Backup and restore](02-backup-and-restore.md)

## Django Tests

Run the backend suite from the repository root:

```sh
docker compose run --rm -e DJANGO_SETTINGS_MODULE=trace_flow.test_settings -e SECURE_SSL_REDIRECT=0 backend python manage.py test trace_flow
```

The [test settings](../../backend/trace_flow/test_settings.py) use in-memory SQLite and the normal Django password rules. If the dependencies in [requirements.txt](../../backend/requirements.txt) are installed in your local Python environment, you can also run the tests without Compose. For PowerShell:

```powershell
$env:DJANGO_SECRET_KEY = 'trace-flow-isolated-test-key'
$env:DJANGO_SETTINGS_MODULE = 'trace_flow.test_settings'
$env:SECURE_SSL_REDIRECT = '0'
python backend/manage.py test trace_flow
```

| Area | Coverage |
| --- | --- |
| Sessions, health, settings, and accounts | Sign-in and sign-out with CSRF, manager and regular accounts, deactivation, password changes and resets, and preserving names in approval history. |
| Workflows and devices | Parallel stages, cycle rejection, default assignment, deletion rules, and edits protected by `revision`. |
| Batches, approvals, and files | Duplicate addresses, edits and deletion, approval permissions, prerequisites, timestamps, uploads, downloads, and invalid requests. |

The suite covers backend rules. Nginx integration, PostgreSQL row locking, and browser behavior require an environment with those components.

## Local Browser Checks

The scripts require Python Playwright, Microsoft Edge, and a running Compose instance at `http://127.0.0.1:8080`. If Playwright is missing, install it in the virtual environment with `python -m pip install playwright`.

| Command | What it checks |
| --- | --- |
| `python scripts/smoke_browser.py` | Batch registration and edits, the matrix and flow board, approvals, attachments, deletion, and switching languages. |
| `python scripts/smoke_users.py` | Account management, deactivation, and password changes. The check uses a simple password and requires local demo mode. |
| `python scripts/verify_demo_local.py` | Demo account sign-in, water-pump fixtures, filters, and layout. It requires compatible demo records and the account credentials file. |

The smoke scripts create temporary records and attempt to clean them up. Run them against a local development instance.

## Demo Data

[seed_demo](../../backend/trace_flow/management/commands/seed_demo.py) defines three water-pump workflows, four devices, five users, and 24 batch addresses in the `WP-1404-###` namespace. The Windows helper [seed_demo_local.py](../../scripts/seed_demo_local.py) sends demo passwords over standard input and stores them at `%LOCALAPPDATA%/TraceFlow/demo-accounts.json`. The Django command requires `TRACE_FLOW_LOCAL_DEMO=1`. It may update default workflow assignments for existing devices with matching names.

In the current implementation, creating a new demo workflow on an empty database fails with `TypeError: 'int' object is not subscriptable`. The fixture passes one assignee ID where `save_stages` expects a list of IDs. The record creation transaction rolls back. To try the application now, [create a workflow and device manually](../02-user-guide/01-workflows-and-devices.md), then [register a batch](../02-user-guide/02-batches-and-approvals.md). That walkthrough does not require demo mode.
