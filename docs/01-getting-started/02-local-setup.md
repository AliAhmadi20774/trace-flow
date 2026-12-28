# 1.2 Local setup

[Contents](../README.md) · [Previous: Understanding the product](01-overview.md) · [Next: First full run](03-first-run.md)

## Prerequisites

- Docker and Docker Compose;
- access to an existing PostgreSQL instance;
- a Docker network named `shared-postgres-network`;
- Python on the host system if running scripts from `scripts` outside the container;
- Playwright and Microsoft Edge for browser tests.

`compose.yaml` runs only the `backend` and `frontend` services. PostgreSQL is not part of this Compose setup and must already be available on the external network. The default host is `shared-postgres-postgres-1`, and the default port is `5432`.

## Preparing the database and `.env`

Run this from the project root:

```sh
python scripts/init_dev_database.py
```

This script runs only when `.env` does not exist and a role or database named `trace_flow` has not already been created. On success, it generates a random PostgreSQL password and `DJANGO_SECRET_KEY`. If the target database already exists, do not run the script; create `.env` manually from [.env.example](../../.env.example).

Required minimum values:

```env
DJANGO_SECRET_KEY=<secret-unique-to-this-installation>
POSTGRES_DB=trace_flow
POSTGRES_USER=trace_flow
POSTGRES_PASSWORD=<database-password>
POSTGRES_HOST=shared-postgres-postgres-1
POSTGRES_PORT=5432
DJANGO_DEBUG=0
DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1
TRACE_FLOW_LOCAL_DEMO=0
FRONTEND_BIND=127.0.0.1:8080
SECURE_SSL_REDIRECT=0
SESSION_COOKIE_SECURE=0
CSRF_COOKIE_SECURE=0
```

Do not commit `.env`. Do not write passwords or secrets in documentation or chat output.

## Building and starting the services

```sh
docker compose config --quiet
docker compose build
docker compose run --rm backend python manage.py migrate --noinput
docker compose up -d
docker compose exec backend python manage.py createsuperuser
```

Then open:

```text
http://127.0.0.1:8080/
```

Sign in with the account you created. The following endpoint should return `{"status":"ok"}`:

```text
http://127.0.0.1:8080/api/health/
```

This response only shows that the backend returned an HTTP response. To verify the database, also sign in and try reading data.

## Stopping and inspecting the services

```sh
docker compose ps
docker compose logs --tail 100 backend frontend
docker compose down
```

`docker compose down` does not remove the external database and normally keeps the volume for attached files. Running `docker compose down -v` removes the `approval-uploads` volume; create a backup first.

## Demo mode note

Demo mode is only for a separate local environment:

```env
TRACE_FLOW_LOCAL_DEMO=1
```

This value only enables running `seed_demo`. `AUTH_PASSWORD_VALIDATORS=[]` in both normal and demo modes, so password validation has no restrictions. Do not enable `TRACE_FLOW_LOCAL_DEMO=1` in a real environment. Details and fixture limitations are described in [verification and demo data](../04-operations/03-verification-and-demo.md).