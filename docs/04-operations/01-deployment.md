# 4.1 Deployment and Configuration

[Index](../README.md) · [Previous: API](../03-technical-reference/04-api.md) · [Next: backup and restore](02-backup-and-restore.md)

## Deployment Architecture

`compose.yaml` contains two services:

- `backend`: Django/Gunicorn on internal port `8000`;
- `frontend`: Nginx on container port `80`, exposed by default at `127.0.0.1:8080` on the host.

PostgreSQL runs outside this Compose project, and the backend must connect to an external network named `shared-postgres-network`. This project defines the `approval-uploads` volume and keeps `/app/uploads` there.

This pattern is suitable for offline environments: as long as the images, PostgreSQL, and required dependencies are present on the target system, the runtime does not need Internet access.

## Environment Variables

| Variable | Purpose |
|---|---|
| `DJANGO_SECRET_KEY` | Required; an independent secret for each installation. |
| `POSTGRES_DB` | Database name; defaults to `trace_flow`. |
| `POSTGRES_USER` | Database role. |
| `POSTGRES_PASSWORD` | Role password; keep it in a secret file. |
| `POSTGRES_HOST` / `POSTGRES_PORT` | PostgreSQL destination; Compose defaults to `shared-postgres-postgres-1:5432`. |
| `DJANGO_DEBUG` | Set to `0` in production. |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated allowed hosts. |
| `CSRF_TRUSTED_ORIGINS` | Full origins with scheme and, when needed, port. |
| `TRACE_FLOW_LOCAL_DEMO` | Local demo only; set to `0` in production. |
| `FRONTEND_BIND` | Nginx port binding; defaults to `127.0.0.1:8080`. |
| `SECURE_SSL_REDIRECT` | Set to `0` for offline HTTP; enable only after HTTPS is configured. |
| `SESSION_COOKIE_SECURE` | Set to `1` for public HTTPS; set to `0` for offline HTTP. |
| `CSRF_COOKIE_SECURE` | Set to `1` for public HTTPS; set to `0` for offline HTTP. |
| `SECURE_HSTS_SECONDS` | Set only after HTTPS is confirmed; defaults to `0`. |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS` / `SECURE_HSTS_PRELOAD` | Optional HSTS options. |

## Release Bundle for a Fully Offline Environment

Building the image from `backend/Dockerfile` requires access to a registry for the base image and to PyPI for `pip install`. Therefore, on a network-connected build host:

1. Obtain the source and verified dependencies;
2. Pull the `python:3.13-slim` and `nginx:alpine` base images in advance and preferably record their digests;
3. Build the final images;
4. Export the images with `docker save`, together with the source commit, digests, `.env.example`, the migration list, and checksums;
5. Transfer the bundle to the target system and import it with `docker load`;
6. Do not use `docker compose build --pull` on the target, because it requires a registry, unless an internal registry is available.

The release bundle must include: the exact source commit or archive, image digests, migration state, the deployment runbook, backup/restore instructions, file checksums, and the previous rollback version. Do not put the real `.env` file or passwords in a public bundle or repository.

## Deployment on the Target System

1. Transfer the approved images or source to the target system.
2. Check the external network:

```sh
docker network inspect shared-postgres-network
```

3. Place the target PostgreSQL instance on the same network and prepare the database and role.
4. Create the target `.env` from `.env.example`; enter the real secret and password.
5. Validate Compose:

```sh
docker compose config --quiet
```

6. Build the images. If the target has no Internet access, use images transferred in advance; `--pull` may fail in an offline environment.

```sh
docker compose build
```

7. Run migrations before exposing the services publicly:

```sh
docker compose run --rm backend python manage.py migrate --noinput
```

8. Start the services and check their status:

```sh
docker compose up -d
docker compose ps
docker compose logs --tail 100 backend frontend
```

9. Test the frontend URL, login, batch reading, and, when applicable, file downloads.

## HTTPS and Health

The bundled Nginx listens on HTTP. For an offline HTTP installation:

- `SECURE_SSL_REDIRECT=0`;
- `SESSION_COOKIE_SECURE=0`;
- `CSRF_COOKIE_SECURE=0`;
- set `CSRF_TRUSTED_ORIGINS` to match the internal origin.

For HTTPS, set the secure cookies to `1` and add the exact HTTPS origin. Do not enable HSTS until the complete setup has been tested.

## Current Security Boundaries

- The current Nginx is HTTP-only and does not terminate TLS; a trusted edge or reverse proxy must be placed in front of it for a real network.
- `nosniff`, `DENY`, and `same-origin` headers are enabled, but CSP, rate limiting, and resource limits are not defined in Compose.
- Uploads are not scanned for malware or restricted by an allowlist; larger environments should add a quota, disk-space monitoring, and, when needed, antivirus protection.
- The current PostgreSQL configuration has no explicit `sslmode` or certificate policy; if the database is on a separate host, its TLS and firewall must be defined separately.
- `AUTH_PASSWORD_VALIDATORS=[]` in both normal and demo modes; password validation has no restrictions.

The backend healthcheck only calls `/api/health/`. A healthy container alone does not prove that PostgreSQL, migrations, or media are healthy.

## Deployment Rollback

Before a release, record the previous image version, a PostgreSQL dump, and a volume archive. If the new release has a problem:

1. Stop writes;
2. Restore the previous image;
3. Roll back the code only if the schema is compatible;
4. If a destructive migration has run, restore the backup;
5. Recheck login, batches, and downloads.

Migration rollback is not automatic or risk-free and must be designed separately for each migration.

## Common Errors

| Symptom | First check |
|---|---|
| External network cannot be found | The existence of `shared-postgres-network` and the PostgreSQL connection. |
| Frontend reports an upstream error | `docker compose ps` and the logs. |
| Health is good but login fails | Database host/port/credentials and migrations. |
| `403` on a write | CSRF cookie, origin, host, and role. |
| `413` for a file | Nginx limit and the 102 MiB request limit. |
| `503` for a file | Volume space, permissions, and write access to `/app/uploads`. |