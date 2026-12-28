import json
from datetime import timedelta
import sys

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from trace_flow.api import save_stages
from trace_flow.identity import person_label
from trace_flow.models import Batch, Device, StageApproval, Workflow
from trace_flow.routing import batch_query, freeze_completed


PEOPLE = ("2", "3", "4", "5", "6")
DEVICES = (
    "خط تست فشار پمپ",
    "میز تست برق و عملکرد",
    "ایستگاه بازرسی نهایی",
    "خط بسته‌بندی و ارسال",
)
ROUTES = (
    ("پمپ آب خانگی یک اسب", (
        ("تست فشار و نشتی", 0, []),
        ("کنترل برق و عملکرد", 1, [0]),
        ("بازرسی نهایی", 2, [1]),
        ("بسته‌بندی و برچسب‌گذاری", 3, [2]),
        ("آماده‌سازی ارسال", 4, [3]),
    )),
    ("پمپ آب بشقابی دو اسب", (
        ("تست دبی و فشار", 1, []),
        ("بازرسی ظاهری", 3, [0]),
        ("کنترل کیفیت نهایی", 2, [1]),
        ("بسته‌بندی صنعتی", 0, [2]),
        ("ثبت آماده‌سازی ارسال", 4, [3]),
    )),
    ("پمپ تقویت فشار ساختمان", (
        ("تست نشتی بدنه", 3, []),
        ("آزمون عملکرد موتور", 1, [0]),
        ("کنترل لرزش و صدا", 0, [1]),
        ("تأیید نهایی کیفیت", 2, [2]),
        ("تحویل به انبار", 4, [3]),
    )),
)
NOTES = (
    "نمونه‌گیری انجام شد؛ فشار و نشتی در محدوده مجاز است.",
    "جریان مصرفی، صدای موتور و جهت چرخش بررسی شد.",
    "بدنه، پلاک مشخصات و اقلام همراه با سفارش مطابقت دارد.",
    "کارت گارانتی، برچسب مشخصات و بسته‌بندی کنترل شد.",
    "بچ برای تحویل به انبار و ارسال آماده است.",
)
BATCH_PREFIX = "WP-1404-"


class Command(BaseCommand):
    help = "Create realistic synthetic water-pump demo records without modifying existing records. Credentials are read from stdin."

    def handle(self, *args, **options):
        if not settings.LOCAL_DEMO:
            raise CommandError("Demo seeding is restricted to the local demo configuration.")
        try:
            passwords = json.load(sys.stdin)
        except (ValueError, TypeError) as exc:
            raise CommandError("Provide a password mapping on stdin.") from exc
        if not isinstance(passwords, dict) or any(not isinstance(passwords.get(name), str) or not passwords[name]
                                                  for name in PEOPLE):
            raise CommandError("Each demo user needs a nonempty password.")
        created = self.seed(passwords)
        self.stdout.write(json.dumps(created, ensure_ascii=False))

    @transaction.atomic
    def seed(self, passwords):
        created = {"users": 0, "devices": 0, "workflows": 0, "batches": 0, "approvals": 0}
        people = []
        users = get_user_model().objects
        for username in PEOPLE:
            user = users.filter(username=username).first()
            if user is None:
                user = users.create_user(username=username, password=passwords[username])
                created["users"] += 1
            elif user.is_staff or user.is_superuser:
                raise CommandError("A reserved demo username belongs to an administrator; no records were created.")
            people.append(user)

        devices, routes = [], []
        for name in DEVICES:
            device, new = Device.objects.get_or_create(name__iexact=name, defaults={"name": name})
            created["devices"] += new
            devices.append(device)
        for title, stages in ROUTES:
            route, new = Workflow.objects.get_or_create(name=title)
            if new:
                save_stages(route, [(None, label, [people[owner].pk], needs) for label, owner, needs in stages], {})
                created["workflows"] += 1
            routes.append(route)

        for device, route_index in zip(devices, (0, 1, 2, 0), strict=True):
            if device.default_workflow_id != routes[route_index].pk:
                device.default_workflow = routes[route_index]
                device.save(update_fields=["default_workflow"])

        now = timezone.now().replace(second=0, microsecond=0)
        approval_counts = (0, 2, 1, 4, 5, 0, 3, 3, 5, 2, 1, 4)
        for index in range(24):
            workflow_index = 0 if index < 12 else 1 if index < 18 else 2
            workflow = routes[workflow_index]
            ended = now - timedelta(hours=5 + 3 * (23 - index))
            if workflow_index == 0:
                device = devices[(index % 2) * 3]
            else:
                device = devices[workflow_index]
            batch, new = Batch.objects.get_or_create(address=f"{BATCH_PREFIX}{index + 1:03}", defaults={
                "quantity": 12 + (index * 7) % 48,
                "device": device,
                "workflow": workflow,
            })
            if not new:
                continue
            created["batches"] += 1
            steps = list(workflow.stages.filter(is_retired=False).select_related("responsible").prefetch_related("prerequisites"))
            actual = [(stage.name, sorted(parent.position for parent in stage.prerequisites.all())) for stage in steps]
            expected = [(label, needs) for label, _, needs in ROUTES[workflow_index][1]]
            if actual != expected:
                continue
            count = approval_counts[index % len(approval_counts)]
            for position, stage in enumerate(steps[:count]):
                approver = people[(index + position + 1) % len(people)]
                event = StageApproval.objects.create(
                    batch=batch, stage=stage, approved_by=approver, stage_name=stage.name,
                    responsible_name=person_label(stage.responsible), approver_name=person_label(approver),
                    note=NOTES[position],
                )
                StageApproval.objects.filter(pk=event.pk).update(approved_at=ended + timedelta(minutes=40 * (position + 1)))
                created["approvals"] += 1
            freeze_completed(batch_query().get(pk=batch.pk))
        return created
