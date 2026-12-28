from django.contrib.auth import get_user_model
from django.test import Client, TestCase


class SessionTests(TestCase):
    def test_sign_in_and_out_with_csrf(self):
        operator = get_user_model().objects.create_user(username="operator", password="test-password")
        client = Client(enforce_csrf_checks=True)
        url = "/api/session/"
        result = client.get(url)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), {"user": None, "user_id": None, "role": None, "can_manage_users": False})
        self.assertEqual(client.get("/api/batches/").status_code, 401)
        credentials = {"username": "operator", "password": "test-password"}
        self.assertEqual(client.post(url, credentials, content_type="application/json").status_code, 403)
        result = client.post(
            url, credentials, content_type="application/json", HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value
        )
        self.assertEqual(result.status_code, 200)
        self.assertEqual(client.get(url).json(), {"user": "operator", "user_id": operator.pk, "role": "expert", "can_manage_users": False})
        result = client.delete(url, HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value)
        self.assertEqual(result.status_code, 204)
        self.assertEqual(client.get(url).json(), {"user": None, "user_id": None, "role": None, "can_manage_users": False})
