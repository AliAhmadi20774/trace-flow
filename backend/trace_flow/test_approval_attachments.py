from pathlib import Path
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings

from .models import Device


class ApprovalAttachmentTests(TestCase):
    def setUp(self):
        media = TemporaryDirectory()
        self.addCleanup(media.cleanup)
        self.media = Path(media.name)
        settings = override_settings(MEDIA_ROOT=media.name)
        settings.enable()
        self.addCleanup(settings.disable)
        owner = get_user_model().objects.create_user(username="inspector", is_staff=True)
        self.client.force_login(owner)
        self.device = Device.objects.create(name="Inspection station")
        workflow = self.client.post("/api/workflows/", {"name": "Release", "stages": [
            {"name": "Inspect", "responsible_id": owner.pk},
            {"name": "Pack", "responsible_id": owner.pk, "requires": [0]},
        ]}, content_type="application/json").json()
        self.batch = self.client.post("/api/batches/", {"address": "WAREHOUSE-6", "quantity": 10,
            "workflow_id": workflow["id"], "device_id": self.device.pk}, content_type="application/json").json()["id"]
        self.first, self.second = (stage["id"] for stage in workflow["stages"])

    def approve(self, stage, *files, note=""):
        return self.client.post(f"/api/batches/{self.batch}/stages/{stage}/approve/", {"note": note, "attachments": files})

    def test_multiple_uploads_are_saved_and_downloaded_as_attachments(self):
        uploads = [("بازرسی.pdf", b"%PDF-1.7 evidence"), ("readings.xlsx", b"inspection measurements")]
        result = self.approve(self.first, *(SimpleUploadedFile(name, content) for name, content in uploads), note="Checked.")
        self.assertEqual(result.status_code, 201)
        history = self.client.get("/api/batches/").json()["batches"][0]["history"]
        self.assertEqual(history[0]["note"], "Checked.")
        self.assertEqual(history, result.json()["history"])
        for uploaded, (name, content) in zip(history[0]["attachments"], uploads, strict=True):
            self.assertEqual((uploaded["name"], uploaded["size"]), (name, len(content)))
            response = self.client.get(uploaded["url"])
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response["Content-Type"], "application/octet-stream")
            self.assertTrue(response["Content-Disposition"].startswith("attachment;"))
            self.assertEqual(response["X-Content-Type-Options"], "nosniff")
            self.assertEqual(b"".join(response.streaming_content), content)

    def test_attachments_require_sign_in_even_if_url_is_known(self):
        result = self.approve(self.first, SimpleUploadedFile("notes.txt", b"notes"))
        self.assertEqual(result.status_code, 201)
        url = result.json()["history"][0]["attachments"][0]["url"]
        self.client.logout()
        self.assertEqual(self.client.get(url).status_code, 401)

    def test_waiting_stage_does_not_store_any_files(self):
        result = self.approve(self.second, SimpleUploadedFile("notes.docx", b"notes"))
        self.assertEqual(result.status_code, 409)
        self.assertEqual(list(self.media.rglob("*")), [])

    @override_settings(APPROVAL_MAX_FILE_BYTES=5, APPROVAL_MAX_FILES=2)
    def test_rejected_uploads_do_not_approve_or_store_any_files(self):
        self.assertEqual(self.approve(self.first, SimpleUploadedFile("big.bin", b"excess")).status_code, 400)
        files = [SimpleUploadedFile(f"file-{i}.txt", b"text") for i in range(3)]
        self.assertEqual(self.approve(self.first, *files).status_code, 400)
        self.assertEqual(list(self.media.rglob("*")), [])
        self.assertEqual(self.client.get("/api/batches/").json()["batches"][0]["history"], [])

    def test_duplicate_approval_does_not_store_more_files(self):
        self.assertEqual(self.approve(self.first, SimpleUploadedFile("original.txt", b"first")).status_code, 201)
        self.assertEqual(self.approve(self.first, SimpleUploadedFile("duplicate.txt", b"second")).status_code, 409)
        history = self.client.get("/api/batches/").json()["batches"][0]["history"]
        self.assertEqual(len(history), 1)
        self.assertEqual([item["name"] for item in history[0]["attachments"]], ["original.txt"])
        self.assertEqual(len([path for path in self.media.rglob("*") if path.is_file()]), 1)
