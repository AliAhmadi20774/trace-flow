# 4.2 Backup and Restore

[Index](../README.md) · [Previous: Deployment](01-deployment.md) · [Next: Verification and demo data](03-verification-and-demo.md)

A recoverable backup includes both PostgreSQL and the attachment files from the same point in time. A database backup alone contains attachment metadata and paths, not the files.

| Component | What to retain |
| --- | --- |
| PostgreSQL | A logical backup of the Trace Flow database, for example with `pg_dump -Fc`, and the information needed to provision the database role and permissions at the destination. |
| Attachment files | A complete archive of `/app/uploads` in the backend, mounted from the Compose volume keyed as `approval-uploads`. Confirm the actual volume name in your environment. |
| Release information | Code version, applied migrations, backup timestamp, database and volume names, and where to retrieve private configuration from your secrets store. |

## Take a Consistent Backup

1. Pause application and API writes during a maintenance window. Let in-flight requests finish.
2. Dump the operational database and archive the entire attachment volume.
3. Check both archives, record the backup timestamp and application version, and store the pair in a controlled location. Resume service when the backup is complete.

Stored file names differ from the names shown to users. Preserve the directory structure and actual file names when archiving or copying. Backups can contain operational data, account names, and uploaded files.

## Rehearse a Restore

1. Prepare an empty database and volume in an isolated environment. The application role needs read and write access to the restored data.
2. Restore the dump with `pg_restore` and extract the matching attachment archive into the target volume. The backend process needs to read the files and write to the upload path. The current image runs as UID `10001`.
3. Connect the same application version to the restored data. If you are upgrading, validate the restore before running the new version's migrations.
4. Verify sign-in, sample batch counts and approval history, and download several files. Record the results. The `/api/health/` response alone cannot validate the restore.

`docker compose down -v` removes the Compose volume. The external PostgreSQL database remains, so running this command can leave database records without their files.
