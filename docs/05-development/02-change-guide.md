# 5.2 Change and Maintenance Guide

[Index](../README.md) · [Previous: testing](01-testing.md)

## Changing the Domain

1. Turn the behavioral rule into a testable example.
2. Review the model and migration.
3. Change backend validation and permissions before the UI.
4. Align the serializer/response and frontend state with the new contract.
5. Add the existing-case test and the prohibited-case test.
6. Update the user guide, API, data model, and migration reference.

## Changing a Single Responsible User to Multiple Responsible Users

In this project, `responsible` remains legacy and `responsible_users` is the source of truth for the set. Any change in this area must search all producers, serializers, permissions, the builder, owner display, and fixtures. Test both success for an assigned user and rejection of a non-owner, as well as manager approval.

## Changing a Workflow in Use

- Keep retained stages by ID;
- do not overwrite previous approvals;
- retire deleted stages;
- check `revision` to prevent stale writes;
- keep the route of a completed batch frozen;
- test an in-progress batch and a completed batch separately.

## Changing Frontend Files

The frontend has no build step, and `frontend/Dockerfile` explicitly copies the file list. After adding a module:

- add it to the Dockerfile;
- check the import in `app.js` or the relevant importer;
- increase the HTML and import version query strings monotonically;
- recreate the new container;
- check the URL and served asset content from inside the service or in the browser.

Changing only `app.js` may leave an old child module in the cache. Never lower the existing version.

## Changing the Language

`frontend/i18n.js` is the translation source. Every new string must:

- have an exact English key;
- be used consistently in static markup and dynamic renderers;
- cover `placeholder`, `aria-label`, `title`, and errors as well;
- localize numbers and dates in Persian;
- render with Latin user-entered values in a separate span.

## Deleting Data

Deleting the current batch is permanent; if deletion semantics change, update the API, UI, migration cleanup, fixture, tests, and this documentation at the same time. For audit records, the safe default is deactivation or retaining history unless a business need explicitly requires hard delete.

## PR/Commit Checklist

- [ ] The change scope is limited and clear.
- [ ] No secret or credential is in the diff.
- [ ] New migrations are tracked.
- [ ] A successful case and a prohibited case have been added.
- [ ] `git diff --check` passes.
- [ ] The documentation and its links are up to date.
- [ ] Locale and cache behavior have been checked.
- [ ] Previous uncommitted changes have not been mixed into this task.