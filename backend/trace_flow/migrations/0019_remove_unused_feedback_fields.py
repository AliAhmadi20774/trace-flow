from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("trace_flow", "0018_feedbackattachment"),
    ]

    operations = [
        migrations.RemoveField(model_name="userfeedback", name="admin_reply"),
        migrations.RemoveField(model_name="userfeedback", name="page_context"),
        migrations.RemoveField(model_name="userfeedback", name="status"),
        migrations.RemoveField(model_name="userfeedback", name="updated_at"),
        migrations.RemoveField(model_name="userfeedback", name="updated_by_name"),
    ]
