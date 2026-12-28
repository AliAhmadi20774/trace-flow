from datetime import datetime

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.utils import timezone
from .models import Device


class ApprovalTests(TestCase):
    def setUp(self):
        users = get_user_model().objects
        self.owner = users.create_user(username="owner", is_staff=True)
        self.operator = users.create_user(username="operator")
        self.manager = users.create_user(username="manager", is_staff=True)
        self.client.force_login(self.owner)
        self.workflow = self.create_workflow("Dispatch", [("Test", []), ("Inspect", []), ("Pack", [0, 1])])
        self.test, self.inspect, self.pack = (stage["id"] for stage in self.workflow["stages"])
        self.batch = self.client.post("/api/batches/", {
            "address": "B-101", "quantity": 10, "workflow_id": self.workflow["id"],
            "device_id": Device.objects.create(name="Press").pk,
        }, content_type="application/json").json()["id"]

    def create_workflow(self, name, graph):
        return self.client.post("/api/workflows/", {
            "name": name, "stages": [
                {"name": stage, "responsible_id": self.owner.pk, "requires": requires} for stage, requires in graph
            ],
        }, content_type="application/json").json()

    def approve(self, stage_id, **payload):
        return self.client.post(f"/api/batches/{self.batch}/stages/{stage_id}/approve/", payload,
                                content_type="application/json")

    def batch_record(self):
        return self.client.get("/api/batches/").json()["batches"][0]

    def test_non_responsible_expert_cannot_approve_but_manager_can(self):
        expert = Client()
        expert.force_login(self.operator)
        denied = expert.post(f"/api/batches/{self.batch}/stages/{self.test}/approve/", {}, content_type="application/json")
        self.assertEqual(denied.status_code, 403)
        manager = Client()
        manager.force_login(self.manager)
        allowed = manager.post(f"/api/batches/{self.batch}/stages/{self.test}/approve/", {}, content_type="application/json")
        self.assertEqual(allowed.status_code, 201)

    def test_any_assigned_responsible_user_can_approve(self):
        self.workflow_stage = self.workflow["stages"][0]["id"]
        from .models import Stage
        Stage.objects.get(pk=self.workflow_stage).responsible_users.add(self.operator)
        result = Client()
        result.force_login(self.operator)
        self.assertEqual(result.post(f"/api/batches/{self.batch}/stages/{self.workflow_stage}/approve/", {}, content_type="application/json").status_code, 201)


    def test_records_real_approver_and_server_time_in_history(self):
        before = timezone.now()
        result = self.approve(self.test, note="Readings checked.", approved_by="owner",
                              approved_at="2000-01-01T00:00:00Z")
        self.assertEqual(result.status_code, 201)
        record = self.batch_record()
        self.assertEqual(result.json(), record)
        event, = record["history"]
        self.assertEqual((event["stage"], event["approved_by"], event["note"]),
                         ("Test", "owner", "Readings checked."))
        self.assertEqual(record["stages"][0]["responsible"], "owner")
        self.assertLessEqual(before, datetime.fromisoformat(event["approved_at"]))
        self.assertLessEqual(datetime.fromisoformat(event["approved_at"]), timezone.now())

    def test_successor_opens_only_after_both_predecessors_and_final_approval_completes_batch(self):
        self.assertEqual(self.approve(self.test).status_code, 201)
        self.assertEqual([s["status"] for s in self.batch_record()["stages"]], ["approved", "active", "waiting"])
        self.assertEqual(self.approve(self.inspect).status_code, 201)
        self.assertEqual([s["status"] for s in self.batch_record()["stages"]], ["approved", "approved", "active"])
        self.assertEqual(self.approve(self.pack).json()["status"], "completed")
        self.assertEqual([event["stage"] for event in self.batch_record()["history"]], ["Test", "Inspect", "Pack"])

    def test_waiting_stage_cannot_be_approved(self):
        self.assertEqual(self.approve(self.pack).status_code, 409)
        self.assertEqual(self.batch_record()["history"], [])

    def test_duplicate_does_not_overwrite_the_original_approval(self):
        self.assertEqual(self.approve(self.test, note="Original").status_code, 201)
        self.assertEqual(self.approve(self.test, note="Replacement").status_code, 409)
        event, = self.batch_record()["history"]
        self.assertEqual(event["note"], "Original")

    def test_stage_from_another_workflow_is_not_accepted(self):
        other = self.create_workflow("Other", [("Other stage", [])])["stages"][0]["id"]
        self.assertEqual(self.approve(other).status_code, 404)

    def test_signed_out_user_cannot_approve(self):
        self.client.logout()
        self.assertEqual(self.approve(self.test).status_code, 401)

    def test_invalid_notes_are_rejected(self):
        for note in (5, "a\x00b", "x" * 2001):
            with self.subTest(note=type(note)):
                self.assertEqual(self.approve(self.test, note=note).status_code, 400)
        self.assertEqual(self.batch_record()["history"], [])

    def test_approver_can_revert_their_latest_approval(self):
        self.assertEqual(self.approve(self.test).status_code, 201)
        result = self.client.post(
            f"/api/batches/{self.batch}/stages/{self.test}/revert/",
            {"reason": "Inspection needs to be repeated."},
            content_type="application/json",
        )
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["stages"][0]["status"], "active")
        self.assertEqual(result.json()["history"], [])

    def test_manager_revert_removes_the_target_and_approved_downstream_stages(self):
        self.assertEqual(self.approve(self.test).status_code, 201)
        self.assertEqual(self.approve(self.inspect).status_code, 201)
        self.assertEqual(self.approve(self.pack).status_code, 201)
        manager = Client()
        manager.force_login(self.manager)
        result = manager.post(
            f"/api/batches/{self.batch}/stages/{self.test}/revert/",
            {"reason": "Restart the route."},
            content_type="application/json",
        )
        self.assertEqual(result.status_code, 200)
        self.assertEqual([event["stage"] for event in result.json()["history"]], ["Inspect"])
        self.assertEqual(
            [stage["status"] for stage in result.json()["stages"]],
            ["active", "approved", "waiting"],
        )

    def test_non_approver_cannot_revert_an_approval(self):
        self.assertEqual(self.approve(self.test).status_code, 201)
        operator = Client()
        operator.force_login(self.operator)
        result = operator.post(
            f"/api/batches/{self.batch}/stages/{self.test}/revert/",
            {},
            content_type="application/json",
        )
        self.assertEqual(result.status_code, 403)