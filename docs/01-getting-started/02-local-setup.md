# 1.2 Local Setup

[Index](../README.md) · [Previous: Overview](01-overview.md) · [Next: Workflows and devices](../02-user-guide/01-workflows-and-devices.md)

## Prerequisites

Docker and Compose must be running. The repository starts only the `frontend` and `backend` services; PostgreSQL must already be available. The default is the `shared-postgres-postgres-1` container on the external `shared-postgres-network` network. If you use a different PostgreSQL host, update its address and port. The external network declared in Compose must still exist. Host Python is required only for running scripts from `scripts`.

Run the following commands from the repository root.

## Prepare the Database and Environment

Choose the path that matches your setup:

- If neither the `trace_flow` database nor its role exists in the shared PostgreSQL instance, run `python scripts/init_dev_database.py`. The script generates credentials and refuses to proceed if the local `.env`, the database, or the role already exists.
- If the database and role already exist, copy the [example configuration](../../.env.example) to `.env` if needed. Set `DJANGO_SECRET_KEY` and the PostgreSQL name, credentials, host, and port. If you already have a `.env`, update it in place. Keep credentials out of the repository.

Demo mode is off by default. Set `TRACE_FLOW_LOCAL_DEMO=1` only in an isolated local environment for the scenarios described in [verification and demo data](../04-operations/03-verification-and-demo.md).

## Start and Sign In

```sh
docker compose build
docker compose run --rm backend python manage.py migrate --noinput
docker compose up -d
docker compose exec backend python manage.py createsuperuser
```

Open `http://127.0.0.1:8080/` and sign in with the account you created. With the default configuration, only Nginx is published on the host. The `http://127.0.0.1:8080/api/health/` endpoint should return `{"status":"ok"}`. Sign in as well to verify the database connection.

For a first walkthrough, open **Devices → Manage workflows**, create a stage, and assign yourself to it. Create a device using that workflow, register a batch, and approve the stage from the matrix.

## Everyday Commands

| Task | Command |
| --- | --- |
| Show service status | `docker compose ps` |
| Read recent logs | `docker compose logs --tail 100 backend frontend` |
| Stop the application | `docker compose down` |

A normal Compose shutdown keeps the shared PostgreSQL database and the attachment volume. The `-v` option removes the attachment volume. See [deployment](../04-operations/01-deployment.md) for help with networking, configuration, and health checks.
