from django.db.models import Prefetch

from .identity import person_label
from .models import Batch, Stage, StageApproval, StageRevertLog


def with_current_stages(path="stages"):
    stages = Stage.objects.filter(is_retired=False).select_related("responsible").prefetch_related("prerequisites", "responsible_users")
    return Prefetch(path, queryset=stages, to_attr="current_stages")


def batch_query():
    return Batch.objects.select_related("workflow", "device").prefetch_related(
        with_current_stages("workflow__stages"),
        Prefetch("approvals", queryset=StageApproval.objects.select_related("approved_by").prefetch_related("attachments")),
        Prefetch("reverts", queryset=StageRevertLog.objects.select_related("reverted_by").order_by("-reverted_at", "-pk")),
    )


def batch_route(batch, approvals):
    if batch.completed_route is not None:
        return batch.completed_route

    stages = batch.workflow.current_stages
    events = {item.stage_id: item for item in approvals}
    ids = {stage.pk for stage in stages}
    prerequisites = {stage.pk: {item.pk for item in stage.prerequisites.all()} & ids for stage in stages}
    referenced = set().union(*prerequisites.values())

    # Walk backward from unfinished destinations. An approved stage is a boundary:
    # a new prerequisite behind it only counts if an unfinished branch also needs it.
    required = set()
    pending = list(ids - referenced - events.keys())
    while pending:
        key = pending.pop()
        if key not in required and key not in events:
            required.add(key)
            pending.extend(prerequisites[key])

    result = []
    for stage in stages:
        event = events.get(stage.pk)
        if event:
            result.append(approved_stage(event))
        else:
            if stage.pk not in required:
                status = "skipped"
            else:
                status = "active" if prerequisites[stage.pk] <= events.keys() else "waiting"
            owners = list(stage.responsible_users.all())
            result.append({"id": stage.pk, "name": stage.name, "responsible": ", ".join(person_label(user) for user in owners) or person_label(stage.responsible), "responsible_ids": [user.pk for user in owners] or [stage.responsible_id], "status": status})
    result.extend(approved_stage(event) for event in approvals if event.stage_id not in ids)
    return {"workflow": batch.workflow.name, "status": "in_progress" if required else "completed", "stages": result}


def approved_stage(event):
    return {"id": event.stage_id, "name": event.stage_name, "responsible": event.responsible_name, "status": "approved"}


def downstream_approved_stages(batch, stage_id, approvals):
    stages = list(batch.workflow.current_stages)
    children = {stage.pk: set() for stage in stages}
    for stage in stages:
        for prerequisite in stage.prerequisites.all():
            if prerequisite.pk in children:
                children[prerequisite.pk].add(stage.pk)

    downstream_ids = set()
    pending = list(children.get(stage_id, ()))
    while pending:
        candidate = pending.pop()
        if candidate in downstream_ids:
            continue
        downstream_ids.add(candidate)
        pending.extend(children.get(candidate, ()))

    approved_ids = {approval.stage_id for approval in approvals}
    return [
        stage for stage in stages
        if stage.pk in downstream_ids and stage.pk in approved_ids
    ]


def freeze_completed(batch):
    if batch.completed_route is not None:
        return
    route = batch_route(batch, list(batch.approvals.all()))
    if route["status"] == "completed":
        batch.completed_route = route
        batch.save(update_fields=["completed_route"])
