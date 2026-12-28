# 5.1 Testing and Quality Assurance

[Index](../README.md) · [Previous: troubleshooting](../04-operations/04-troubleshooting.md) · [Next: change guide](02-change-guide.md)

## Test Levels

### unit/domain

The `batch_route` logic, validation, stage responsibilities, and permissions must be covered by Django tests. The tests are in `backend/trace_flow/test_*.py`.

### integration/API

For each endpoint, check status, CSRF, role, revision conflicts, transactions, and file cleanup. Important paths include:

- session and password;
- workflow cycles and multiple owners;
- the device's default workflow;
- duplicate batch addresses and hard delete;
- approval prerequisites and non-owner rejection;
- revert by the approver and manager cascade;
- feedback visibility and attachments.

### browser smoke

Playwright checks real frontend behavior, dialogs, locale, RTL, the matrix, the flow board, and no-overflow. Selectors must be scoped to the visible view; general queries such as `tbody tr` may also match rows in a hidden view.

## Standard Execution

```sh
docker compose config --quiet
docker compose exec backend python manage.py check
docker compose exec backend python manage.py makemigrations --check --dry-run
docker compose run --rm -e DJANGO_SETTINGS_MODULE=trace_flow.test_settings -e SECURE_SSL_REDIRECT=0 backend python manage.py test trace_flow
```

After changing the frontend, rebuild and recreate the frontend service and check the served assets:

```sh
docker compose build frontend
docker compose up -d --force-recreate frontend
```

## Acceptance Rules

Every change must answer at least these four questions:

1. What can an authorized user do?
2. What status and UI does an unauthorized user see?
3. What happens to existing data and history?
4. What renders in both languages and in the primary viewport?

A schema change requires a test for the new relationship/permission, a migration plan, the full backend suite, and a browser scenario if it affects the UI.

## Current Testing Limitations

test settings use in-memory SQLite. Separate integration testing with real PostgreSQL and the proxy network is required for locking. A health status of `ok` also does not replace login and database-query tests.