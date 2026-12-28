# 3.2 Folder and file structure

[Table of contents](../README.md) · [Previous: Architecture](01-architecture.md) · [Next: Data model](03-data-model.md)

## Logical project tree

```text
trace-flow/
├── backend/
│   ├── Dockerfile
│   ├── manage.py
│   ├── requirements.txt
│   └── trace_flow/
│       ├── __init__.py
│       ├── accounts.py
│       ├── api.py
│       ├── asgi.py
│       ├── feedback.py
│       ├── identity.py
│       ├── models.py
│       ├── routing.py
│       ├── settings.py
│       ├── urls.py
│       ├── wsgi.py
│       ├── test_settings.py
│       ├── management/commands/seed_demo.py
│       ├── migrations/0001...0019_*.py
│       └── test_*.py
├── frontend/
│   ├── Dockerfile
│   ├── default.conf
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── i18n.js
│   ├── builder.js
│   ├── batch-management.js
│   ├── batch-views.js
│   ├── device-workflow-views.js
│   ├── feedback.js
│   ├── flow-board.js
│   ├── stage-modals.js
│   └── user-management.js
├── scripts/
│   ├── init_dev_database.py
│   ├── seed_demo_local.py
│   ├── smoke_browser.py
│   ├── smoke_users.py
│   └── verify_demo_local.py
├── docs/
├── compose.yaml
├── .env.example
├── .gitignore
└── LICENSE
```

## backend

| Path | Responsibility |
|---|---|
| `manage.py` | Runs Django commands such as `migrate`, `test`, and `createsuperuser`. |
| `settings.py` | Reads env, PostgreSQL, session/CSRF, security, media, and upload limits. |
| `urls.py` | Connects URLs to views and health. |
| `models.py` | The `Workflow`, `Stage`, `Device`, `Batch`, `StageApproval`, `StageRevertLog`, `ApprovalAttachment`, `UserFeedback`, and `FeedbackAttachment` models. |
| `identity.py` | Helpers for `is_manager`, `can_manage_users`, `can_manage_batches`, and `person_label`. |
| `api.py` | The main API and domain rules. This is the largest backend file and contains the main workflow/batch boundaries. |
| `routing.py` | DAG and route snapshot calculation. This logic is separate from the views so it can also be used in seeds and tests. |
| `accounts.py` | Account management and password-change endpoints. |
| `feedback.py` | Feedback and feedback attachment endpoints. |
| `migrations/` | The schema evolution history; old migrations must not be deleted or moved. |
| `test_*.py` | Django tests for sessions, accounts, workflows, approvals, attachments, reverts, and feedback. |
| `management/commands/seed_demo.py` | Creates synthetic data only with `TRACE_FLOW_LOCAL_DEMO=1`. |

## frontend

| File | Responsibility |
|---|---|
| `index.html` | Shell, navigation, sections, and form dialogs. |
| `app.js` | Central state, API helper, session, refresh, navigation, and module wiring. |
| `builder.js` | Workflow and graph editor. |
| `batch-management.js` | Batch edit/delete forms and conflict/revision handling. |
| `batch-views.js` | Device-oriented matrix and overview of all devices. |
| `device-workflow-views.js` | Device list, workflow list, and manager forms. |
| `feedback.js` | Sending, listing, and deleting feedback. |
| `flow-board.js` | Displays batch lanes and cards. |
| `stage-modals.js` | Approval, stage details, history, and revert. |
| `user-management.js` | User management, password changes, and scorecard. |
| `i18n.js` | Static and dynamic translation source, localStorage, RTL/LTR, and Persian digits. |
| `styles.css` | Design and responsive behavior; it is not built and is served directly by Nginx. |
| `default.conf` | Nginx, API proxy, security headers, and cache policy. |
| `Dockerfile` | Explicit asset copies; every new file must be added to its list. |

## scripts

- `init_dev_database.py`: creates a role, database, and new `.env`; stops if anything already exists.
- `seed_demo_local.py`: creates demo passwords in a secure Windows location and sends JSON to the command inside the backend.
- `smoke_browser.py`: browser scenario for registration, matrix, approval, files, edit/delete, and language.
- `smoke_users.py`: account management, password reset, deactivate/reactivate, and password-change scenario.
- `verify_demo_local.py`: checks the demo fixture, filters, matrix, overview, and layout.

## Generated files and local data

- `.env` must remain outside Git.
- The `approval-uploads` volume contains runtime data, not source.
- `__pycache__` and build/dependency directories must not be reviewed as source.
- The demo credential file is outside the repository at `%LOCALAPPDATA%/TraceFlow/demo-accounts.json`.
- When new documentation is created, check it with `git status` so that it does not remain untracked.

## Are there extra files or dead source files?

Files such as `urls.py`, `wsgi.py`, `asgi.py`, migrations, and `test_settings.py` are framework-discovered even if they have no ordinary caller, so deleting them is incorrect. `frontend/batch-card.js` is no longer used by the current version's `Dockerfile` or imports and has been removed; the card logic is in `flow-board.js` and the new views. Before deleting any file, check its imports, Docker `COPY`, route, migration dependency, and script references.
