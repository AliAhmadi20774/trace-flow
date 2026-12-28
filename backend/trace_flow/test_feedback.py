import tempfile

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import FeedbackAttachment, UserFeedback


class UserFeedbackTests(TestCase):
    url = "/api/feedback/"

    def setUp(self):
        users = get_user_model().objects
        self.manager = users.create_user(username="fb_manager", is_staff=True)
        self.op_one = users.create_user(username="fb_op1")
        self.op_two = users.create_user(username="fb_op2")

    def test_operator_can_submit_and_only_sees_own_feedback(self):
        self.client.force_login(self.op_one)
        res = self.client.post(
            self.url,
            {"category": "suggestion", "message": "Add keyboard shortcut"},
            content_type="application/json",
        )
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertEqual(data["author_name"], "fb_op1")
        self.assertTrue(data["can_delete"])

        self.client.force_login(self.op_two)
        res2 = self.client.post(
            self.url,
            {"category": "bug", "message": "Tooltip overlaps button"},
            content_type="application/json",
        )
        self.assertEqual(res2.status_code, 201)

        listed_op2 = self.client.get(self.url).json()
        self.assertEqual(len(listed_op2["items"]), 1)
        self.assertEqual(listed_op2["items"][0]["author_name"], "fb_op2")
        self.assertFalse(listed_op2["is_manager"])

        self.client.force_login(self.manager)
        listed_mgr = self.client.get(self.url).json()
        self.assertTrue(listed_mgr["is_manager"])
        self.assertEqual(len(listed_mgr["items"]), 2)

    def test_delete_permissions_for_author_other_operator_and_manager(self):
        item = UserFeedback.objects.create(
            author=self.op_one,
            author_name="fb_op1",
            category="suggestion",
            message="Improve filter reset",
        )
        self.client.force_login(self.op_two)
        self.assertEqual(self.client.delete(f"{self.url}{item.pk}/").status_code, 403)

        self.client.force_login(self.manager)
        self.assertEqual(self.client.delete(f"{self.url}{item.pk}/").status_code, 204)

    def test_deleting_user_keeps_feedback_snapshot(self):
        item = UserFeedback.objects.create(
            author=self.op_one,
            author_name="fb_op1",
            category="comment",
            message="Great UI",
        )
        self.op_one.delete()
        item.refresh_from_db()
        self.assertIsNone(item.author)
        self.assertEqual(item.author_name, "fb_op1")

    def test_feedback_supports_multipart_attachments_and_private_downloads(self):
        with tempfile.TemporaryDirectory() as media_dir, override_settings(MEDIA_ROOT=media_dir):
            self.client.force_login(self.op_one)
            upload = SimpleUploadedFile("report.xlsx", b"PK\x03\x04sample", content_type="application/octet-stream")
            res = self.client.post(
                self.url,
                {"category": "bug", "message": "Attached table", "attachments": [upload]},
            )
            self.assertEqual(res.status_code, 201)
            payload = res.json()
            self.assertEqual(len(payload["attachments"]), 1)
            att = payload["attachments"][0]
            self.assertEqual(att["name"], "report.xlsx")
            self.assertEqual(FeedbackAttachment.objects.count(), 1)

            r1 = self.client.get(att["url"])
            self.assertEqual(r1.status_code, 200)
            r1.close()
            self.client.force_login(self.op_two)
            self.assertEqual(self.client.get(att["url"]).status_code, 403)
            self.client.force_login(self.manager)
            dl = self.client.get(att["url"])
            self.assertEqual(dl.status_code, 200)
            self.assertEqual(b"".join(dl.streaming_content), b"PK\x03\x04sample")
            dl.close()
