# 4.4 Troubleshooting

[Index](../README.md) · [Previous: verification and sample data](03-verification-and-demo.md)

## General Investigation Order

1. `docker compose ps`
2. `docker compose logs --tail 200 backend frontend`
3. `GET /api/health/`
4. Check `.env` without displaying secrets
5. `showmigrations trace_flow`
6. Login and perform one operational GET
7. Check the volume and file permissions

## Error Table

| Symptom | Likely causes | Action |
|---|---|---|
| The page does not open | Frontend is down or the bind port is occupied | Check `docker compose ps` and `FRONTEND_BIND`. |
| Nginx returns `502` | Backend is unhealthy or there is a proxy-network problem | Check the frontend/backend logs and internal health. |
| Health is `ok` but login fails | Database, credentials, or migrations | Check the environment and backend logs and run `migrate --plan`. |
| `403` on POST | CSRF or role | Check the cookie, `X-CSRFToken`, origin, and role. |
| `403` on approval | The user is not responsible for the stage | Check `responsible_ids` and the session role. |
| `409` on workflow | Stale revision or cycle | Reload the latest version and fix the prerequisites. |
| `409` on device | The device has a batch | Workflow assignment is locked after a batch is registered. |
| `409` on batch edit | Stale revision or an earlier approval | GET the batch again and reopen the form. |
| `413` for a file | The request is larger than 102 MiB | Check the file count/size and `client_max_body_size`. |
| `503` on upload | Storage write failure | Check free space, the volume mount, and permissions. |
| File metadata exists but download fails | The volume file was deleted or is incomplete | Check the volume backup and restore pair. |
| Old text appears in the browser | Asset cache or an old import version | Check the exact asset URL and container contents, then increase the cache fingerprint. |
| A browser test cannot find a locator | The locale does not match the test text | Set the locale explicitly or make the locator bilingual. |

## Information Required for a Bug Report

For a traceable report, without sending a secret or password, record:

- commit/image version;
- endpoint and method;
- status code and error text;
- user role;
- whether the error occurs in the browser, in a direct API call, or in both;
- a summarized `docker compose ps` output;
- the relevant log section with credentials and sensitive data removed.