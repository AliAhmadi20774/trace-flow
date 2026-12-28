import json
import os
import secrets
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


BASE = "http://127.0.0.1:8080"
ROOT = Path(__file__).resolve().parents[1]


def django_shell(source):
    subprocess.run(
        ["docker", "compose", "exec", "-T", "backend", "python", "-m", "django", "shell"],
        cwd=ROOT, input=source, text=True, check=True,
    )


def api_batch(page, address):
    return next(
        item for item in page.request.get(f"{BASE}/api/batches/").json()["batches"]
        if item["address"] == address
    )


def matrix_row(page, title):
    return page.get_by_role("row").filter(has=page.get_by_text(title, exact=True))


def main():
    suffix = secrets.token_hex(6)
    username = f"smoke_{suffix}"
    workflow = f"Dispatch {suffix}"
    device_name = f"Smoke test press {suffix}"
    address = f"https://inventory.example/batches/B-{suffix}"
    edited_address = f"https://inventory.example/batches/B-{suffix}-EDITED"
    password = secrets.token_hex(24)
    fixture_created = False
    errors = []

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.on("pageerror", lambda error: errors.append(str(error)))
        try:
            page.goto(BASE)
            expect(page.get_by_role("heading", name="Sign in", exact=True)).to_be_visible(timeout=5000)
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth")

            django_shell(
                "from django.contrib.auth import get_user_model\n"
                f"get_user_model().objects.create_user({username!r}, password={password!r})\n"
            )
            fixture_created = True
            csrf = next(cookie["value"] for cookie in page.context.cookies() if cookie["name"] == "csrftoken")
            login = page.request.post(
                f"{BASE}/api/session/",
                data={"username": username, "password": password},
                headers={"X-CSRFToken": csrf, "Origin": BASE},
            )
            assert login.ok, login.status
            page.set_viewport_size({"width": 1366, "height": 900})
            page.reload()
            csrf = next(cookie["value"] for cookie in page.context.cookies() if cookie["name"] == "csrftoken")

            page.get_by_role("button", name="فارسی", exact=True).click()
            expect(page.locator("html")).to_have_attribute("dir", "rtl")
            expect(page.get_by_role("heading", name="مدیریت بچ‌ها", exact=True)).to_be_visible()
            assert "Vazirmatn" in page.locator("body").evaluate("element => getComputedStyle(element).fontFamily")
            page.get_by_role("button", name="English", exact=True).click()
            expect(page.locator("html")).to_have_attribute("dir", "ltr")

            demo_user_id = next(
                item["id"] for item in page.request.get(f"{BASE}/api/users/").json()["users"]
                if item["username"] == username
            )
            workflow_response = page.request.post(
                f"{BASE}/api/workflows/",
                data=json.dumps({
                    "name": workflow,
                    "stages": [
                        {"name": "Test", "responsible_id": demo_user_id},
                        {"name": "Inspect", "responsible_id": demo_user_id, "requires": [0]},
                        {"name": "Pack", "responsible_id": demo_user_id, "requires": [0, 1]},
                    ],
                }),
                headers={"Content-Type": "application/json", "X-CSRFToken": csrf, "Origin": BASE},
            )
            assert workflow_response.ok, workflow_response.text()

            page.reload()
            page.get_by_role("button", name="Devices", exact=True).click()
            expect(page.get_by_role("button", name="Workflows", exact=True)).to_have_count(0)
            page.get_by_label("Device name", exact=True).fill(device_name)
            page.get_by_label("Workflow", exact=True).select_option(label=workflow)
            page.get_by_role("button", name="Add device", exact=True).click()
            expect(page.get_by_role("heading", name=device_name, exact=True)).to_be_visible()

            page.get_by_role("button", name="Batches", exact=True).click()
            batch_device_filter = page.get_by_label("Filter by device", exact=True)
            expect(batch_device_filter.locator("option[value='']")).to_have_count(0)
            assert batch_device_filter.input_value()
            expect(page.locator(".batch-device-matrix")).to_have_count(1)
            page.get_by_role("button", name="New batch", exact=True).click()
            registration = page.locator("#batch-form")
            assert registration.locator("input, select").evaluate_all(
                "fields => fields.map(field => field.name)"
            ) == ["address", "quantity", "device_id"]
            expect(registration.get_by_role("combobox", name="Workflow", exact=True)).to_have_count(0)
            registration.get_by_label("Batch address", exact=True).fill(address)
            registration.get_by_label("Quantity", exact=True).fill("12")
            registration.get_by_label("Device", exact=True).select_option(label=device_name)
            page.get_by_role("button", name="Register batch", exact=True).click()

            page.get_by_label("Filter by device", exact=True).select_option(label=device_name)
            matrix = page.get_by_role("region", name="Batch matrix")
            expect(matrix).to_be_visible()
            table = matrix.get_by_role("table", name=f"Batch matrix for device {device_name}")
            expect(table).to_be_visible()
            expect(matrix.locator(".batch-device-matrix")).to_have_count(1)
            expect(table.get_by_role("columnheader", name="Device", exact=True)).to_have_count(0)
            expect(table.get_by_role("columnheader", name="Batch", exact=True)).to_be_visible()
            for stage_name in ("Test", "Inspect", "Pack"):
                expect(table.get_by_role("columnheader", name=stage_name, exact=True)).to_be_visible()

            row = page.locator("table.batch-matrix:visible tbody tr").first
            expect(row).to_have_count(1)
            expect(row.get_by_role("button", name="Edit batch", exact=True)).to_be_visible()
            expect(row.get_by_role("button", name="Delete", exact=True)).to_have_count(0)
            test_cell = row.locator("td.matrix-stage-cell").nth(0)
            expect(test_cell).to_be_visible()
            tooltip = test_cell.get_attribute("data-tooltip") or ""
            assert "Waiting for approval" in tooltip
            assert "approved" not in tooltip.lower()
            expect(test_cell.locator(".matrix-status.active")).to_have_count(1)
            test_cell.hover()
            page.wait_for_timeout(200)
            assert float(test_cell.evaluate("element => getComputedStyle(element, '::after').opacity")) >= 0.99
            if os.environ.get("TRACE_FLOW_MATRIX_SCREENSHOT"):
                page.screenshot(path=os.environ["TRACE_FLOW_MATRIX_SCREENSHOT"], full_page=True)

            test_cell.click()
            approval = page.get_by_role("dialog", name="Approve stage")
            expect(approval).to_be_visible()
            expect(approval.get_by_text("Test", exact=True)).to_be_visible()
            approval.get_by_label("Note (optional)", exact=True).fill("Measurements verified.")
            approval.get_by_label("Attachments (optional)", exact=True).set_input_files({
                "name": "inspection.pdf",
                "mimeType": "application/pdf",
                "buffer": b"%PDF-1.7\nsmoke fixture\n",
            })
            approval.get_by_role("button", name="Confirm approval", exact=True).click()
            expect(approval).to_be_hidden()

            page.get_by_role("button", name="Live flow", exact=True).click()
            flow_lane = page.get_by_role("region", name=f"Device {device_name}")
            expect(flow_lane).to_be_visible()
            if os.environ.get("TRACE_FLOW_FLOW_SCREENSHOT"):
                page.screenshot(path=os.environ["TRACE_FLOW_FLOW_SCREENSHOT"], full_page=True)
            flow_details = flow_lane.get_by_role("button", name=f"View details for batch {address}", exact=True)
            expect(flow_details).to_be_visible()
            expect(flow_details.locator("strong")).to_have_text(f"{device_name} · 12 units")
            expect(flow_details.locator(".flow-card-identity .muted")).not_to_be_empty()
            assert address not in flow_details.inner_text()
            flow_details.click()
            live_details = page.get_by_role("dialog", name="Stage details")
            expect(live_details).to_be_visible()
            expect(live_details.locator("#stage-details-address")).to_have_text(f"Batch address: {address}")
            expect(live_details.get_by_text("Inspect", exact=True)).to_be_visible()
            expect(live_details.get_by_role("button", name="Approve stage", exact=True)).to_be_visible()
            live_details.get_by_role("button", name="Close", exact=True).click()
            expect(live_details).to_be_hidden()
            approve = flow_lane.get_by_role("button", name=f"Approve Inspect for batch {address}", exact=True)
            expect(approve).to_be_visible()
            approve.click()
            approval = page.get_by_role("dialog", name="Approve stage")
            approval.get_by_label("Note (optional)", exact=True).fill("Measurements verified.")
            approval.get_by_label("Attachments (optional)", exact=True).set_input_files({
                "name": "inspection.pdf",
                "mimeType": "application/pdf",
                "buffer": b"%PDF-1.7\nsmoke fixture\n",
            })
            approval.get_by_role("button", name="Confirm approval", exact=True).click()
            expect(approval).to_be_hidden()

            page.get_by_role("button", name="Batches", exact=True).click()
            row = page.locator("table.batch-matrix:visible tbody tr").first
            test_cell = row.locator("td.matrix-stage-cell").nth(0)
            expect(test_cell).to_be_visible()
            tooltip = test_cell.get_attribute("data-tooltip") or ""
            assert username in tooltip and "Measurements verified." in tooltip
            assert "Attachments: 1" in tooltip
            expect(test_cell.locator(".matrix-status.approved")).to_have_count(1)
            test_cell.click()
            details = page.get_by_role("dialog", name="Approval details")
            expect(details).to_be_visible()
            expect(details.locator("#stage-details-approved-by")).to_have_text(username)
            expect(details.get_by_text("inspection.pdf", exact=True)).to_be_visible()
            details.get_by_role("button", name="Close", exact=True).click()
            expect(details).to_be_hidden()
            page.get_by_role("button", name="فارسی", exact=True).click()
            expect(page.locator("html")).to_have_attribute("dir", "rtl")
            row = page.locator("table.batch-matrix:visible tbody tr").first
            fa_tooltip = row.locator("td.matrix-stage-cell").nth(0).get_attribute("data-tooltip") or ""
            assert "تأییدکننده:" in fa_tooltip and "پیوست‌ها: ۱" in fa_tooltip
            page.get_by_role("button", name="English", exact=True).click()
            row = page.locator("table.batch-matrix:visible tbody tr").first
            expect(row).to_have_count(1)
            expect(row.locator("td.matrix-stage-cell").nth(1)).to_be_visible()
            row.get_by_role("button", name="Edit batch", exact=True).click()
            editor = page.get_by_role("dialog", name="Edit batch")
            editor.get_by_label("Batch address", exact=True).fill(edited_address)
            editor.get_by_label("Quantity", exact=True).fill("20")
            editor.get_by_role("button", name="Save changes", exact=True).click()
            row = page.locator("table.batch-matrix:visible tbody tr").first
            expect(row).to_have_count(1)
            expect(row.get_by_text(f"{device_name} · 20 units", exact=True)).to_be_visible()

            row.get_by_role("button", name="Edit batch", exact=True).click()
            editor = page.get_by_role("dialog", name="Edit batch")
            expect(editor.get_by_role("button", name="Delete batch", exact=True)).to_be_visible()
            editor.get_by_role("button", name="Delete batch", exact=True).click()
            confirmation = page.get_by_role("dialog", name="Delete batch?")
            confirmation.get_by_role("button", name="Delete batch", exact=True).click()
            expect(page.locator("tbody tr")).to_have_count(0)
            duplicate = page.request.post(
                f"{BASE}/api/batches/",
                data=json.dumps({"address": edited_address, "quantity": 7, "device_id": next(item["id"] for item in page.request.get(f"{BASE}/api/devices/").json()["devices"] if item["name"] == device_name)}),
                headers={"Content-Type": "application/json", "X-CSRFToken": csrf, "Origin": BASE},
            )
            assert duplicate.ok and duplicate.json()["address"] == edited_address

            page.set_viewport_size({"width": 390, "height": 844})
            assert page.locator(".batch-matrix-wrap").evaluate("element => element.scrollWidth <= element.clientWidth")
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
            assert not errors, errors
            print(json.dumps({
                "matrix": {"rows": 1, "stage_columns": ["Test", "Inspect", "Pack"], "tooltip_verified": True},
                "approval": {"actor_recorded": True, "note_and_attachment_verified": True},
                "edit_delete_duplicate": {"hard_deleted": True, "duplicate_address_allowed": True},
            }))
        finally:
            browser.close()
            if fixture_created:
                django_shell(
                    "from django.contrib.auth import get_user_model\n"
                    "from trace_flow.models import Batch, Device, Workflow\n"
                    f"Batch.objects.filter(address__in={(address, edited_address)!r}).delete()\n"
                    f"Device.objects.filter(name={device_name!r}).update(default_workflow=None)\n"
                    f"Device.objects.filter(name={device_name!r}).delete()\n"
                    f"Workflow.objects.filter(name={workflow!r}).delete()\n"
                    f"get_user_model().objects.filter(username={username!r}).delete()\n"
                    f"assert not Batch.objects.filter(address__in={(address, edited_address)!r}).exists()\n"
                    f"assert not Device.objects.filter(name={device_name!r}).exists()\n"
                    f"assert not Workflow.objects.filter(name={workflow!r}).exists()\n"
                    f"assert not get_user_model().objects.filter(username={username!r}).exists()\n"
                )


if __name__ == "__main__":
    main()
