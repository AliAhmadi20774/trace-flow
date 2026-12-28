# 3.1 Architecture and Code Map

[Index](../README.md) · [Previous: Accounts](../02-user-guide/03-accounts-and-permissions.md) · [Next: Data model](02-data-model.md)

Nginx serves the frontend assets and proxies `/api/` on the same origin. It forwards API requests to Gunicorn and Django. Django stores operational data in PostgreSQL and writes uploaded files to a separate volume.

```mermaid
flowchart LR
    Browser["Browser<br/>HTML / CSS / JS"] --> Nginx["frontend<br/>Nginx :80"]
    Nginx -->|"/api/"| Django["backend<br/>Gunicorn + Django :8000"]
    Django --> DB[("Shared PostgreSQL")]
    Django --> Files[("approval-uploads")]
```

Compose publishes only the Nginx port on the host. The backend joins the internal application network and the external PostgreSQL network. The health endpoint checks that the HTTP process responds; it does not query the database.

## Backend

| File | Responsibility |
| --- | --- |
| [urls.py](../../backend/trace_flow/urls.py) | Registers API routes and serves the health response. |
| [api.py](../../backend/trace_flow/api.py) | Handles sessions, JSON serialization, validation, workflows, devices, batches, approvals, and downloads. |
| [routing.py](../../backend/trace_flow/routing.py) | Reads the current workflow, calculates required stages, and stores completed route snapshots. |
| [models.py](../../backend/trace_flow/models.py) and [migrations](../../backend/trace_flow/migrations/) | Define relationships and database constraints, evolve the schema, and coordinate file deletion with transaction commits. |
| [accounts.py](../../backend/trace_flow/accounts.py) and [identity.py](../../backend/trace_flow/identity.py) | Enforce manager access and handle account creation, account updates, password changes, and display labels. |
| [settings.py](../../backend/trace_flow/settings.py), [wsgi.py](../../backend/trace_flow/wsgi.py), and [asgi.py](../../backend/trace_flow/asgi.py) | Define settings and entry points. The Docker image uses WSGI. |

Django uses function-based views and its standard sessions and CSRF middleware. The server is authoritative for permissions, batch status, and dependency validation.

## Frontend

| File | Responsibility |
| --- | --- |
| [index.html](../../frontend/index.html) and [styles.css](../../frontend/styles.css) | Provide the page shell, dialogs, tables, and left-to-right and right-to-left layouts. |
| [app.js](../../frontend/app.js) | Manages sessions, in-memory state, API requests, refreshing, the batch matrix, the overview, and the shared approval dialog. |
| [builder.js](../../frontend/builder.js) | Edits workflow drafts, assignees, and prerequisites, and renders the stage map, SVG connectors, zoom controls, and undo. |
| [flow-board.js](../../frontend/flow-board.js) and [batch-card.js](../../frontend/batch-card.js) | Render device flow lanes and the batch details and history card. |
| [batch-management.js](../../frontend/batch-management.js) and [user-management.js](../../frontend/user-management.js) | Handle dialogs and requests for batch edits and deletion, account management, and password changes. |
| [i18n.js](../../frontend/i18n.js) | Translates fixed strings and dynamic patterns, sets text direction, and remembers the browser language. |

The frontend uses native JavaScript modules with no npm build step. The [frontend Dockerfile](../../frontend/Dockerfile) copies an explicit list of files; update that list when adding a new asset. Asset versions use the `v` query parameter in HTML and some imports. Nginx serves frontend assets with `Cache-Control: no-cache`.

After session startup, `refresh()` requests active users, workflows, batches, and devices in parallel. The views use this data in memory; searches and filters run mainly in the browser. The flow board does not use WebSockets, server-sent events, or periodic polling.

## Verification and Deployment

[compose.yaml](../../compose.yaml), the [backend Dockerfile](../../backend/Dockerfile), and [default.conf](../../frontend/default.conf) define the deployed services. The [Django tests](../04-operations/03-verification-and-demo.md) run on in-memory SQLite. The browser scripts in `scripts` check a running local instance.
