from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0010_device_workflow_assignment"),
    ]

    operations = [
        migrations.AlterField(
            model_name="batch",
            name="address",
            field=models.CharField(max_length=512),
        ),
    ]
