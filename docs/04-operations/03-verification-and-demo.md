# 4.3 Verification, Testing, and Sample Data

[Index](../README.md) · [Previous: backup and restore](02-backup-and-restore.md) · [Next: troubleshooting](04-troubleshooting.md)

## Backend Testing

From the repository root:

```sh
docker compose run --rm \
  -e DJANGO_SETTINGS_MODULE=trace_flow.test_settings \
  -e SECURE_SSL_REDIRECT=0 \
  backend python manage.py test trace_flow
```

`test_settings.py` uses in-memory SQLite, disables the password validator, and does not depend on the target PostgreSQL instance for tests. This provides speed and isolation, but it does not fully prove row-lock behavior or real PostgreSQL behavior.

To check migrations and model health:

```sh
docker compose exec backend python manage.py check
docker compose exec backend python manage.py makemigrations --check --dry-run
docker compose exec backend python manage.py showmigrations trace_flow
```

## Test Coverage Areas

| Area | Example rules |
|---|---|
| session and account | login/logout, CSRF, roles, deactivation, password, and name snapshots. |
| workflow/device | parallel graph, cycle rejection, default assignment, deletion restriction, and revision. |
| batch/approval | duplicate address, prerequisite, permission, time, upload, download, and invalid input. |
| revert/history | approval rollback, downstream cascade, manager restriction, and route reset. |
| feedback | category, length, attachment, visibility, deletion, and file access. |

## Browser Testing

These scripts require Python Playwright, Microsoft Edge, and an active instance at `http://127.0.0.1:8080`:

```sh
python scripts/smoke_browser.py
python scripts/smoke_users.py
python scripts/verify_demo_local.py
```

`smoke_browser.py` creates a temporary record and checks the login, two languages, workflow, device, batch, matrix, approval, attachment, edit, delete, and duplicate-address scenarios. `smoke_users.py` checks account management. `verify_demo_local.py` explicitly selects the English locale first, then checks the demo fixture, statuses, and layout.

Some script locators contain fixed English text. `verify_demo_local.py` now sets the English locale before its assertions and checks the current session schema, including `user_id`. If interface text changes, the locators must be updated together with the locale.

## Sample Data

`seed_demo` defines five users, four devices, three workflows, and 24 batches in the `WP-1404-###` namespace. Passwords are read from stdin, and the Windows helper stores them in `%LOCALAPPDATA%/TraceFlow/demo-accounts.json` with restricted ACLs.

In the current version, the fixture is correctly connected to `save_stages` through `responsible_ids` and should create the sample workflows, devices, and batches inside a transaction on an empty database. If the command fails, the transaction is rolled back; it is still permitted only for a local demo environment, and the sample namespace must not be mixed with real data.

The command is permitted only with this value:

```env
TRACE_FLOW_LOCAL_DEMO=1
```

The command must not publish or overwrite existing data; it creates or updates only its own named fixtures. Before cleaning up the demo, check reverse references from devices and workflows.

## Pre-Delivery Checklist

- [ ] `docker compose config --quiet` succeeds.
- [ ] `manage.py check` reports no issues.
- [ ] `makemigrations --check` reports no changes.
- [ ] All migrations are present in the checkout and have been applied on the target.
- [ ] The full backend test has run.
- [ ] The frontend opens through the proxy.
- [ ] Login has been checked with an administrator and an expert.
- [ ] The expert actually receives `403` for a prohibited mutation.
- [ ] Batch creation, approval, and history have been checked.
- [ ] A file has been uploaded and downloaded.
- [ ] Revert and the timeline have been checked when used.
- [ ] Both locales and RTL/LTR have been checked.
- [ ] The database and volume backups were recorded before the release.