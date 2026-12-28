from django.contrib.auth import get_user_model
from django.test import Client, TestCase


class WorkflowTests(TestCase):
    url = "/api/workflows/"

    def setUp(self):
        self.owner = get_user_model().objects.create_user(username="owner", is_staff=True)
        self.client.force_login(self.owner)

    def create_workflow(self, dependencies=None):
        def stage(name, requires):
            return {"name": name, "responsible_id": self.owner.pk, "requires": requires}

        return self.client.post(self.url, {
            "name": "Dispatch",
            "stages": [stage("Test", dependencies or []), stage("Inspect", []), stage("Pack", [0, 1])],
        }, content_type="application/json")

    def test_workflow_can_be_created_with_parallel_stages(self):
        result = self.create_workflow()
        self.assertEqual(result.status_code, 201)
        saved = self.client.get(self.url).json()["workflows"][0]
        self.assertEqual(saved, result.json())
        self.assertEqual(saved["stages"][2]["requires"], [0, 1])
        self.assertEqual(saved["stages"][0]["responsible"], "owner")

    def test_cycle_is_rejected_without_saving_the_workflow(self):
        self.assertEqual(self.create_workflow([2]).status_code, 400)
        self.assertEqual(self.client.get(self.url).json(), {"workflows": []})

    def test_expert_can_view_but_cannot_create_edit_or_delete_workflows(self):
        workflow = self.create_workflow().json()
        expert = get_user_model().objects.create_user(username="expert")
        client = Client()
        client.force_login(expert)
        self.assertEqual(client.get(self.url).status_code, 200)
        self.assertEqual(client.post(self.url, {"name": "Expert route", "stages": []}, content_type="application/json").status_code, 403)
        self.assertEqual(client.put(f"{self.url}{workflow['id']}/", {"name": "Changed", "revision": workflow["revision"], "stages": workflow["stages"]}, content_type="application/json").status_code, 403)
        self.assertEqual(client.delete(f"{self.url}{workflow['id']}/").status_code, 403)

    def test_anonymous_access_is_denied(self):
        self.client.logout()
        self.assertEqual(self.client.get(self.url).status_code, 401)