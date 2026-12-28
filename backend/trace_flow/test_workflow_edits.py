from django.contrib.auth import get_user_model
from django.test import TestCase
from .models import Device


class WorkflowEditTests(TestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user(username="owner", is_staff=True)
        self.other = get_user_model().objects.create_user(username="another-owner")
        self.client.force_login(self.owner)
        flow = self.client.post("/api/workflows/", {"name": "Dispatch", "stages": [
            self.stage("Test"), self.stage("Pack", [0]), self.stage("Ship", [1]),
        ]}, content_type="application/json").json()
        self.flow = flow["id"]
        self.device = Device.objects.create(name="Press")
        self.test, self.pack, self.ship = (item["id"] for item in flow["stages"])

    def stage(self, name, requires=(), *, key=None, owner=None):
        data = {"name": name, "responsible_id": (owner or self.owner).pk, "requires": list(requires)}
        if key is not None:
            data["id"] = key
        return data

    def register(self, address="B-101"):
        return self.client.post("/api/batches/", {
            "address": address, "quantity": 4, "workflow_id": self.flow, "device_id": self.device.pk,
        }, content_type="application/json").json()["id"]

    def approve(self, batch, stage):
        return self.client.post(f"/api/batches/{batch}/stages/{stage}/approve/", {"note": "Checked."},
                                content_type="application/json")

    def edit(self, stages, *, revision=1, name="Dispatch"):
        return self.client.put(f"/api/workflows/{self.flow}/", {"name": name, "revision": revision, "stages": stages},
                               content_type="application/json")

    def batch(self, batch_id):
        return next(item for item in self.client.get("/api/batches/").json()["batches"] if item["id"] == batch_id)

    def status(self, batch_id):
        return {stage["name"]: stage["status"] for stage in self.batch(batch_id)["stages"]}

    def test_new_requirement_applies_to_batches_that_have_not_packed(self):
        pending = self.register()
        self.assertEqual(self.approve(pending, self.test).status_code, 201)
        result = self.edit([
            self.stage("Test", key=self.test), self.stage("Pack", [0, 3], key=self.pack),
            self.stage("Ship", [1], key=self.ship), self.stage("Quality", [0]),
        ])
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["revision"], 2)
        self.assertEqual(self.status(pending), {"Test": "approved", "Pack": "waiting", "Ship": "waiting", "Quality": "active"})
        self.assertEqual(self.approve(pending, self.pack).status_code, 409)

    def test_new_upstream_stage_does_not_send_a_packed_batch_back(self):
        packed = self.register()
        for stage in (self.test, self.pack):
            self.assertEqual(self.approve(packed, stage).status_code, 201)
        previous = self.batch(packed)["history"]
        result = self.edit([
            self.stage("Test", key=self.test), self.stage("Pack", [0, 3], key=self.pack),
            self.stage("Ship", [1], key=self.ship), self.stage("Quality", [0]),
        ])
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.status(packed), {"Test": "approved", "Pack": "approved", "Ship": "active", "Quality": "skipped"})
        self.assertEqual(self.batch(packed)["history"], previous)
        self.assertEqual(self.approve(packed, result.json()["stages"][3]["id"]).status_code, 409)
        self.assertEqual(self.approve(packed, self.ship).json()["status"], "completed")

    def test_added_stage_is_still_required_on_an_unfinished_parallel_branch(self):
        packed = self.register()
        for stage in (self.test, self.pack):
            self.assertEqual(self.approve(packed, stage).status_code, 201)
        result = self.edit([
            self.stage("Test", key=self.test), self.stage("Pack", [0, 3], key=self.pack),
            self.stage("Ship", [1, 3], key=self.ship), self.stage("Quality", [0]),
        ])
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.status(packed)["Quality"], "active")
        self.assertEqual(self.status(packed)["Ship"], "waiting")

    def test_completed_batch_is_unchanged_after_rename_reorder_and_new_stage(self):
        done = self.register()
        for stage in (self.test, self.pack, self.ship):
            self.assertEqual(self.approve(done, stage).status_code, 201)
        previous = self.batch(done)
        result = self.edit([
            self.stage("Ship", [2, 3], key=self.ship), self.stage("Renamed test", key=self.test, owner=self.other),
            self.stage("Pack", [1], key=self.pack), self.stage("Independent"),
        ], name="New dispatch")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.batch(done), previous)
        new = self.register("B-102")
        self.assertEqual(self.batch(new)["workflow"], "New dispatch")
        self.assertEqual(self.status(new)["Independent"], "active")

    def test_removing_stages_leaves_history_and_can_finish_the_batch(self):
        batch = self.register()
        self.assertEqual(self.approve(batch, self.test).status_code, 201)
        self.assertEqual(self.approve(batch, self.pack).status_code, 201)
        previous = self.batch(batch)["history"]
        result = self.edit([self.stage("Renamed test", key=self.test, owner=self.other)])
        self.assertEqual(result.status_code, 200)
        record = self.batch(batch)
        self.assertEqual(record["status"], "completed")
        self.assertEqual(record["history"], previous)
        self.assertEqual(record["stages"][0]["name"], "Test")
        self.assertEqual(record["stages"][0]["responsible"], "owner")
        self.assertIn(self.pack, [stage["id"] for stage in record["stages"]])
        self.assertEqual(self.approve(batch, self.ship).status_code, 404)

    def test_older_editor_cannot_overwrite_a_saved_revision(self):
        self.assertEqual(self.edit([self.stage("Test", key=self.test)], name="Updated").status_code, 200)
        self.assertEqual(self.edit([self.stage("Test", key=self.test)], name="Stale").status_code, 409)
        self.assertEqual(self.client.get("/api/workflows/").json()["workflows"][0]["name"], "Updated")

    def test_cyclic_edit_does_not_change_the_saved_workflow(self):
        result = self.edit([self.stage("Test", [1], key=self.test), self.stage("Pack", [0], key=self.pack)])
        self.assertEqual(result.status_code, 400)
        saved = self.client.get("/api/workflows/").json()["workflows"][0]
        self.assertEqual([stage["id"] for stage in saved["stages"]], [self.test, self.pack, self.ship])

    def test_duplicate_or_foreign_stage_ids_are_rejected(self):
        foreign = self.client.post("/api/workflows/", {"name": "Other", "stages": [self.stage("Other")]},
                                   content_type="application/json").json()["stages"][0]["id"]
        self.assertEqual(self.edit([self.stage("Foreign", key=foreign)]).status_code, 400)
        self.assertEqual(self.edit([self.stage("Test", key=self.test), self.stage("Test twice", key=self.test)]).status_code, 400)
