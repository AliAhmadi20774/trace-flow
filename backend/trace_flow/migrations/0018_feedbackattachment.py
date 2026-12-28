import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0017_userfeedback"),
    ]

    operations = [
        migrations.CreateModel(
            name="FeedbackAttachment",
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
                ("file", models.FileField(max_length=120, upload_to="feedback-files")),
                ("name", models.CharField(max_length=255)),
                ("size", models.PositiveBigIntegerField()),
                (
                    "feedback",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="attachments",
                        to="trace_flow.userfeedback",
                    ),
                ),
            ],
            options={"ordering": ("pk",)},
        ),
    ]
