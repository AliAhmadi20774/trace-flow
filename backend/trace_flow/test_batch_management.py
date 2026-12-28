from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import Batch, Device, Stage, Workflow


class BatchManagementTests(TestCase):
    def setUp(self):
        self.operator = get_user_model().objects.create_user(username="operator", is_staff=True)
        self.client.force_login(self.operator)
        self.device = Device.objects.create(name="Press")
        self.workflow = Workflow.objects.create(name="Release")
        self.first = Stage.objects.create(workflow=self.workflow, name="Inspect", position=0, responsible=self.operator)
        self.second = Stage.objects.create(workflow=self.workflow, name="Pack", position=1, responsible=self.operator)
        self.second.prerequisites.add(self.first)
        self.batch = Batch.objects.create(address="B-101", quantity=10, device=self.device, workflow=self.workflow)
        self.url = f"/api/batches/{self.batch.pk}/"

    def edit(self, revision=None, **changes):
        self.batch.refresh_from_db()
        payload = {"address": self.batch.address, "quantity": self.batch.quantity,
            "device_id": self.device.pk, "revision": self.batch.revision if revision is None else revision}
        return self.client.put(self.url, payload | changes, content_type="application/json")

    def approve(self, stage, **form):
        return self.client.post(f"{self.url}stages/{stage.pk}/approve/", form)

    def replacement_workflow(self):
        workflow = Workflow.objects.create(name="Alternate route")
        Stage.objects.create(workflow=workflow, name="Verify", position=0, responsible=self.operator)
        return workflow

    def test_duplicate_batch_addresses_are_allowed(self):
        response = self.client.post("/api/batches/", {
            "address": "B-101", "quantity": 4, "device_id": self.device.pk, "workflow_id": self.workflow.pk,
        }, content_type="application/json")
        self.assertEqual(response.status_code, 201)
        self.assertNotEqual(response.json()["id"], self.batch.pk)
        self.assertEqual(Batch.objects.filter(address="B-101").count(), 2)

    def test_edit_saves_registration_fields_and_replaces_the_route_before_approvals(self):
        other = self.replacement_workflow()
        device = Device.objects.create(name="Mill")
        result = self.edit(address=" /inventory/new-path ", quantity=23, device_id=device.pk, workflow_id=other.pk)
        self.assertEqual(result.status_code, 200)
        item = self.client.get(self.url).json()
        self.assertEqual(item, result.json())
        self.assertEqual((item["id"], item["address"], item["quantity"], item["device"]["id"], item["workflow_id"], item["revision"]),
                         (self.batch.pk, "/inventory/new-path", 23, device.pk, other.pk, 2))
        self.assertEqual([(stage["name"], stage["status"]) for stage in item["stages"]], [("Verify", "active")])
        self.assertEqual(self.approve(self.first).status_code, 404)

    def test_change_of_workflow_cannot_erase_approvals(self):
        approved = self.approve(self.first, note="Passed.")
        self.assertEqual(approved.status_code, 201)
        self.assertEqual(self.edit(workflow_id=self.replacement_workflow().pk).status_code, 409)
        edited = self.edit(address="B-102", quantity=3)
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(edited.json()["history"], approved.json()["history"])
        self.assertEqual(edited.json()["stages"], approved.json()["stages"])
        self.assertEqual(edited.json()["workflow_id"], self.workflow.pk)

    def test_device_change_syncs_workflow_before_approvals_and_locks_after_approval(self):
        other = self.replacement_workflow()
        target_device = Device.objects.create(name="Auto-route Mill", default_workflow=other)
        moved = self.edit(device_id=target_device.pk)
        self.assertEqual(moved.status_code, 200)
        self.assertEqual(moved.json()["device"]["id"], target_device.pk)
        self.assertEqual(moved.json()["workflow_id"], other.pk)
        self.assertEqual([(s["name"], s["status"]) for s in moved.json()["stages"]], [("Verify", "active")])

        verify_stage = other.stages.get(name="Verify")
        self.assertEqual(self.approve(verify_stage).status_code, 201)
        blocked = self.edit(device_id=self.device.pk)
        self.assertEqual(blocked.status_code, 409)
        renamed = self.edit(device_id=target_device.pk, address="B-MOVED", quantity=9)
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual((renamed.json()["address"], renamed.json()["quantity"]), ("B-MOVED", 9))

    def test_completed_batch_metadata_can_be_corrected_without_reopening_it(self):
        self.assertEqual(self.approve(self.first).status_code, 201)
        completed = self.approve(self.second).json()
        response = self.edit(quantity=2)
        self.assertEqual(response.status_code, 200)
        edited = response.json()
        self.assertEqual(edited["status"], "completed")
        self.assertEqual((edited["history"], edited["stages"]), (completed["history"], completed["stages"]))

    def test_invalid_and_duplicate_edits_do_not_change_saved_data(self):
        Batch.objects.create(address="B-200", quantity=1, workflow=self.workflow, device=self.device)
        device = Device.objects.create(name="Idle press", is_active=False)
        self.assertEqual(self.edit(address=" B-200 ", quantity=8).status_code, 200)
        self.assertEqual(self.edit(quantity=0).status_code, 400)
        self.assertEqual(self.edit(device_id=device.pk).status_code, 400)
        self.assertEqual(self.edit(workflow_id=99_999).status_code, 400)
        self.batch.refresh_from_db()
        self.assertEqual((self.batch.address, self.batch.quantity, self.batch.device_id), ("B-200", 8, self.device.pk))

    def test_stale_edit_cannot_overwrite_a_more_recent_edit(self):
        self.assertEqual(self.edit(quantity=30).status_code, 200)
        self.assertEqual(self.edit(revision=1, quantity=40).status_code, 409)
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.quantity, 30)

    def test_deleted_batch_is_removed_permanently_with_history_and_attachment(self):
        content = b"Inspection readings"
        with TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            approved = self.approve(self.first, note="Passed.", attachments=[SimpleUploadedFile("readings.txt", content)])
            self.assertEqual(approved.status_code, 201)
            batch_id = self.batch.pk
            attachment_url = approved.json()["history"][0]["attachments"][0]["url"]
            self.assertEqual(self.client.delete(self.url).status_code, 204)
            self.assertEqual(self.client.get(self.url).status_code, 404)
            self.assertEqual(self.client.get("/api/batches/").json()["batches"], [])
            self.assertFalse(Batch.objects.filter(pk=batch_id).exists())
            self.assertEqual(self.client.get(attachment_url).status_code, 404)
            duplicate = self.client.post("/api/batches/", {
                "address": "B-101", "quantity": 5, "device_id": self.device.pk, "workflow_id": self.workflow.pk,
            }, content_type="application/json")
            self.assertEqual(duplicate.status_code, 201)
            self.assertNotEqual(duplicate.json()["id"], batch_id)

    def test_management_requires_sign_in(self):
        self.client.logout()
        self.assertEqual(self.edit(quantity=2).status_code, 401)
        self.assertEqual(self.client.delete(self.url).status_code, 401)
        self.assertEqual(self.client.get("/api/batches/deleted/").status_code, 404)
        self.assertEqual(self.client.post(f"{self.url}restore/").status_code, 404)

    def test_expert_cannot_create_edit_or_delete_batches(self):
        expert = get_user_model().objects.create_user(username="expert")
        client = self.client
        client.force_login(expert)
        payload = {"address": "B-202", "quantity": 4, "device_id": self.device.pk}
        self.assertEqual(client.post("/api/batches/", payload, content_type="application/json").status_code, 403)
        self.assertEqual(client.put(self.url, {
            "address": self.batch.address, "quantity": 12, "device_id": self.device.pk,
            "revision": self.batch.revision,
        }, content_type="application/json").status_code, 403)
        self.assertEqual(client.delete(self.url).status_code, 403)
