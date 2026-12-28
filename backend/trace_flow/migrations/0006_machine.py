from django.db import migrations, models
import django.db.models.deletion
from django.db.models.functions import Lower


def mark_legacy_machines(apps, schema_editor):
    alias = schema_editor.connection.alias
    batches = apps.get_model("trace_flow", "Batch").objects.using(alias).filter(machine__isnull=True)
    if batches.exists():
        machines = apps.get_model("trace_flow", "Machine").objects.using(alias)
        unknown = machines.create(code="LEGACY-UNKNOWN", name="Unknown machine (legacy batch)", is_active=False)
        batches.update(machine=unknown)


class Migration(migrations.Migration):
    # Commit the legacy backfill before altering the PostgreSQL foreign-key column.
    atomic = False
    dependencies = [("trace_flow", "0005_backfill_responsible_names")]

    operations = [
        migrations.CreateModel(
            name="Machine",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("code", models.CharField(max_length=64)),
                ("name", models.CharField(max_length=120)),
                ("is_active", models.BooleanField(default=True)),
            ],
            options={"ordering": ("code",), "constraints": [models.UniqueConstraint(Lower("code"), name="unique_machine_code")]},
        ),
        migrations.AddField(
            model_name="batch", name="machine",
            field=models.ForeignKey(null=True, on_delete=django.db.models.deletion.PROTECT, related_name="batches", to="trace_flow.machine"),
        ),
        migrations.RunPython(mark_legacy_machines, migrations.RunPython.noop, atomic=True),
        migrations.AlterField(
            model_name="batch", name="machine",
            field=models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="batches", to="trace_flow.machine"),
        ),
    ]
