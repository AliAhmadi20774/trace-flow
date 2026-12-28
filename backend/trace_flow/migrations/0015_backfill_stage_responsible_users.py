from django.db import migrations


def backfill_responsible_users(apps, schema_editor):
    Stage = apps.get_model("trace_flow", "Stage")
    through = Stage.responsible_users.through
    alias = schema_editor.connection.alias

    existing_stage_ids = set(
        through.objects.using(alias).values_list("stage_id", flat=True)
    )
    rows = [
        through(stage_id=stage_id, user_id=user_id)
        for stage_id, user_id in Stage.objects.using(alias)
        .exclude(responsible_id__isnull=True)
        .values_list("pk", "responsible_id")
        if stage_id not in existing_stage_ids
    ]
    if rows:
        through.objects.using(alias).bulk_create(rows, ignore_conflicts=True)


class Migration(migrations.Migration):
    dependencies = [("trace_flow", "0014_clear_user_display_names")]

    operations = [
        migrations.RunPython(
            backfill_responsible_users,
            migrations.RunPython.noop,
        ),
    ]
