from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0012_batch_created_at"),
    ]

    operations = [
        migrations.AddField(
            model_name="stage",
            name="responsible_users",
            field=models.ManyToManyField(blank=True, related_name="assigned_stages", to=settings.AUTH_USER_MODEL),
        ),
    ]
