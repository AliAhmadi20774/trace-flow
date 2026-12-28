from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings


class DesktopFeaturesTests(TestCase):
    def setUp(self):
        self.manager = get_user_model().objects.create_user(username="manager", is_staff=True, password="Moss-Compass!603")
        self.client.force_login(self.manager)

    def test_device_requires_only_a_unique_name(self):
        inventory = "/api/devices/"
        result = self.client.post(inventory, {"name": "CNC milling"}, content_type="application/json")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(set(result.json()), {"id", "name", "workflow_id", "workflow"})
        self.assertEqual(self.client.get(inventory).json()["devices"], [result.json()])
        self.assertEqual(self.client.post(inventory, {"name": "cnc milling"}, content_type="application/json").status_code, 409)

    def test_batch_requires_an_address_quantity_workflow_and_device(self):
        result = self.client.post("/api/devices/", {"name": "CNC milling"}, content_type="application/json")
        self.assertEqual(result.status_code, 201)
        device = result.json()
        workflow = self.client.post("/api/workflows/", {"name": "Inspect", "stages": [
            {"name": "QC", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        payload = {"address": "https://inventory.example/batches/B-31", "quantity": 20, "workflow_id": workflow["id"]}
        self.assertEqual(self.client.post("/api/batches/", payload, content_type="application/json").status_code, 400)
        self.assertEqual(self.client.post("/api/batches/", payload | {"device_id": 999}, content_type="application/json").status_code, 400)
        result = self.client.post("/api/batches/", payload | {"device_id": device["id"]}, content_type="application/json")
        self.assertEqual(result.status_code, 201)
        batch = self.client.get("/api/batches/").json()["batches"][0]
        self.assertEqual((batch["device"], batch["address"], batch["quantity"]), (device, payload["address"], 20))
        self.assertTrue({"product", "code", "production_ended_at", "machine"}.isdisjoint(batch))

    def test_expert_can_view_but_cannot_create_edit_or_delete_devices(self):
        device = self.client.post("/api/devices/", {"name": "Read-only device"}, content_type="application/json").json()
        expert = get_user_model().objects.create_user(username="device-expert")
        client = Client()
        client.force_login(expert)
        self.assertEqual(client.get("/api/devices/").status_code, 200)
        self.assertEqual(client.post("/api/devices/", {"name": "Blocked device"}, content_type="application/json").status_code, 403)
        self.assertEqual(client.patch(f"/api/devices/{device['id']}/", {"name": "Changed"}, content_type="application/json").status_code, 403)
        self.assertEqual(client.delete(f"/api/devices/{device['id']}/").status_code, 403)

    def test_device_can_be_edited_and_unreferenced_device_deleted(self):
        device = self.client.post("/api/devices/", {"name": "Old press"}, content_type="application/json").json()
        workflow = self.client.post("/api/workflows/", {"name": "Press route", "stages": [
            {"name": "Inspect", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        edited = self.client.patch(f"/api/devices/{device['id']}/", {
            "name": "New press", "workflow_id": workflow["id"],
        }, content_type="application/json")
        self.assertEqual(edited.status_code, 200)
        self.assertEqual((edited.json()["name"], edited.json()["workflow_id"]), ("New press", workflow["id"]))
        self.assertEqual(self.client.delete(f"/api/devices/{device['id']}/").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/workflows/{workflow['id']}/").status_code, 204)

    def test_referenced_device_and_workflow_cannot_be_deleted(self):
        device = self.client.post("/api/devices/", {"name": "Used press"}, content_type="application/json").json()
        workflow = self.client.post("/api/workflows/", {"name": "Used route", "stages": [
            {"name": "Inspect", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        self.client.patch(f"/api/devices/{device['id']}/", {"workflow_id": workflow["id"]}, content_type="application/json")
        self.assertEqual(self.client.delete(f"/api/workflows/{workflow['id']}/").status_code, 409)
        self.assertEqual(self.client.delete(f"/api/devices/{device['id']}/").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/workflows/{workflow['id']}/").status_code, 204)

    @override_settings(AUTH_PASSWORD_VALIDATORS=[])
    def test_local_policy_accepts_simple_passwords_and_keeps_manager_signed_in(self):
        url = "/api/session/password/"
        old = "Moss-Compass!603"
        reply = self.client.post(url, {"current_password": "incorrect", "password": "2468"}, content_type="application/json")
        self.assertEqual(reply.status_code, 400)
        reply = self.client.post(url, {"current_password": old, "password": "2468"}, content_type="application/json")
        self.assertEqual(reply.status_code, 204)
        self.assertTrue(self.client.get("/api/session/").json()["can_manage_users"])
        another = Client()
        self.assertFalse(another.login(username="manager", password=old))
        self.assertTrue(another.login(username="manager", password="2468"))
        result = self.client.post("/api/user-management/", {"username": "operator", "password": "7"}, content_type="application/json")
        self.assertEqual(result.status_code, 201)
        self.assertTrue(another.login(username="operator", password="7"))

    def test_default_policy_accepts_short_and_numeric_passwords(self):
        reply = self.client.post("/api/session/password/", {"current_password": "Moss-Compass!603", "password": "24"}, content_type="application/json")
        self.assertEqual(reply.status_code, 204)
        blank = self.client.post("/api/session/password/", {"current_password": "24", "password": ""}, content_type="application/json")
        self.assertEqual(blank.status_code, 400)

    def test_device_workflow_assignment_is_saved_and_enforced_for_new_batches(self):
        device = self.client.post("/api/devices/", {"name": "Pump pressure bench"}, content_type="application/json").json()
        mapped = self.client.post("/api/workflows/", {"name": "Pump inspection", "stages": [
            {"name": "Pressure test", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        other = self.client.post("/api/workflows/", {"name": "Other route", "stages": [
            {"name": "Visual check", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        result = self.client.patch(f"/api/devices/{device['id']}/", {"workflow_id": mapped["id"]}, content_type="application/json")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["workflow_id"], mapped["id"])
        payload = {"address": "PUMP-ASSIGNED-001", "quantity": 8, "device_id": device["id"]}
        self.assertEqual(self.client.post("/api/batches/", payload | {"workflow_id": other["id"]}, content_type="application/json").status_code, 409)
        result = self.client.post("/api/batches/", payload, content_type="application/json")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result.json()["workflow_id"], mapped["id"])

    def test_device_workflow_locks_after_first_batch_but_rename_remains_allowed(self):
        first = self.client.post("/api/workflows/", {"name": "Initial route", "stages": [
            {"name": "Inspect", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        second = self.client.post("/api/workflows/", {"name": "Second route", "stages": [
            {"name": "Pack", "responsible_id": self.manager.pk},
        ]}, content_type="application/json").json()
        device = self.client.post("/api/devices/", {
            "name": "Locked bench", "workflow_id": first["id"],
        }, content_type="application/json").json()
        batch = self.client.post("/api/batches/", {
            "address": "LOCK-001", "quantity": 5, "device_id": device["id"],
        }, content_type="application/json")
        self.assertEqual(batch.status_code, 201)

        blocked = self.client.patch(f"/api/devices/{device['id']}/", {
            "name": "Locked bench", "workflow_id": second["id"],
        }, content_type="application/json")
        self.assertEqual(blocked.status_code, 409)

        renamed = self.client.patch(f"/api/devices/{device['id']}/", {
            "name": "Renamed bench", "workflow_id": first["id"],
        }, content_type="application/json")
        self.assertEqual(renamed.status_code, 200)
        self.assertEqual((renamed.json()["name"], renamed.json()["workflow_id"]), ("Renamed bench", first["id"]))

        renamed_only = self.client.patch(f"/api/devices/{device['id']}/", {
            "name": "Renamed bench v2",
        }, content_type="application/json")
        self.assertEqual(renamed_only.status_code, 200)
        self.assertEqual((renamed_only.json()["name"], renamed_only.json()["workflow_id"]), ("Renamed bench v2", first["id"]))
