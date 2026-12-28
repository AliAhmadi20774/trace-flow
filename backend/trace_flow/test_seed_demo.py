from django.test import TestCase, override_settings

from .management.commands.seed_demo import Command, PEOPLE
from .models import Stage, Workflow


class SeedDemoTests(TestCase):
    @override_settings(LOCAL_DEMO=True)
    def test_seed_creates_workflows_with_responsible_user_lists(self):
        passwords = {username: "demo-password" for username in PEOPLE}

        created = Command().seed(passwords)

        self.assertEqual(created["workflows"], 3)
        self.assertEqual(Workflow.objects.count(), 3)
        self.assertEqual(Stage.objects.count(), 15)
        for stage in Stage.objects.all():
            self.assertIn(stage.responsible_id, set(stage.responsible_users.values_list("pk", flat=True)))
