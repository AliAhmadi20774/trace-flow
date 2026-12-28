from django.http import JsonResponse
from django.urls import path
from django.views.decorators.http import require_safe

from . import accounts, api, feedback


@require_safe
def health(request):
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("api/health/", health, name="health"),
    path("api/session/", api.session, name="session"),
    path("api/session/password/", accounts.change_password, name="change_password"),
    path("api/users/", api.users, name="users"),
    path("api/user-management/", accounts.user_management, name="user_management"),
    path("api/user-management/<int:user_id>/", accounts.update_user, name="update_user"),
    path("api/workflows/", api.workflows, name="workflows"),
    path("api/workflows/<int:workflow_id>/", api.edit_workflow, name="edit_workflow"),
    path("api/batches/", api.batches, name="batches"),
    path("api/batches/<int:batch_id>/", api.batch_detail, name="batch_detail"),
    path("api/devices/", api.devices, name="devices"),
    path("api/devices/<int:device_id>/", api.update_device, name="update_device"),
    path("api/batches/<int:batch_id>/stages/<int:stage_id>/approve/", api.approve_stage, name="approve_stage"),
    path("api/batches/<int:batch_id>/stages/<int:stage_id>/revert/", api.revert_stage, name="revert_stage"),
    path("api/attachments/<int:attachment_id>/", api.download_attachment, name="approval_attachment"),
    path("api/feedback/", feedback.feedback_collection, name="feedback_collection"),
    path("api/feedback/<int:feedback_id>/", feedback.feedback_detail, name="feedback_detail"),
    path("api/feedback/attachments/<int:attachment_id>/", feedback.download_feedback_attachment, name="feedback_attachment"),
]