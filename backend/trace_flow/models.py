from django.conf import settings
from django.db import models, transaction
from django.db.models.functions import Lower
from django.db.models.signals import post_delete
from django.dispatch import receiver


class Workflow(models.Model):
    name = models.CharField(max_length=120)
    revision = models.PositiveIntegerField(default=1)


class Stage(models.Model):
    workflow = models.ForeignKey(Workflow, on_delete=models.CASCADE, related_name="stages")
    name = models.CharField(max_length=120)
    position = models.PositiveIntegerField()
    responsible = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    responsible_users = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="assigned_stages", blank=True)
    prerequisites = models.ManyToManyField("self", symmetrical=False, related_name="successors", blank=True)
    is_retired = models.BooleanField(default=False)

    class Meta:
        ordering = ("position",)
        constraints = [models.UniqueConstraint(fields=("workflow", "position"), condition=models.Q(is_retired=False), name="unique_live_stage_position")]


class Device(models.Model):
    name = models.CharField(max_length=120)
    default_workflow = models.ForeignKey(Workflow, on_delete=models.PROTECT, null=True, blank=True, related_name="default_devices")
    legacy_code = models.CharField(max_length=64, blank=True, default="", editable=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("name",)
        constraints = [models.UniqueConstraint(Lower("name"), name="unique_device_name")]


class Batch(models.Model):
    address = models.CharField(max_length=512)
    quantity = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)
    legacy_product = models.CharField(max_length=120, blank=True, default="", editable=False)
    legacy_production_ended_at = models.DateTimeField(null=True, blank=True, editable=False)
    workflow = models.ForeignKey(Workflow, on_delete=models.PROTECT)
    device = models.ForeignKey(Device, on_delete=models.PROTECT, related_name="batches")
    completed_route = models.JSONField(null=True, blank=True, default=None)
    deleted_at = models.DateTimeField(null=True, blank=True, default=None)
    revision = models.PositiveIntegerField(default=1)

    class Meta:
        constraints = [models.CheckConstraint(condition=models.Q(quantity__gte=1), name="positive_batch_quantity")]


class StageApproval(models.Model):
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name="approvals")
    stage = models.ForeignKey(Stage, on_delete=models.PROTECT)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    stage_name = models.CharField(max_length=120)
    approver_name = models.CharField(max_length=150)
    responsible_name = models.CharField(max_length=150, blank=True, default="")
    approved_at = models.DateTimeField(auto_now_add=True)
    note = models.TextField(max_length=2000, blank=True)

    class Meta:
        ordering = ("approved_at", "pk")
        constraints = [models.UniqueConstraint(fields=("batch", "stage"), name="one_approval_per_batch_stage")]


class StageRevertLog(models.Model):
    batch = models.ForeignKey(Batch, on_delete=models.CASCADE, related_name="reverts")
    stage = models.ForeignKey(Stage, on_delete=models.PROTECT)
    reverted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    stage_name = models.CharField(max_length=120)
    reverter_name = models.CharField(max_length=150)
    previous_approver_name = models.CharField(max_length=150)
    previous_approved_at = models.DateTimeField()
    reverted_at = models.DateTimeField(auto_now_add=True)
    reason = models.TextField(max_length=2000, blank=True)

    class Meta:
        ordering = ("reverted_at", "pk")


class ApprovalAttachment(models.Model):
    approval = models.ForeignKey(StageApproval, on_delete=models.CASCADE, related_name="attachments")
    file = models.FileField(upload_to="approval-files", max_length=120)
    name = models.CharField(max_length=255)
    size = models.PositiveBigIntegerField()

    class Meta:
        ordering = ("pk",)


@receiver(post_delete, sender=ApprovalAttachment)
def delete_attachment_file(sender, instance, using, **kwargs):
    if instance.file.name:
        path, storage = instance.file.name, instance.file.storage
        transaction.on_commit(lambda: storage.delete(path), using=using, robust=True)


class UserFeedback(models.Model):
    CATEGORY_SUGGESTION = "suggestion"
    CATEGORY_BUG = "bug"
    CATEGORY_COMMENT = "comment"
    CATEGORY_CHOICES = (
        (CATEGORY_SUGGESTION, "Suggestion"),
        (CATEGORY_BUG, "Bug report"),
        (CATEGORY_COMMENT, "Comment"),
    )

    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="feedback_entries"
    )
    author_name = models.CharField(max_length=150)
    category = models.CharField(max_length=24, choices=CATEGORY_CHOICES, default=CATEGORY_SUGGESTION)
    message = models.TextField(max_length=2000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-pk")


class FeedbackAttachment(models.Model):
    feedback = models.ForeignKey(UserFeedback, on_delete=models.CASCADE, related_name="attachments")
    file = models.FileField(upload_to="feedback-files", max_length=120)
    name = models.CharField(max_length=255)
    size = models.PositiveBigIntegerField()

    class Meta:
        ordering = ("pk",)


@receiver(post_delete, sender=FeedbackAttachment)
def delete_feedback_attachment_file(sender, instance, using, **kwargs):
    if instance.file.name:
        path, storage = instance.file.name, instance.file.storage
        transaction.on_commit(lambda: storage.delete(path), using=using, robust=True)
