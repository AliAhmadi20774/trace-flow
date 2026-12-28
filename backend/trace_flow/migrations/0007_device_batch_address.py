from django.db import migrations, models
from django.db.models.functions import Lower


class Migration(migrations.Migration):
    dependencies = [("trace_flow", "0006_machine")]

    operations = [
        migrations.RenameModel(old_name="Machine", new_name="Device"),
        migrations.RemoveConstraint(model_name="device", name="unique_machine_code"),
        migrations.RenameField(model_name="device", old_name="code", new_name="legacy_code"),
        migrations.AlterField(model_name="device", name="legacy_code", field=models.CharField(max_length=64, blank=True, default="", editable=False)),
        migrations.AlterModelOptions(name="device", options={"ordering": ("name",)}),
        migrations.AddConstraint(model_name="device", constraint=models.UniqueConstraint(Lower("name"), name="unique_device_name")),
        migrations.RenameField(model_name="batch", old_name="machine", new_name="device"),
        migrations.RenameField(model_name="batch", old_name="code", new_name="address"),
        migrations.AlterField(model_name="batch", name="address", field=models.CharField(max_length=512, unique=True)),
        migrations.RenameField(model_name="batch", old_name="product", new_name="legacy_product"),
        migrations.AlterField(model_name="batch", name="legacy_product", field=models.CharField(max_length=120, blank=True, default="", editable=False)),
        migrations.RenameField(model_name="batch", old_name="production_ended_at", new_name="legacy_production_ended_at"),
        migrations.AlterField(model_name="batch", name="legacy_production_ended_at", field=models.DateTimeField(null=True, blank=True, editable=False)),
    ]
