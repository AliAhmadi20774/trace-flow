# 4.1 Deployment and Configuration

[Index](../README.md) · [Previous: API reference](../03-technical-reference/04-api.md) · [Next: Backup and restore](02-backup-and-restore.md)

[Compose](../../compose.yaml) starts two services: Nginx and Django/Gunicorn. PostgreSQL and the external `shared-postgres-network` network must exist before deployment. PostgreSQL data lives outside this project. The backend mounts the `approval-uploads` volume at `/app/uploads`.

## Environment Variables

Start with [.env.example](../../.env.example). Use an independent `DJANGO_SECRET_KEY` and PostgreSQL password for production. Keep the configuration in a private environment file.

| Variable | Purpose and defaults |
| --- | --- |
| `DJANGO_SECRET_KEY` | Required for Django startup. Use a separate value for each environment. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Database, role, and password. The example uses `trace_flow` for the database and role. |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Compose defaults to `shared-postgres-postgres-1:5432`. Django run directly defaults to `127.0.0.1:5433`. |
| `DJANGO_DEBUG` | Set to `0` in production. |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated hostnames. Include the public host and `127.0.0.1` for the internal Compose health check. |
| `CSRF_TRUSTED_ORIGINS` | Comma-separated trusted origins with scheme and, if needed, port, such as `https://trace.example.com`. |
| `TRACE_FLOW_LOCAL_DEMO` | Set to `0` in production. Setting it to `1` disables Django's password validators and permits demo seeding. |
| `FRONTEND_BIND` | Host address and port for Nginx. Default: `127.0.0.1:8080`. |
| `SECURE_SSL_REDIRECT` | Enables HTTP-to-HTTPS redirects in Django. Default: `0`. Check the forwarded scheme and health check before enabling it. |
| `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE` | Set both to `1` for public HTTPS. The local HTTP example uses `0`. |
| `SECURE_HSTS_SECONDS` | Defaults to `0`. Set after verifying HTTPS. |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD` | Optional Django settings. Disabled by default and omitted from the example file. |

## HTTPS and Health Checks

The bundled Nginx listens on HTTP and sets `X-Forwarded-Proto` from its own connection's `$scheme`. If TLS terminates at an upstream proxy and Nginx receives HTTP, the original HTTPS scheme does not reach Django. The backend health check also sends HTTP directly to `127.0.0.1:8000`.

To use the bundled files behind a TLS proxy, redirect HTTP at the edge. Keep `SECURE_SSL_REDIRECT=0`, set both secure-cookie flags to `1`, and add the exact HTTPS origin to `CSRF_TRUSTED_ORIGINS`. Restrict direct access to the internal HTTP service to trusted traffic. To handle redirects or HSTS in Django instead, first configure trusted forwarding of the original scheme and test the internal health check. You can also manage HSTS at the TLS proxy.

## Release

Prepare the configuration, then run [verification](03-verification-and-demo.md) and take a [backup](02-backup-and-restore.md). From the repository root:

```sh
docker compose config --quiet
docker compose build --pull
docker compose run --rm backend python manage.py migrate --noinput
docker compose up -d
docker compose ps
```

From the public URL, verify that the frontend loads, `/api/health/` responds, you can sign in, and the batches display. The health endpoint does not verify PostgreSQL or attachment storage. Download an existing attachment if one is available.

## Troubleshooting

| Symptom | First check |
| --- | --- |
| External network not found | Confirm that `shared-postgres-network` exists and that the PostgreSQL container has joined it. |
| Frontend does not start or reports an upstream error | Check `docker compose ps` and `docker compose logs --tail 100 backend frontend`. Verify backend health, allowed hosts, and any HTTPS redirects that affect the health check. |
| Health works but login or batch reads fail | Check the PostgreSQL host, port, credentials, applied migrations, and backend logs. |
| A write returns `403` | For browser requests, verify the domain, origin, CSRF cookie, and HTTPS. For a stage approval, also verify the stage assignment or manager role. |
| A file returns `413` or `503` | Check proxy request limits, the per-file limit, free space, and write access to the attachment volume. |
