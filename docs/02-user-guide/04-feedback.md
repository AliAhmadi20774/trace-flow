# 2.4 Feedback and suggestions

[Contents](../README.md) · [Previous: Accounts and permissions](03-accounts-and-permissions.md) · [Next: Language and interface](05-language-and-interface.md)

## Submitting feedback

Any signed-in user can open the dialog with the **Feedback** button in the top bar. Categories:

- `suggestion` — suggestion;
- `bug` — bug report;
- `comment` — comment.

The text is required and can contain at most 2,000 characters. Up to 5 files are accepted, each up to 20 MiB, with a total request limit of 102 MiB.

## Access

- On GET, an expert sees only their own feedback;
- A manager sees all team feedback;
- The author can delete their own feedback;
- A manager can delete any feedback;
- A manager can see all feedback files; an expert can download only files attached to their own feedback;
- When an account is deleted, `author` can become null, but the `author_name` snapshot remains.

This section has no reply, status, or triage workflow; the current model only supports submitting, displaying, and deleting feedback.

## Technical model

`UserFeedback` is the main record, and `FeedbackAttachment` stores its files. Deleting feedback also deletes its related files, and file cleanup is scheduled after the transaction commits.

The API routes are documented in [API reference](../03-technical-reference/05-api.md), and the implementation is in `backend/trace_flow/feedback.py`.