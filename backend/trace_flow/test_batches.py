from django.contrib.auth import get_user_model
from django.test import TestCase
from .models import Device


class BatchTests(TestCase):
    url = "/api/batches/"

    def setUp(self):
        owner = get_user_model().objects.create_user(username="owner", is_staff=True)
        self.client.force_login(owner)
        workflow = self.client.post("/api/workflows/", {
            "name": "Dispatch",
            "stages": [
                {"name": name, "responsible_id": owner.pk, "requires": requires}
                for name, requires in [("Test", []), ("Inspect", []), ("Pack", [0, 1])]
            ],
        }, content_type="application/json").json()
        self.payload = {
            "address": "B-101", "quantity": 10, "workflow_id": workflow["id"],
            "device_id": Device.objects.create(name="Press").pk,
        }

    def create_batch(self, **overrides):
        return self.client.post(self.url, self.payload | overrides, content_type="application/json")

    def test_new_batch_opens_parallel_stages_but_not_their_successor(self):
        result = self.create_batch()
        self.assertEqual(result.status_code, 201)
        item = self.client.get(self.url).json()["batches"][0]
        self.assertEqual(item, result.json())
        self.assertEqual(item["address"], "B-101")
        self.assertEqual({s["name"]: s["status"] for s in item["stages"]}, {
            "Test": "active", "Inspect": "active", "Pack": "waiting",
        })

    def test_duplicate_address_is_allowed(self):
        first_id = self.create_batch().json()["id"]
        duplicate = self.create_batch(address=" B-101 ")
        self.assertEqual(duplicate.status_code, 201)
        self.assertNotEqual(duplicate.json()["id"], first_id)

    def test_invalid_quantity_is_rejected(self):
        self.assertEqual(self.create_batch(quantity=0).status_code, 400)

    def test_internal_batch_path_is_preserved(self):
        address = r"\\factory\quality\B-101"
        self.assertEqual(self.create_batch(address=address).json()["address"], address)