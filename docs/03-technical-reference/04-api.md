# 3.5 API reference

[Table of contents](../README.md) · [Previous: Route calculation](03-routing.md) · [Next: Migrations](05-migrations.md)

All endpoints start with `/api/` and end with `/`. The normal body is JSON; upload endpoints also accept `multipart/form-data`. IDs are integers.

## Session, CSRF, and errors

First:

```http
GET /api/session/
```

This request creates the `csrftoken` cookie. For `POST`, `PUT`, `PATCH`, and `DELETE`, send the same cookie value in the following header:

```http
X-CSRFToken: <csrftoken>
```

Login can rotate the CSRF token; read the new cookie after login. Authentication uses the session cookie.

Error responses usually look like this:

```json
{"error": "Invalid input."}
```

Common codes: `400` invalid input, `401` not logged in, `403` permission or CSRF, `404` record/file not found, `409` state or revision conflict, `413` request too large, `503` storage error, and `204` success with no body.

## Endpoint list

| Method and path | Access | Success |
|---|---|---|
| `GET /api/health/` | public | `200`, `{"status":"ok"}`; HTTP process only |
| `GET /api/session/` | public | session state and CSRF cookie |
| `POST /api/session/` | public + CSRF | login with `username`, `password` |
| `DELETE /api/session/` | session + CSRF | logout, `204` |
| `POST /api/session/password/` | logged-in user | change password with `current_password`, `password` |
| `GET /api/users/` | logged-in user | active users for assignment |
| `GET /api/user-management/` | active manager | all accounts |
| `POST /api/user-management/` | active manager | create account |
| `PATCH /api/user-management/<user_id>/` | active manager | permitted user password/status/role |
| `DELETE /api/user-management/<user_id>/` | active manager | delete an expert without references |
| `GET /api/workflows/` | logged-in user | current workflows |
| `POST /api/workflows/` | manager | create workflow |
| `PUT /api/workflows/<workflow_id>/` | manager | edit with `revision` |
| `DELETE /api/workflows/<workflow_id>/` | manager | delete if it has no device/batch |
| `GET /api/devices/` | logged-in user | active devices |
| `POST /api/devices/` | manager | create device |
| `PATCH /api/devices/<device_id>/` | manager | change name and/or workflow |
| `DELETE /api/devices/<device_id>/` | manager | delete if it has no batches |
| `GET /api/batches/` | logged-in user | non-deleted batches without pagination |
| `POST /api/batches/` | active manager | register batch |
| `GET /api/batches/<batch_id>/` | logged-in user | batch, stages, and history |
| `PUT /api/batches/<batch_id>/` | active manager | edit with `revision` |
| `DELETE /api/batches/<batch_id>/` | active manager | hard-delete batch and dependencies |
| `POST /api/batches/<batch_id>/stages/<stage_id>/approve/` | stage owner or manager | approval and updated batch |
| `POST /api/batches/<batch_id>/stages/<stage_id>/revert/` | authorized approver or manager | new approval/reversion state |
| `GET /api/attachments/<attachment_id>/` | logged-in user | approval file |
| `GET /api/feedback/` | logged-in user | the expert's feedback or all feedback for a manager |
| `POST /api/feedback/` | logged-in user | feedback with JSON or multipart |
| `DELETE /api/feedback/<feedback_id>/` | author or manager | delete feedback |
| `GET /api/feedback/attachments/<attachment_id>/` | author or manager | feedback file |

## Session response

```json
{"user":"ali","user_id":12,"role":"expert","can_manage_users":false}
```

A manager receives `role: "manager"` and `can_manage_users: true`. A logged-out user receives null for `user`, `user_id`, and `role`, and false for `can_manage_users`.

## workflow

```json
{
  "name": "Pump quality control",
  "stages": [
    {"name": "Pressure test", "responsible_ids": [12, 13]},
    {"name": "Inspection", "responsible_ids": [14]},
    {"name": "Packaging", "responsible_ids": [15], "requires": [0, 1]}
  ]
}
```

`requires` is zero-based within the same array, and its default is `[]`. `responsible_ids` requires at least one active ID; a single `responsible_id` is accepted for compatibility. The name can contain up to 120 characters, and stages range from 1 to 50.

For `PUT`, send the current `revision` and the IDs of retained stages. A new stage has no `id`, and a deleted stage is removed from the array. An old revision returns `409`. Each stage in the response includes `responsible`, `responsible_id`, `responsible_ids`, and `requires`.

## device and batch

```json
{"name":"Test line 1","workflow_id":7}
```

```json
{"address":"WP-1404-021","quantity":24,"device_id":7}
```

After trimming, `address` must be between 1 and 512 characters, and `quantity` must be between 1 and `2147483647`. If the device has a default workflow, the submitted workflow must match it. In a batch edit, `revision` is required; an explicit workflow change is allowed only before the first approval and completion.

A batch includes `id`, `address`, `quantity`, `created_at`, `device`, `workflow_id`, `revision`, `deleted_at`, `workflow`, `status`, `stages`, `history`, and `reversions`.

## Approval and files

Without a file:

```json
{"note":"The pressure is within the permitted range."}
```

For an upload, send the multipart fields `note` and multiple `attachments`. `note` can contain up to 2,000 characters, with a maximum of 5 files, 20 MiB per file, and a 102 MiB request. A `waiting`, `skipped`, `approved`, or out-of-route stage returns a `409`/`404` error.

Each history entry includes `id`, `stage`, `stage_id`, `approved_by`, `approved_by_id`, `approved_by_username`, `approved_at`, `note`, and `attachments`. An attachment includes `name`, `size`, and `url`.

## Revert

```json
{"reason":"The test needed to be repeated."}
```

The body is optional, and `reason` can contain up to 2,000 characters. The response is the complete new batch. `reversions` includes the stage, actor, previous approver, reason, and revert time.

## Feedback

```json
{"category":"suggestion","message":"A quick filter would be useful."}
```

`category` must be one of `suggestion`, `bug`, or `comment`. A manager's GET returns up to 200 items; an expert receives only their own records. An item includes the ID, author snapshot, category, message, `created_at`, `can_delete`, and attachments.
