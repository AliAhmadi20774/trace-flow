# 3.4 API Reference

[Index](../README.md) · [Previous: Route calculation](03-routing.md) · [Next: Deployment](../04-operations/01-deployment.md)

Routes are defined in [urls.py](../../backend/trace_flow/urls.py). Each route starts with `/api/` and ends with a slash. IDs in paths and request bodies are integers. Standard request bodies use JSON; uploads use `multipart/form-data`.

## Sessions, CSRF, and Errors

First call `GET /api/session/` to obtain the `csrftoken` cookie. Keep the cookies and send the current `csrftoken` value in the `X-CSRFToken` header on `POST`, `PUT`, `PATCH`, and `DELETE`. Login can rotate the token, so read the cookie again after signing in. Subsequent requests authenticate with the session cookie. The browser frontend uses the same origin as the API.

Application errors are usually JSON objects such as `{"error":"Invalid input."}`. CSRF failures and some Django or Nginx responses may have other formats. `400` indicates invalid input, `401` a missing session or failed login, `403` insufficient permission or CSRF failure, `404` an unavailable record, and `409` a conflict with the current state. `204` has no response body.

## Routes

| Method and path | Access | Success response |
| --- | --- | --- |
| `GET /api/health/` | Public | `200`, `{"status":"ok"}`. Checks the HTTP service. |
| `GET /api/session/` | Public | `200`, session state and a CSRF cookie. |
| `POST /api/session/` | Public with CSRF | `200`, sign-in with `username` and `password`. |
| `DELETE /api/session/` | CSRF required | `204`, sign-out. |
| `POST /api/session/password/` | Session | `204`, changes the current account password with `current_password` and `password`. |
| `GET /api/users/` | Session | `200`, `{"users":[…]}` with `id` and `username` for active users. |
| `GET /api/user-management/` | Active manager | `200`, `{"users":[…]}` for active and inactive accounts, with `is_active` and `is_manager`. |
| `POST /api/user-management/` | Active manager | `201`, new expert account with `username` and `password`. |
| `PATCH /api/user-management/<user_id>/` | Active manager | `200`, updates `password` or `is_active` for an expert. |
| `DELETE /api/user-management/<user_id>/` | Active manager | `204`, deletes an expert if no stage assignment or approval references the account. |
| `GET /api/workflows/` | Session | `200`, `{"workflows":[…]}` with current stages only. |
| `POST /api/workflows/` | Manager | `201`, created workflow. |
| `PUT /api/workflows/<workflow_id>/` | Manager | `200`, updated workflow. Requires `revision`. |
| `DELETE /api/workflows/<workflow_id>/` | Manager | `204`, workflow deleted if no device or batch refers to it. |
| `GET /api/devices/` | Session | `200`, `{"devices":[…]}` for active devices. |
| `POST /api/devices/` | Manager | `201`, device created with `name` and optional `workflow_id`. |
| `PATCH /api/devices/<device_id>/` | Manager | `200`, changes `name` or `workflow_id`. Use `null` to clear the assignment. |
| `DELETE /api/devices/<device_id>/` | Manager | `204`, active device deleted if it has no batches. |
| `GET /api/batches/` | Session | `200`, `{"batches":[…]}` in descending ID order without pagination. |
| `POST /api/batches/` | Active manager | `201`, registered batch. |
| `GET /api/batches/<batch_id>/` | Session | `200`, batch with stages and history. |
| `PUT /api/batches/<batch_id>/` | Active manager | `200`, updated batch. Requires `revision`. |
| `DELETE /api/batches/<batch_id>/` | Active manager | `204`, permanently removes the batch, approvals, and attachments. |
| `POST /api/batches/<batch_id>/stages/<stage_id>/approve/` | Stage assignee or manager | `201`, full batch after approval. |
| `GET /api/attachments/<attachment_id>/` | Session | `200`, binary body with `Content-Disposition: attachment`. |

The health and attachment routes also accept `HEAD`. A session response contains `user`, `user_id`, `role`, and `can_manage_users`. A signed-in account has role `manager` or `expert`. A signed-out response has `null` for `user`, `user_id`, and `role`, and `false` for `can_manage_users`.

## Create or Edit a Workflow

This example creates two independent stages and one dependent stage:

```json
{
  "name": "Pump release",
  "stages": [
    {"name": "Pressure test", "responsible_ids": [12, 13]},
    {"name": "Inspection", "responsible_ids": [14]},
    {"name": "Packing", "responsible_ids": [15], "requires": [0, 1]}
  ]
}
```

`requires` contains zero-based indexes into the same `stages` array. It defaults to an empty list. `responsible_ids` must contain at least one active user ID; the server also accepts a single `responsible_id` for compatibility. Names can have up to 120 characters and a workflow must have 1 to 50 stages.

For `PUT`, send the current workflow `revision` and the existing `id` of every retained stage. Omit `id` for a new stage and omit a removed stage from the array. The response has `id`, `name`, `revision`, and `stages`. Each stage has `id`, `name`, `responsible`, `responsible_id`, `responsible_ids`, and `requires`. A stale revision returns `409`.

## Devices and Batches

A standard batch registration body:

```json
{"address":"WP-1404-021","quantity":24,"device_id":7}
```

After trimming, `address` must contain 1 to 512 characters. `quantity` must be an integer from 1 to 2,147,483,647. `workflow_id` is optional on `POST`. If the device has a default workflow, a supplied ID must match it. If the device has no default, an explicit existing workflow ID is accepted. The browser form does not offer that option.

On `PUT`, include `revision` with the three standard fields. An explicit change to `workflow_id` is allowed only before the first approval and before completion. Changing the device by itself leaves the workflow unchanged.

A device object includes `id`, `name`, `workflow_id`, and `workflow`. A batch response includes `id`, `address`, `quantity`, `created_at`, the `device` object, `workflow_id`, `revision`, `deleted_at`, the `workflow` name, `status`, `stages`, and `history`. Each stage has `id`, `name`, `responsible`, and `status`. A current unapproved stage can also have `responsible_ids`; clients should treat it as optional.

## Approvals and Attachments

Send JSON `{"note":"Pressure verified"}` or `{}` for approval without files. For uploads, send multipart form data with an optional `note` field and repeated `attachments` parts. Limits are 2,000 characters per note, five nonempty files, 20 MiB per file, and 102 MiB per request. An oversized request can return `413` and a storage failure can return `503`. A duplicate approval or a waiting or unneeded stage returns `409`. A stage outside the current workflow returns `404`.

Each `history` entry includes `id`, `stage`, `stage_id`, `approved_by`, `approved_by_username`, `approved_at`, `note`, and `attachments`. Each attachment has `name`, `size` in bytes, and a download `url`. Timestamps use ISO 8601.
