# 4.2 Backup and Restore

[Index](../README.md) · [Previous: deployment](01-deployment.md) · [Next: verification and sample data](03-verification-and-demo.md)

## What Must Be Backed Up?

A restorable Trace Flow backup has two parts:

1. PostgreSQL: account, workflow, device, batch, approval, revert, and feedback records;
2. The file volume: the actual files under `/app/uploads`, including approval and feedback attachments.

The DB stores only metadata and file paths. A database dump without the volume shows the history but does not restore the files.

Record the following information with every backup:

- code/image version;
- backup time;
- the result of `showmigrations`;
- database, volume, and host names;
- where secrets are stored, without writing the secrets themselves to the backup index.

## Recommended Procedure

1. During a maintenance window, stop application writes and let in-flight requests finish.
2. Create a database dump; the custom format using `pg_dump -Fc` is suitable.
3. Archive the entire `approval-uploads` volume; do not copy only the files that are currently visible.
4. Record the checksum and size of each archive and keep them together as a pair.
5. Perform a test restore in a separate environment.

The name shown to the user (`name`) differs from the actual storage name; archive the path structure without changing it.

## Test Restore

1. Prepare separate, empty database and volume resources.
2. Restore the dump with `pg_restore`.
3. Extract the `/app/uploads` archive into the target volume.
4. Connect the application using the same code version; then, if you are upgrading, run the new migrations.
5. Sign in and check the following:
   - the number of several sample batches;
   - approval and revert history;
   - approval attachments;
   - feedback and its attachments;
   - downloading several files from the browser.

`/api/health/` alone does not validate a restore.

## Volume Warning

`docker compose down -v` removes the `approval-uploads` volume but leaves the external PostgreSQL instance intact. In this situation, database metadata may remain while the files are lost. Always archive the files before using `-v`.

## Retention and Security

Backups contain accounts, note text, feedback, and files that are not private under the current policy, but they are still operational data. Restrict access to the backup repository, define retention, and record test restores.