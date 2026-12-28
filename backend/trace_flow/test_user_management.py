from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from .models import Device


class UserManagementTests(TestCase):
    url = "/api/user-management/"
    managed_username = "quality.tech"
    first_password = "Frost-Bearing!29-Quartz"
    second_password = "Flint-Lattice!78-Spruce"

    def setUp(self):
        self.users = get_user_model().objects
        self.admin = self.users.create_user(username="manager", is_staff=True)
        self.operator = self.users.create_user(username="operator")
        self.client.force_login(self.admin)

    def create(self, **overrides):
        payload = {"username": self.managed_username, "password": self.first_password}
        return self.client.post(self.url, payload | overrides, content_type="application/json")

    def edit(self, user, **payload):
        return self.client.patch(f"{self.url}{user.pk}/", payload, content_type="application/json")

    def managed_account(self):
        response = self.create()
        self.assertEqual(response.status_code, 201)
        return self.users.get(username=self.managed_username)

    def test_manager_can_create_a_normal_account_without_exposing_password(self):
        user = self.managed_account()
        self.assertFalse(user.is_staff or user.is_superuser)
        self.assertTrue(user.is_active)
        self.assertTrue(user.check_password(self.first_password))
        item = next(item for item in self.client.get(self.url).json()["users"] if item["id"] == user.pk)
        self.assertEqual(item, {"id": user.pk, "username": self.managed_username,
                                "is_active": True, "is_manager": False})
        self.assertEqual(self.create().status_code, 409)

    def test_account_management_is_not_available_to_regular_or_anonymous_users(self):
        self.client.force_login(self.operator)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.assertEqual(self.create().status_code, 403)
        self.assertEqual(self.edit(self.operator, is_active=False).status_code, 403)
        self.assertEqual(self.client.get("/api/users/").status_code, 200)
        self.client.logout()
        self.assertEqual(self.client.get(self.url).status_code, 401)

    def test_management_cannot_change_admin_accounts_or_grant_privileges(self):
        self.assertEqual(self.edit(self.admin, is_active=False).status_code, 403)
        self.assertEqual(self.create(is_superuser=True).status_code, 400)
        self.assertFalse(self.users.filter(username=self.managed_username).exists())
        self.assertEqual(self.edit(self.operator, is_staff=True).status_code, 400)
        self.operator.refresh_from_db()
        self.assertFalse(self.operator.is_staff)

    def test_deactivation_disables_signin_and_removes_user_from_assignment_choices(self):
        user = self.managed_account()
        operator = Client()
        self.assertTrue(operator.login(username=user.username, password=self.first_password))
        self.assertEqual(self.edit(user, is_active=False).status_code, 200)
        self.assertIsNone(operator.get("/api/session/").json()["user"])
        self.assertFalse(operator.login(username=user.username, password=self.first_password))
        self.assertNotIn(user.pk, {item["id"] for item in self.client.get("/api/users/").json()["users"]})
        self.assertTrue(self.users.filter(pk=user.pk).exists())
        self.assertEqual(self.edit(user, is_active=True).status_code, 200)
        self.assertTrue(operator.login(username=user.username, password=self.first_password))

    def test_display_name_is_rejected_and_only_username_is_exposed(self):
        self.assertEqual(self.create(display_name="Quality Technician").status_code, 400)
        self.assertFalse(self.users.filter(username=self.managed_username).exists())
        user = self.managed_account()
        self.assertEqual(self.edit(user, display_name="QC Lead").status_code, 400)
        choice = next(item for item in self.client.get("/api/users/").json()["users"] if item["id"] == user.pk)
        self.assertEqual(choice, {"id": user.pk, "username": self.managed_username})

    def test_password_reset_invalidates_an_existing_session(self):
        user = self.managed_account()
        operator = Client()
        self.assertTrue(operator.login(username=user.username, password=self.first_password))
        self.assertEqual(self.edit(user, password=self.second_password).status_code, 200)
        self.assertIsNone(operator.get("/api/session/").json()["user"])
        self.assertFalse(operator.login(username=user.username, password=self.first_password))
        self.assertTrue(operator.login(username=user.username, password=self.second_password))

    def test_invalid_username_or_password_does_not_create_an_account(self):
        self.assertEqual(self.create(username="not a username").status_code, 400)
        self.assertEqual(self.create(password="").status_code, 400)
        self.assertFalse(self.users.filter(username=self.managed_username).exists())
        simple = self.create(username=self.managed_username, password="123")
        self.assertEqual(simple.status_code, 201)

    def test_session_only_exposes_management_for_a_manager(self):
        session = self.client.get("/api/session/").json()
        self.assertEqual(session["role"], "manager")
        self.assertTrue(session["can_manage_users"])
        self.client.force_login(self.operator)
        self.assertFalse(self.client.get("/api/session/").json().get("can_manage_users"))

    def test_history_keeps_the_username_after_deactivating(self):
        user = self.managed_account()
        workflow = self.client.post("/api/workflows/", {"name": "Dispatch", "stages": [
            {"name": "Inspection", "responsible_id": user.pk, "requires": []},
        ]}, content_type="application/json").json()
        batch = self.client.post("/api/batches/", {
            "address": "B-101", "quantity": 1, "workflow_id": workflow["id"],
            "device_id": Device.objects.create(name="Press").pk,
        }, content_type="application/json").json()
        operator = Client()
        operator.force_login(user)
        stage_id = workflow["stages"][0]["id"]
        result = operator.post(f"/api/batches/{batch['id']}/stages/{stage_id}/approve/", {}, content_type="application/json")
        self.assertEqual(result.status_code, 201)
        self.assertEqual(self.edit(user, is_active=False).status_code, 200)
        event, = self.client.get("/api/batches/").json()["batches"][0]["history"]
        self.assertEqual(event["approved_by"], user.username)
        self.assertEqual(event["approved_by_username"], user.username)

    def test_manager_can_delete_unused_operator_but_not_admin_or_referenced_user(self):
        unused = self.managed_account()
        self.assertEqual(self.client.delete(f"{self.url}{self.admin.pk}/").status_code, 403)
        self.client.force_login(self.operator)
        self.assertEqual(self.client.delete(f"{self.url}{unused.pk}/").status_code, 403)

        self.client.force_login(self.admin)
        deleted = self.client.delete(f"{self.url}{unused.pk}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(self.users.filter(pk=unused.pk).exists())

        assigned = self.users.create_user(username="assigned.tech", password=self.first_password)
        self.client.post("/api/workflows/", {"name": "Check", "stages": [
            {"name": "Inspect", "responsible_id": assigned.pk, "requires": []},
        ]}, content_type="application/json")
        blocked = self.client.delete(f"{self.url}{assigned.pk}/")
        self.assertEqual(blocked.status_code, 409)
        self.assertTrue(self.users.filter(pk=assigned.pk).exists())

    def test_manager_can_create_and_switch_roles_between_manager_and_operator(self):
        created = self.create(username="new_mgr", is_manager=True)
        self.assertEqual(created.status_code, 201)
        self.assertTrue(created.json()["is_manager"])
        new_mgr = self.users.get(username="new_mgr")
        self.assertTrue(new_mgr.is_staff)
        self.assertFalse(new_mgr.is_superuser)

        # Promote operator -> manager
        promoted = self.edit(self.operator, is_manager=True)
        self.assertEqual(promoted.status_code, 200)
        self.assertTrue(promoted.json()["is_manager"])
        self.operator.refresh_from_db()
        self.assertTrue(self.operator.is_staff)

        # Demote manager -> operator
        demoted = self.edit(new_mgr, is_manager=False)
        self.assertEqual(demoted.status_code, 200)
        self.assertFalse(demoted.json()["is_manager"])
        new_mgr.refresh_from_db()
        self.assertFalse(new_mgr.is_staff)

        # Cannot demote self
        self.assertEqual(self.edit(self.admin, is_manager=False).status_code, 403)

    def test_user_with_revert_log_cannot_be_deleted(self):
        tech = self.users.create_user(username="revert_tech", password=self.first_password)
        other = self.users.create_user(username="backup_tech", password=self.first_password)
        wf = self.client.post("/api/workflows/", {"name": "RevertRef", "stages": [
            {"name": "Inspect", "responsible_ids": [tech.pk], "requires": []},
        ]}, content_type="application/json").json()
        dev = Device.objects.create(name="Press Ref", default_workflow_id=wf["id"])
        batch = self.client.post("/api/batches/", {
            "address": "REF-1", "quantity": 1, "workflow_id": wf["id"], "device_id": dev.pk,
        }, content_type="application/json").json()
        client = Client()
        client.force_login(tech)
        stage_id = wf["stages"][0]["id"]
        self.assertEqual(client.post(f"/api/batches/{batch['id']}/stages/{stage_id}/approve/", {}, content_type="application/json").status_code, 201)
        self.assertEqual(client.post(f"/api/batches/{batch['id']}/stages/{stage_id}/revert/", {"reason": "fix"}, content_type="application/json").status_code, 200)

        self.client.force_login(self.admin)
        self.client.put(f"/api/workflows/{wf['id']}/", {
            "name": wf["name"], "revision": wf["revision"],
            "stages": [{"id": stage_id, "name": "Inspect", "responsible_ids": [other.pk], "requires": []}],
        }, content_type="application/json")
        self.assertEqual(self.client.delete(f"{self.url}{tech.pk}/").status_code, 409)
