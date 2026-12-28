import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0015_backfill_stage_responsible_users"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="StageRevertLog",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("stage_name", models.CharField(max_length=120)),
                ("reverter_name", models.CharField(max_length=150)),
                ("previous_approver_name", models.CharField(max_length=150)),
                ("previous_approved_at", models.DateTimeField()),
                ("reverted_at", models.DateTimeField(auto_now_add=True)),
                ("reason", models.TextField(blank=True, max_length=2000)),
                (
                    "batch",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="reverts",
                        to="trace_flow.batch",
                    ),
                ),
                (
                    "reverted_by",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "stage",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.PROTECT,
                        to="trace_flow.stage",
                    ),
                ),
            ],
            options={"ordering": ("reverted_at", "pk")},
        ),
    ]
