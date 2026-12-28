import json
from collections import Counter
import os
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from smoke_browser import BASE
from smoke_users import sign_in


if __name__ == "__main__":
    credentials = Path(os.environ["LOCALAPPDATA"]) / "TraceFlow" / "demo-accounts.json"
    users = json.loads(credentials.read_text(encoding="utf-8"))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1600, "height": 1000})
        page.goto(BASE)
        page.evaluate("localStorage.setItem('trace-flow-locale', 'en')")
        page.reload()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        for user, password in users.items():
            result = sign_in(page, user, password)
            payload = result.json()
            assert result.ok and payload["user"] == user and payload["role"] == "expert" and not payload["can_manage_users"] and isinstance(payload["user_id"], int)
            csrf = next(cookie["value"] for cookie in page.context.cookies() if cookie["name"] == "csrftoken")
            assert page.request.delete(f"{BASE}/api/session/", headers={"X-CSRFToken": csrf, "Origin": BASE}).status == 204
        first_user, first_password = next(iter(users.items()))
        assert sign_in(page, first_user, first_password).ok
        page.goto(BASE)
        page.get_by_role("tab", name="Batches", exact=True).click()
        expect(page.get_by_role("heading", name="Batch management", exact=True)).to_be_visible()
        batch_device_filter = page.get_by_label("Filter by device", exact=True)
        expect(batch_device_filter.locator("option[value='']")).to_have_count(0)
        assert batch_device_filter.input_value()
        expect(page.locator(".batch-device-matrix")).to_have_count(1)
        page.get_by_role("button", name="فارسی", exact=True).click()
        expect(page.get_by_role("heading", name="مدیریت بچ‌ها", exact=True)).to_be_visible()
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        if os.environ.get("TRACE_FLOW_PERSIAN_SCREENSHOT"):
            page.screenshot(path=os.environ["TRACE_FLOW_PERSIAN_SCREENSHOT"], full_page=True)
        page.get_by_role("button", name="English", exact=True).click()
        expect(page.get_by_role("heading", name="Batch management", exact=True)).to_be_visible()
        page.get_by_role("button", name="Overview", exact=True).click()
        expect(page.get_by_role("heading", name="All batches", exact=True)).to_be_visible()
        assert page.locator("#overview-table table.overview-table tbody tr").count() >= 24
        expect(page.get_by_role("button", name="View stages", exact=True).first).to_be_visible()
        page.get_by_role("button", name="Batch matrix", exact=True).click()
        expect(page.get_by_role("heading", name="Batch management", exact=True)).to_be_visible()

        page.get_by_role("tab", name="Devices", exact=True).click()
        expect(page.get_by_role("button", name="Manage workflows", exact=True)).to_be_visible()
        page.get_by_role("button", name="Manage workflows", exact=True).click()
        expect(page.get_by_role("heading", name="Workflow builder", exact=True)).to_be_visible()
        expect(page.locator("#stage-map")).to_be_visible()
        page.get_by_role("tab", name="Batches", exact=True).click()
        expect(page.get_by_role("heading", name="Batch management", exact=True)).to_be_visible()

        demo = [
            batch for batch in page.request.get(f"{BASE}/api/batches/").json()["batches"]
            if batch["address"].startswith("WP-1404-")
        ]
        assert len(demo) == 24
        devices = Counter(batch["device"]["name"] for batch in demo)
        statuses = Counter(batch["status"] for batch in demo)
        assert set(devices.values()) == {6} and len(devices) == 4
        assert sum(len(batch["history"]) for batch in demo) >= 48

        batch_024 = next(batch for batch in demo if batch["address"] == "WP-1404-024")
        device_024 = batch_024["device"]["name"]
        page.get_by_role("button", name="Overview", exact=True).click()
        page.get_by_label("Filter all batches by device", exact=True).select_option(label=device_024)
        expected_device_rows = sum(batch["device"]["name"] == device_024 for batch in demo)
        overview_rows = page.locator("#overview-table table.overview-table tbody tr")
        assert overview_rows.count() >= expected_device_rows
        assert all(device_024 in text for text in overview_rows.all_inner_texts())
        page.get_by_role("button", name="View stages", exact=True).first.click()
        details = page.get_by_role("dialog", name="Batch stages")
        expect(details).to_be_visible()
        expect(details.get_by_text("Approved by", exact=True).first).to_be_visible()
        details.get_by_role("button", name="Close", exact=True).click()
        page.get_by_role("button", name="Batch matrix", exact=True).click()
        batch_device_filter.select_option(label=device_024)
        page.get_by_label("Search batches", exact=True).fill("WP-1404-")
        table = page.get_by_role("table", name=f"Batch matrix for device {device_024}")
        expect(table).to_be_visible()
        expect(page.locator(".batch-device-matrix")).to_have_count(1)
        expect(table.locator("tbody tr")).to_have_count(6)
        assert table.get_by_role("columnheader", name="Device", exact=True).count() == 0
        demo_row = table.get_by_role("row").filter(has=page.get_by_text(f"{device_024} · {batch_024['quantity']} units", exact=True))
        expect(demo_row).to_have_count(1)
        expect(demo_row.get_by_role("button", name="Edit batch", exact=True)).to_be_visible()
        expect(demo_row.get_by_role("button", name="Delete", exact=True)).to_have_count(0)
        expect(demo_row.locator("td.matrix-stage-cell").filter(has=page.locator(".matrix-status.approved"))).to_have_count(4)
        assert all(
            "Approved by" in (cell.get_attribute("data-tooltip") or "")
            for cell in demo_row.locator("td.matrix-stage-cell").all()
            if cell.get_attribute("data-tooltip") and "Approved by" in cell.get_attribute("data-tooltip")
        )

        panel = page.locator(".batch-matrix-panel").bounding_box()
        matrix_wrap = page.locator(".batch-matrix-wrap")
        assert panel and panel["width"] > 1200
        horizontal_scroll = matrix_wrap.evaluate("element => element.scrollWidth > element.clientWidth")
        assert not horizontal_scroll
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        if os.environ.get("TRACE_FLOW_DESKTOP_SCREENSHOT"):
            page.screenshot(path=os.environ["TRACE_FLOW_DESKTOP_SCREENSHOT"], full_page=True)

        page.get_by_label("Filter by device", exact=True).select_option(label="میز تست برق و عملکرد")
        page.get_by_label("Search batches", exact=True).fill("WP-1404-")
        expect(page.locator(".batch-device-matrix")).to_have_count(1)
        table = page.get_by_role("table", name="Batch matrix for device میز تست برق و عملکرد")
        expect(table.locator("tbody tr")).to_have_count(6)
        page.get_by_label("Filter by status", exact=True).select_option(label="Completed")
        expect(table.locator("tbody tr")).to_have_count(sum(
            batch["device"]["name"] == "میز تست برق و عملکرد" and batch["status"] == "completed" for batch in demo
        ))
        assert not errors, errors
        print(json.dumps({
            "demo_accounts_verified": len(users),
            "batches": len(demo),
            "devices": devices,
            "statuses": statuses,
            "desktop_matrix": {"width": round(panel["width"]), "horizontal_scroll": horizontal_scroll},
        }))
        browser.close()
