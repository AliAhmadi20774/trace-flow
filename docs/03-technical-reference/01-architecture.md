# 3.1 Architecture and execution flow

[Table of contents](../README.md) · [Previous: Language and interface](../02-user-guide/05-language-and-interface.md) · [Next: Folder structure](02-folder-structure.md)

## Overview

```mermaid
flowchart LR
    Browser["Browser\nHTML / CSS / ES Modules"] --> Nginx["frontend\nNginx :80"]
    Nginx -->|"/api/"| Django["backend\nGunicorn + Django :8000"]
    Django --> DB[("External PostgreSQL")]
    Django --> Files[("approval-uploads\n/app/uploads")]
```

- `frontend` is a static site with no build step or npm runtime.
- `frontend` is the only service whose port is published on the host; the default is `127.0.0.1:8080`.
- Nginx serves static files and proxies `/api/` to `backend:8000`.
- `backend` runs with Gunicorn and connects to the internal Compose network and the external PostgreSQL network.
- PostgreSQL is not defined in `compose.yaml`; its lifecycle is independent of this project.
- Approval and feedback files are written to `MEDIA_ROOT`, which is `/app/uploads`, and must be preserved through the `approval-uploads` volume.

## Request flow

1. The browser first sends `GET /api/session/` to obtain the session and CSRF cookie.
2. The user logs in with `POST /api/session/`; Django creates a session cookie.
3. For every write, the frontend sends the `csrftoken` value in the `X-CSRFToken` header.
4. `app.js` reads the `users`, `workflows`, `batches`, and `devices` resources in parallel and keeps the state in memory.
5. View modules render the table, matrix, flow board, dialogs, and forms from that same state.
6. The backend is the final authority for authorization, validation, transactions, locks, and route status.

## backend

Django uses function-based views, sessions, CSRF middleware, and the ORM. There is no separate serializer; response dictionaries are built in `api.py`, `feedback.py`, and `accounts.py`.

Main responsibilities:

- `urls.py`: registers routes and the health endpoint;
- `api.py`: session, users, workflow, device, batch, approval, revert, approval files, and validation;
- `routing.py`: the batch graph and current route, stage status, downstream stages, and completion snapshot;
- `models.py`: schema, relationships, constraints, and file cleanup after deletion;
- `accounts.py`: account management, manager role, passwords, and deletion restrictions;
- `feedback.py`: recording and reading feedback and its attachments;
- `identity.py`: manager definitions and permission helpers;
- `settings.py`: environment, security, database, and limits;
- `wsgi.py`/`asgi.py`: standard Django entry points; Docker uses WSGI/Gunicorn.

### Authorization boundaries

- `authenticated` checks only whether the user is logged in;
- `is_manager` treats a staff account or superuser as a manager;
- `can_manage_users` and `can_manage_batches` require an active manager;
- approval stage access is separate from batch management: the assigned expert can approve;
- the frontend provides only the user experience and does not replace server-side permissions.

### Transactions and files

Approval and feedback creation take place inside `transaction.atomic()`. Files are written to storage with UUID names. If storage or the database fails, registered cleanup removes incomplete files. `post_delete` signals schedule file deletion after commit so a rollback does not delete files too early.

## frontend

`index.html` defines the shell and all dialogs. `app.js` imports dependencies as ES modules and coordinates the lifecycle:

- `builder.js`: draft workflow, stage editor, graph, connector, and undo;
- `batch-management.js`: batch edit/delete forms;
- `batch-views.js`: matrix and overview;
- `device-workflow-views.js`: device and workflow cards and their forms;
- `feedback.js`: feedback composition and listing;
- `flow-board.js`: device lanes and live flow cards;
- `stage-modals.js`: approval, stage details, history, and revert;
- `user-management.js`: accounts, passwords, and scorecard;
- `i18n.js`: translation, numbers, direction, and locale;
- `styles.css`: layout, responsive behavior, RTL/LTR, and dialogs.

The frontend keeps state in the browser, and search/filtering is mainly client-side. There is no WebSocket, SSE, or automatic polling.

## Network and proxy

In `frontend/default.conf`:

- `proxy_set_header Host $http_host` preserves the incoming port;
- `X-Forwarded-Proto` is sent for security settings;
- `client_max_body_size` is `102m` to match the backend limit;
- `Cache-Control: no-cache` is set for static responses;
- `nosniff`, `DENY`, and `same-origin` headers are added.

## What the health check does not measure

`GET /api/health/` in `urls.py` returns only `{"status":"ok"}`. It does not query the database, check migrations, or test access to the file volume. A release must therefore test login, batch reads, and, when applicable, attachment downloads in addition to the health check.
