from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('trace_flow', '0009_batch_management'),
    ]

    operations = [
        migrations.AddField(
            model_name='device',
            name='default_workflow',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name='default_devices', to='trace_flow.workflow'),
        ),
    ]
