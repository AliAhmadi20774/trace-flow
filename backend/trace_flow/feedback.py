from contextlib import ExitStack

from django.conf import settings
from django.db import transaction
from django.http import FileResponse, HttpResponse, JsonResponse
from django.urls import reverse
from django.views.decorators.http import require_http_methods, require_safe

from .api import authenticated, error, object_body, required_text, store_uploaded_files
from .identity import is_manager, person_label
from .models import FeedbackAttachment, UserFeedback

VALID_CATEGORIES = {choice[0] for choice in UserFeedback.CATEGORY_CHOICES}


def feedback_data(item, user):
    manager = is_manager(user)
    return {
        "id": item.pk,
        "author_id": item.author_id,
        "author_name": item.author_name,
        "category": item.category,
        "message": item.message,
        "created_at": item.created_at.isoformat(),
        "can_delete": manager or item.author_id == user.pk,
        "attachments": [
            {
                "id": att.pk,
                "name": att.name,
                "size": att.size,
                "url": reverse("feedback_attachment", args=[att.pk]),
            }
            for att in item.attachments.all()
        ],
    }


def parse_feedback_post(request):
    files = []
    if request.content_type == "multipart/form-data":
        category = request.POST.get("category", UserFeedback.CATEGORY_SUGGESTION)
        raw_message = request.POST.get("message", "")
        files = request.FILES.getlist("attachments")
        if len(files) > settings.APPROVAL_MAX_FILES:
            raise ValueError(f"Attach at most {settings.APPROVAL_MAX_FILES} files.")
        if any(file.size < 1 or file.size > settings.APPROVAL_MAX_FILE_BYTES for file in files):
            raise ValueError("Each attachment must be nonempty and no larger than 20 MB.")
    else:
        payload = object_body(request)
        if not payload.keys() <= {"category", "message"}:
            raise ValueError("One or more feedback fields are not supported.")
        category = payload.get("category", UserFeedback.CATEGORY_SUGGESTION)
        raw_message = payload.get("message")

    if not isinstance(category, str) or category not in VALID_CATEGORIES:
        raise ValueError("Select a valid feedback category.")
    message = required_text(raw_message, "Feedback message", limit=2000)
    message.encode("utf-8")
    return category, message, files


@authenticated
@require_http_methods(["GET", "POST"])
def feedback_collection(request):
    manager = is_manager(request.user)
    if request.method == "GET":
        qs = (UserFeedback.objects.all() if manager else UserFeedback.objects.filter(author=request.user)).prefetch_related("attachments")
        return JsonResponse({
            "items": [feedback_data(item, request.user) for item in qs[:200]],
            "is_manager": manager,
        })

    try:
        if int(request.META.get("CONTENT_LENGTH") or 0) > settings.APPROVAL_MAX_REQUEST_BYTES:
            return error("The feedback upload is too large.", 413)
        category, message, files = parse_feedback_post(request)
    except UnicodeEncodeError:
        return error("Feedback message must contain valid text.")
    except ValueError as exc:
        return error(str(exc))

    try:
        with ExitStack() as cleanup:
            with transaction.atomic():
                item = UserFeedback.objects.create(
                    author=request.user,
                    author_name=person_label(request.user),
                    category=category,
                    message=message,
                )
                store_uploaded_files(
                    files,
                    lambda name, size: FeedbackAttachment(feedback=item, size=size, name=name),
                    cleanup,
                )
                saved = UserFeedback.objects.prefetch_related("attachments").get(pk=item.pk)
                data = feedback_data(saved, request.user)
            cleanup.pop_all()
    except OSError:
        return error("The attachment could not be stored. Feedback was not saved.", 503)
    return JsonResponse(data, status=201)


@authenticated
@require_http_methods(["DELETE"])
def feedback_detail(request, feedback_id):
    if feedback_id > 2**63 - 1:
        return error("Feedback entry not found.", 404)
    manager = is_manager(request.user)
    with transaction.atomic():
        item = UserFeedback.objects.select_for_update().filter(pk=feedback_id).first()
        if item is None:
            return error("Feedback entry not found.", 404)
        if not manager and item.author_id != request.user.pk:
            return error("You do not have permission to delete this feedback entry.", 403)
        item.delete()
    return HttpResponse(status=204)


@authenticated
@require_safe
def download_feedback_attachment(request, attachment_id):
    if attachment_id > 2**63 - 1:
        return error("Attachment not found.", 404)
    attachment = FeedbackAttachment.objects.select_related("feedback").filter(pk=attachment_id).first()
    if attachment is None:
        return error("Attachment not found.", 404)
    if not is_manager(request.user) and attachment.feedback.author_id != request.user.pk:
        return error("You do not have permission to access this attachment.", 403)
    try:
        file = attachment.file.open("rb")
    except FileNotFoundError:
        return error("Attachment not found.", 404)
    response = FileResponse(file, as_attachment=True, filename=attachment.name, content_type="application/octet-stream")
    response["X-Content-Type-Options"] = "nosniff"
    return response
