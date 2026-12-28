from django.conf import settings
from django.db import migrations


def clear_display_names(apps, schema_editor):
    app_label, model_name = settings.AUTH_USER_MODEL.split(".")
    User = apps.get_model(app_label, model_name)
    User.objects.exclude(first_name="", last_name="").update(first_name="", last_name="")


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0013_stage_responsible_users"),
    ]

    operations = [
        migrations.RunPython(clear_display_names, migrations.RunPython.noop),
    ]
