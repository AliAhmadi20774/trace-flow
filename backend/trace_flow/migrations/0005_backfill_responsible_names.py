from django.db import migrations
from django.db.models import OuterRef, Subquery


def backfill_responsible_names(apps, schema_editor):
    approvals = apps.get_model("trace_flow", "StageApproval")
    stages = apps.get_model("trace_flow", "Stage")
    alias = schema_editor.connection.alias
    responsible = stages.objects.using(alias).filter(pk=OuterRef("stage_id")).values("responsible__username")
    approvals.objects.using(alias).filter(responsible_name="").update(responsible_name=Subquery(responsible[:1]))


class Migration(migrations.Migration):
    dependencies = [("trace_flow", "0004_remove_stage_unique_stage_position_and_more")]
    operations = [migrations.RunPython(backfill_responsible_names, migrations.RunPython.noop)]
