from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0011_alter_batch_address"),
    ]

    operations = [
        migrations.AddField(
            model_name="batch",
            name="created_at",
            field=models.DateTimeField(auto_now_add=True),
        ),
    ]
