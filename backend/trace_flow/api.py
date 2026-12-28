import json
from contextlib import ExitStack
from functools import wraps
from graphlib import CycleError, TopologicalSorter
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.db import IntegrityError, transaction
from django.http import FileResponse, HttpResponse, JsonResponse
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods, require_safe

from .identity import can_manage_batches, can_manage_users, is_manager, person_label
from .models import ApprovalAttachment, Batch, Device, Stage, StageApproval, StageRevertLog, Workflow
from .routing import batch_query, batch_route, downstream_approved_stages, freeze_completed, with_current_stages


def error(message, status=400):
    return JsonResponse({"error": message}, status=status)


def object_body(request):
    try:
        payload = json.loads(request.body)
    except (ValueError, UnicodeDecodeError):
        payload = None
    if not isinstance(payload, dict):
        raise ValueError("Expected a JSON object.")
    return payload


def required_text(value, label, limit=120):
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit or "\x00" in value:
        raise ValueError(f"{label} must contain 1 to {limit} characters.")
    return value.strip()


def authenticated(view):
    @wraps(view)
    def wrapper(request, *args, **kwargs):
        if not request.user.is_authenticated:
            return error("Sign in to continue.", 401)
        return view(request, *args, **kwargs)

    return never_cache(wrapper)


@never_cache
@ensure_csrf_cookie
@require_http_methods(["GET", "POST", "DELETE"])
def session(request):
    if request.method == "DELETE":
        logout(request)
        return HttpResponse(status=204)
    if request.method == "POST":
        try:
            payload = object_body(request)
        except ValueError as exc:
            return error(str(exc))
        username, password = payload.get("username"), payload.get("password")
        if not isinstance(username, str) or not isinstance(password, str):
            return error("Username and password are required.")
        user = authenticate(request, username=username, password=password)
        if user is None:
            return error("Invalid username or password.", 401)
        login(request, user)
    user = request.user
    signed_in = user.is_authenticated
    role = None
    if signed_in:
        role = "manager" if is_manager(user) else "expert"
    return JsonResponse({
        "user": user.get_username() if signed_in else None,
        "user_id": user.pk if signed_in else None,
        "role": role,
        "can_manage_users": can_manage_users(user),
    })


@authenticated
@require_http_methods(["GET"])
def users(request):
    active_users = get_user_model().objects.filter(is_active=True).order_by("username")
    return JsonResponse({"users": [
        {"id": user.pk, "username": user.get_username()} for user in active_users
    ]})


def workflow_data(workflow):
    stages = workflow.current_stages
    positions = {stage.pk: index for index, stage in enumerate(stages)}
    return {
        "id": workflow.pk,
        "name": workflow.name,
        "revision": workflow.revision,
        "stages": [
            {
                "id": stage.pk, "name": stage.name, "responsible": ", ".join(person_label(user) for user in stage.responsible_users.all()) or person_label(stage.responsible),
                "responsible_id": stage.responsible_id,
                "responsible_ids": [user.pk for user in stage.responsible_users.all()] or [stage.responsible_id],
                "requires": sorted(positions[item.pk] for item in stage.prerequisites.all() if item.pk in positions),
            }
            for stage in stages
        ],
    }


def workflow_query():
    return Workflow.objects.prefetch_related(with_current_stages())


def clean_stages(stages, *, editing=False):
    if not isinstance(stages, list) or not 1 <= len(stages) <= 50:
        raise ValueError("Add between 1 and 50 stages.")
    cleaned = []
    for stage in stages:
        if not isinstance(stage, dict):
            raise ValueError("Each stage must be an object.")
        name = required_text(stage.get("name"), "Stage name")
        owners = stage.get("responsible_ids", [stage.get("responsible_id")])
        if not isinstance(owners, list) or not owners or any(type(owner) is not int or not 0 < owner <= 2**63 - 1 for owner in owners):
            raise ValueError("Select a responsible user for each stage.")
        requires = stage.get("requires", [])
        if not isinstance(requires, list) or any(type(i) is not int or not 0 <= i < len(stages) for i in requires):
            raise ValueError("A prerequisite must refer to a stage in this workflow.")
        stage_id = stage.get("id")
        if stage_id is not None and (not editing or type(stage_id) is not int or not 0 < stage_id <= 2**63 - 1):
            raise ValueError("Invalid existing stage ID.")
        cleaned.append((stage_id, name, sorted(set(owners)), sorted(set(requires))))
    try:
        tuple(TopologicalSorter({i: requires for i, (_, _, _, requires) in enumerate(cleaned)}).static_order())
    except CycleError as exc:
        raise ValueError("Stages cannot depend on each other in a cycle.") from exc
    return cleaned


def workflow_input(payload, *, editing=False):
    name = required_text(payload.get("name"), "Workflow name")
    stages = clean_stages(payload.get("stages"), editing=editing)
    owners = {owner for _, _, owner_ids, _ in stages for owner in owner_ids}
    if get_user_model().objects.filter(pk__in=owners, is_active=True).count() != len(owners):
        raise ValueError("Each responsible user must be active.")
    return name, stages


def save_stages(workflow, drafts, existing):
    # Retire old positions first so stages can swap positions without breaking uniqueness.
    Stage.objects.filter(workflow=workflow, is_retired=False).update(is_retired=True)
    ordered, updated, new = [], [], []
    for index, (stage_id, title, owner_ids, _) in enumerate(drafts):
        stage = existing[stage_id] if stage_id is not None else Stage(workflow=workflow)
        stage.name, stage.responsible_id, stage.position, stage.is_retired = title, owner_ids[0], index, False
        (updated if stage_id is not None else new).append(stage)
        ordered.append(stage)
    if updated:
        Stage.objects.bulk_update(updated, ["name", "responsible", "position", "is_retired"])
    if new:
        Stage.objects.bulk_create(new)
    for stage, (_, _, _, requires) in zip(ordered, drafts, strict=True):
        stage.prerequisites.set([ordered[i] for i in requires])
    for stage, (_, _, owner_ids, _) in zip(ordered, drafts, strict=True):
        stage.responsible_users.set(owner_ids)


@authenticated
@require_http_methods(["GET", "POST"])
def workflows(request):
    if request.method == "GET":
        return JsonResponse({"workflows": [workflow_data(item) for item in workflow_query().order_by("name", "id")]})
    if not is_manager(request.user):
        return error("Only managers can create or edit workflows.", 403)
    try:
        name, stages = workflow_input(object_body(request))
    except ValueError as exc:
        return error(str(exc))
    with transaction.atomic():
        workflow = Workflow.objects.create(name=name)
        save_stages(workflow, stages, {})
    return JsonResponse(workflow_data(workflow_query().get(pk=workflow.pk)), status=201)


@authenticated
@require_http_methods(["PUT", "DELETE"])
def edit_workflow(request, workflow_id):
    if workflow_id > 2**63 - 1:
        return error("Workflow not found.", 404)
    if not is_manager(request.user):
        return error("Only managers can edit or delete workflows.", 403)
    if request.method == "DELETE":
        with transaction.atomic():
            workflow = Workflow.objects.select_for_update().filter(pk=workflow_id).first()
            if workflow is None:
                return error("Workflow not found.", 404)
            if workflow.default_devices.exists() or Batch.objects.filter(workflow=workflow).exists():
                return error("This workflow is assigned to a device or batch and cannot be deleted.", 409)
            workflow.delete()
        return HttpResponse(status=204)
    try:
        payload = object_body(request)
        revision = payload.get("revision")
        if type(revision) is not int or revision < 1:
            raise ValueError("A valid workflow revision is required.")
        name, stages = workflow_input(payload, editing=True)
    except ValueError as exc:
        return error(str(exc))

    with transaction.atomic():
        workflow = Workflow.objects.select_for_update().filter(pk=workflow_id).first()
        if workflow is None:
            return error("Workflow not found.", 404)
        if workflow.revision != revision:
            return error("This workflow changed since you opened it. Reload the saved version before trying again.", 409)
        existing = workflow.stages.filter(is_retired=False).in_bulk()
        retained = [stage_id for stage_id, _, _, _ in stages if stage_id is not None]
        if len(set(retained)) != len(retained) or not set(retained) <= existing.keys():
            return error("A stage must belong to this workflow and may only be included once.")

        # Block approvals before changing the route; registering a batch takes the workflow lock.
        affected = batch_query().select_for_update(of=("self",)).filter(
            workflow_id=workflow.pk, completed_route__isnull=True,
        ).order_by("pk")
        for batch in affected:
            freeze_completed(batch)  # Includes legacy batches completed before route snapshots existed.
        save_stages(workflow, stages, existing)
        workflow.name = name
        workflow.revision += 1
        workflow.save(update_fields=["name", "revision"])
        for batch in batch_query().filter(workflow_id=workflow.pk, completed_route__isnull=True):
            freeze_completed(batch)
        result = workflow_data(workflow_query().get(pk=workflow.pk))
    return JsonResponse(result)


def device_data(device):
    return {
        "id": device.pk,
        "name": device.name,
        "workflow_id": device.default_workflow_id,
        "workflow": device.default_workflow.name if device.default_workflow_id else None,
    }


@authenticated
@require_http_methods(["GET", "POST"])
def devices(request):
    if request.method == "GET":
        return JsonResponse({"devices": [device_data(device) for device in Device.objects.filter(is_active=True)]})
    if not is_manager(request.user):
        return error("Only managers can create devices.", 403)
    try:
        payload = object_body(request)
        if not set(payload) <= {"name", "workflow_id"} or "name" not in payload:
            raise ValueError("Provide the device name and optional workflow assignment.")
        name = required_text(payload.get("name"), "Device name")
        workflow_id = payload.get("workflow_id")
        if workflow_id is not None:
            workflow_id = batch_reference(workflow_id, "workflow")
    except ValueError as exc:
        return error(str(exc))
    try:
        with transaction.atomic():
            workflow = Workflow.objects.filter(pk=workflow_id).first() if workflow_id else None
            if workflow_id and workflow is None:
                return error("Select an existing workflow.")
            device = Device.objects.create(name=name, default_workflow=workflow)
    except IntegrityError:
        if Device.objects.filter(name__iexact=name).exists():
            return error("That device name is already in use.", 409)
        raise
    return JsonResponse(device_data(device), status=201)


@authenticated
@require_http_methods(["PATCH", "DELETE"])
def update_device(request, device_id):
    if not is_manager(request.user):
        return error("Only managers can edit or delete devices.", 403)
    if request.method == "DELETE":
        with transaction.atomic():
            device = Device.objects.select_for_update().filter(pk=device_id, is_active=True).first()
            if device is None:
                return error("Device not found.", 404)
            if device.batches.exists():
                return error("This device has batches and cannot be deleted.", 409)
            device.delete()
        return HttpResponse(status=204)
    try:
        payload = object_body(request)
        if set(payload) - {"name", "workflow_id"} or not ({"name", "workflow_id"} & set(payload)):
            raise ValueError("Provide the device name and/or workflow assignment.")
        name = required_text(payload.get("name"), "Device name") if "name" in payload else None
        workflow_id = payload.get("workflow_id") if "workflow_id" in payload else None
        if workflow_id is not None:
            workflow_id = batch_reference(workflow_id, "workflow")
    except ValueError as exc:
        return error(str(exc))
    with transaction.atomic():
        device = Device.objects.select_for_update().filter(pk=device_id, is_active=True).first()
        if device is None:
            return error("Device not found.", 404)
        workflow = Workflow.objects.filter(pk=workflow_id).first() if workflow_id else None
        if workflow_id and workflow is None:
            return error("Select an existing workflow.")
        if "workflow_id" in payload and workflow_id != device.default_workflow_id and device.batches.exists():
            return error("This device has batches, so its workflow can no longer be changed.", 409)
        if name is not None:
            device.name = name
        if "workflow_id" in payload:
            device.default_workflow = workflow
        try:
            device.save(update_fields=["name", "default_workflow"] if "workflow_id" in payload else ["name"])
        except IntegrityError:
            return error("That device name is already in use.", 409)
    return JsonResponse(device_data(device))


def batch_data(batch):
    approvals = list(batch.approvals.all())
    reversions = list(batch.reverts.all()[:20])
    return {
        "id": batch.pk, "address": batch.address, "quantity": batch.quantity,
        "created_at": batch.created_at.isoformat(), "device": device_data(batch.device),
        "workflow_id": batch.workflow_id, "revision": batch.revision,
        "deleted_at": batch.deleted_at.isoformat() if batch.deleted_at else None,
        **batch_route(batch, approvals),
        "history": [
            {"id": event.pk, "stage": event.stage_name, "stage_id": event.stage_id,
             "approved_by": event.approver_name, "approved_by_id": event.approved_by_id,
             "approved_by_username": event.approved_by.get_username(),
             "approved_at": event.approved_at.isoformat(), "note": event.note,
             "attachments": [
                 {"name": item.name, "size": item.size, "url": reverse("approval_attachment", args=[item.pk])}
                 for item in event.attachments.all()
             ]}
            for event in approvals
        ],
        "reversions": [
            {"id": item.pk, "stage": item.stage_name, "stage_id": item.stage_id,
             "reverted_by": item.reverter_name, "reverted_by_username": item.reverted_by.get_username(),
             "previous_approver": item.previous_approver_name,
             "reason": item.reason, "reverted_at": item.reverted_at.isoformat()}
            for item in reversions
        ],
    }


def batch_reference(value, label):
    if type(value) is not int or not 0 < value <= 2**63 - 1:
        raise ValueError(f"Select an existing {label}.")
    return value


def batch_input(payload):
    address = required_text(payload.get("address"), "Batch address", 512)
    try:
        address.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValueError("The batch address must contain valid text.") from exc
    quantity = payload.get("quantity")
    if type(quantity) is not int or not 1 <= quantity <= 2**31 - 1:
        raise ValueError("Quantity must be a positive whole number within the supported range.")
    return address, quantity, batch_reference(payload.get("device_id"), "device")


@authenticated
@require_http_methods(["GET", "POST"])
def batches(request):
    if request.method == "GET":
        visible = batch_query().filter(deleted_at__isnull=True).order_by("-id")
        return JsonResponse({"batches": [batch_data(item) for item in visible]})
    if not can_manage_batches(request.user):
        return error("Only managers can add batches.", 403)
    try:
        payload = object_body(request)
        address, quantity, device_id = batch_input(payload)
        requested_workflow_id = payload.get("workflow_id")
        if requested_workflow_id is not None:
            requested_workflow_id = batch_reference(requested_workflow_id, "workflow")
    except ValueError as exc:
        return error(str(exc))
    with transaction.atomic():
        device = Device.objects.filter(pk=device_id, is_active=True).first()
        if device is None:
            return error("Select an existing device.")
        workflow_id = device.default_workflow_id or requested_workflow_id
        if workflow_id is None:
            return error("Assign a default workflow to this device before registering a batch.")
        if device.default_workflow_id and requested_workflow_id and requested_workflow_id != device.default_workflow_id:
            return error("This device is assigned to a different workflow.", 409)
        workflow = Workflow.objects.select_for_update().filter(pk=workflow_id).first()
        if workflow is None:
            return error("Select an existing workflow.")
        batch = Batch.objects.create(address=address, quantity=quantity, workflow=workflow, device=device)
        result = batch_data(batch_query().get(pk=batch.pk))
    return JsonResponse(result, status=201)


def revert_reason(request):
    if not request.body or not request.body.strip():
        return ""
    payload = object_body(request)
    raw = payload.get("reason", "")
    if not isinstance(raw, str) or len(raw) > 2000 or "\x00" in raw:
        raise ValueError("Reason must be text with at most 2000 characters.")
    raw.encode("utf-8")
    return raw.strip()


@authenticated
@require_http_methods(["POST"])
def revert_stage(request, batch_id, stage_id):
    if max(batch_id, stage_id) > 2**63 - 1:
        return error("Batch or stage not found.", 404)
    try:
        reason = revert_reason(request)
    except UnicodeEncodeError:
        return error("The reason must contain valid text.")
    except ValueError as exc:
        return error(str(exc))

    with transaction.atomic():
        batch = batch_query().select_for_update(of=("self",)).filter(pk=batch_id, deleted_at__isnull=True).first()
        if batch is None:
            return error("Batch or stage not found.", 404)
        stage = next((item for item in batch.workflow.current_stages if item.pk == stage_id), None)
        if stage is None:
            return error("Batch or stage not found.", 404)

        approvals = list(batch.approvals.all())
        events = {item.stage_id: item for item in approvals}
        approval = events.get(stage_id)
        if approval is None:
            return error("This stage has not been approved yet.", 409)

        downstream = downstream_approved_stages(batch, stage_id, approvals)
        responsible_ids = set(stage.responsible_users.values_list("pk", flat=True)) or {stage.responsible_id}
        if not is_manager(request.user):
            if request.user.pk not in responsible_ids or approval.approved_by_id != request.user.pk:
                return error("Only the user who approved this stage or a manager can revert it.", 403)
            if downstream:
                return error("A later stage has already been approved. Only a manager can revert this stage.", 409)

        target_ids = {stage.pk, *(item.pk for item in downstream)}
        target_stages = [item for item in batch.workflow.current_stages if item.pk in target_ids]
        reverter_name = person_label(request.user)
        StageRevertLog.objects.bulk_create([
            StageRevertLog(
                batch=batch,
                stage=item,
                stage_name=item.name,
                reverted_by=request.user,
                reverter_name=reverter_name,
                previous_approver_name=events[item.pk].approver_name,
                previous_approved_at=events[item.pk].approved_at,
                reason=reason,
            )
            for item in target_stages
        ])
        StageApproval.objects.filter(batch=batch, stage_id__in=target_ids).delete()
        if batch.completed_route is not None:
            batch.completed_route = None
            batch.save(update_fields=["completed_route"])
        updated = batch_query().get(pk=batch.pk)
        result = batch_data(updated)
    return JsonResponse(result)


@authenticated
@require_http_methods(["GET", "PUT", "DELETE"])
def batch_detail(request, batch_id):
    if batch_id > 2**63 - 1:
        return error("Batch not found.", 404)
    if request.method == "GET":
        batch = batch_query().filter(pk=batch_id, deleted_at__isnull=True).first()
        return JsonResponse(batch_data(batch)) if batch is not None else error("Batch not found.", 404)
    if not can_manage_batches(request.user):
        return error("Only managers can edit or delete batches.", 403)
    if request.method == "DELETE":
        with transaction.atomic():
            batch = Batch.objects.select_for_update().filter(pk=batch_id).first()
            if batch is None:
                return error("Batch not found.", 404)
            batch.delete()
        return HttpResponse(status=204)
    return edit_batch(request, batch_id)


def edit_batch(request, batch_id):
    try:
        payload = object_body(request)
        address, quantity, device_id = batch_input(payload)
        revision = payload.get("revision")
        if type(revision) is not int or revision < 1:
            raise ValueError("A valid batch revision is required.")
        workflow_id = batch_reference(payload["workflow_id"], "workflow") if "workflow_id" in payload else None
    except ValueError as exc:
        return error(str(exc))

    with transaction.atomic():
        target_device = Device.objects.filter(pk=device_id, is_active=True).first()
        # Match the lock order of the workflow editor before assigning a batch to a route.
        if workflow_id is not None:
            if not Workflow.objects.select_for_update().filter(pk=workflow_id).exists():
                return error("Select an existing workflow.")
        elif target_device is not None and target_device.default_workflow_id is not None:
            Workflow.objects.select_for_update().filter(pk=target_device.default_workflow_id).exists()
        batch = Batch.objects.select_for_update().filter(pk=batch_id, deleted_at__isnull=True).first()
        if batch is None:
            return error("Batch not found.", 404)
        if batch.revision != revision:
            return error("This batch changed since you opened it. Reopen the editor and try again.", 409)
        if target_device is None:
            return error("Select an existing device.")
        is_locked = batch.completed_route is not None or batch.approvals.exists()
        if batch.device_id != device_id:
            if is_locked:
                return error("The device cannot change after an approval or completion.", 409)
            if workflow_id is None:
                if target_device.default_workflow_id is None:
                    return error("Assign a default workflow to this device before moving a batch to it.")
                workflow_id = target_device.default_workflow_id
            elif target_device.default_workflow_id and workflow_id != target_device.default_workflow_id:
                return error("This device is assigned to a different workflow.", 409)
            batch.device_id = device_id
        if workflow_id is not None and batch.workflow_id != workflow_id:
            if is_locked:
                return error("The workflow cannot change after an approval or completion.", 409)
            batch.workflow_id = workflow_id
        batch.address, batch.quantity = address, quantity
        batch.revision += 1
        batch.save(update_fields=["address", "quantity", "device", "workflow", "revision"])
        result = batch_data(batch_query().get(pk=batch_id))
    return JsonResponse(result)



def approval_input(request):
    files = []
    if request.content_type == "multipart/form-data":
        note = request.POST.get("note", "")
        files = request.FILES.getlist("attachments")
        if len(files) > settings.APPROVAL_MAX_FILES:
            raise ValueError(f"Attach at most {settings.APPROVAL_MAX_FILES} files per stage.")
        if any(file.size < 1 or file.size > settings.APPROVAL_MAX_FILE_BYTES for file in files):
            raise ValueError("Each attachment must be nonempty and no larger than 20 MB.")
    else:
        note = object_body(request).get("note", "")
    if not isinstance(note, str) or len(note) > 2000 or "\x00" in note:
        raise ValueError("The note must be text of at most 2000 characters.")
    note.encode("utf-8")
    return note.strip(), files


def store_uploaded_files(files, make_attachment, cleanup):
    for upload in files:
        leaf = upload.name.replace("\\", "/").rsplit("/", 1)[-1]
        name = "".join(char for char in leaf if char.isprintable()).strip() or "attachment"
        attachment = make_attachment(name=name, size=upload.size)
        attachment.file.save(uuid4().hex, upload, save=False)
        cleanup.callback(attachment.file.storage.delete, attachment.file.name)
        attachment.save()


def store_approval_files(approval, files, cleanup):
    store_uploaded_files(
        files,
        lambda name, size: ApprovalAttachment(approval=approval, size=size, name=name),
        cleanup,
    )


@authenticated
@require_http_methods(["POST"])
def approve_stage(request, batch_id, stage_id):
    if max(batch_id, stage_id) > 2**63 - 1:
        return error("Batch or stage not found.", 404)
    try:
        if int(request.META.get("CONTENT_LENGTH") or 0) > settings.APPROVAL_MAX_REQUEST_BYTES:
            return error("The approval upload is too large.", 413)
        note, files = approval_input(request)
    except UnicodeEncodeError:
        return error("The note must contain valid text.")
    except ValueError as exc:
        return error(str(exc))

    try:
        with ExitStack() as cleanup:
            with transaction.atomic():
                # Serialize approvals on the same batch before evaluating prerequisites.
                batch = batch_query().select_for_update(of=("self",)).filter(pk=batch_id, deleted_at__isnull=True).first()
                if batch is None:
                    return error("Batch or stage not found.", 404)
                stage = next((stage for stage in batch.workflow.current_stages if stage.pk == stage_id), None)
                if stage is None:
                    return error("Batch or stage not found.", 404)
                responsible_ids = set(stage.responsible_users.values_list("pk", flat=True)) or {stage.responsible_id}
                if not is_manager(request.user) and request.user.pk not in responsible_ids:
                    return error("Only the stage owner or a manager can approve this stage.", 403)
                route = batch_route(batch, list(batch.approvals.all()))
                status = next((item["status"] for item in route["stages"] if item["id"] == stage_id), None)
                if status == "approved":
                    return error("This stage has already been approved.", 409)
                if status == "skipped" or route["status"] == "completed":
                    return error("This stage is not required for this batch.", 409)
                if status != "active":
                    return error("Approve all prerequisite stages first.", 409)

                approval = StageApproval.objects.create(
                    batch=batch, stage=stage, stage_name=stage.name, approved_by=request.user,
                    approver_name=person_label(request.user), responsible_name=person_label(stage.responsible), note=note,
                )
                store_approval_files(approval, files, cleanup)
                updated = batch_query().get(pk=batch.pk)
                freeze_completed(updated)
                result = batch_data(updated)
            cleanup.pop_all()  # The database commit succeeded; retain the stored files.
    except OSError:
        return error("The attachment could not be stored. No approval was recorded.", 503)
    return JsonResponse(result, status=201)


@authenticated
@require_safe
def download_attachment(request, attachment_id):
    if attachment_id > 2**63 - 1:
        return error("Attachment not found.", 404)
    attachment = ApprovalAttachment.objects.filter(pk=attachment_id).first()
    if attachment is None:
        return error("Attachment not found.", 404)
    try:
        file = attachment.file.open("rb")
    except FileNotFoundError:
        return error("Attachment not found.", 404)
    response = FileResponse(file, as_attachment=True, filename=attachment.name, content_type="application/octet-stream")
    response["X-Content-Type-Options"] = "nosniff"
    return response
