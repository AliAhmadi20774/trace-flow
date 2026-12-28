import os
import secrets

from playwright.sync_api import expect, sync_playwright

from smoke_browser import BASE, django_shell


def sign_in(page, username, password):
    page.request.get(f"{BASE}/api/session/")
    csrf = next(cookie["value"] for cookie in page.context.cookies() if cookie["name"] == "csrftoken")
    return page.request.post(f"{BASE}/api/session/", data={"username": username, "password": password},
                             headers={"X-CSRFToken": csrf, "Origin": BASE})


def main():
    suffix = secrets.token_hex(7)
    manager, username = f"smoke_manager_{suffix}", f"smoke_operator_{suffix}"
    manager_password, initial = [secrets.token_urlsafe(25) for _ in range(2)]
    replacement = "37"
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="msedge")
        page = browser.new_page(viewport={"width": 1366, "height": 900})
        operator = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        created = False
        try:
            django_shell("from django.contrib.auth import get_user_model\n"
                         f"get_user_model().objects.create_user(username={manager!r}, password={manager_password!r}, is_staff=True)\n")
            created = True
            assert sign_in(page, manager, manager_password).ok
            page.goto(BASE)
            page.get_by_role("tab", name="Users", exact=True).click(timeout=5000)
            expect(page.get_by_role("heading", name="Users", exact=True)).to_be_visible()
            page.get_by_role("button", name="Add user", exact=True).click()
            dialog = page.get_by_role("dialog", name="Add user")
            dialog.get_by_label("Username", exact=True).fill(username)
            dialog.get_by_label("Password", exact=True).fill(initial)
            dialog.get_by_role("button", name="Create user").click()
            row = page.get_by_role("listitem").filter(has_text=username)
            expect(row.get_by_text(username, exact=True)).to_be_visible()
            expect(row.get_by_text("Active", exact=True)).to_be_visible()

            assert sign_in(operator, username, initial).ok
            operator.goto(BASE)
            expect(operator.get_by_role("heading", name="Live flow")).to_be_visible()
            expect(operator.get_by_role("tab", name="Users", exact=True)).to_have_count(0)
            assert operator.request.get(f"{BASE}/api/user-management/").status == 403

            page.get_by_role("button", name=f"Edit user {username}", exact=True).click()
            dialog = page.get_by_role("dialog", name="Edit user")
            dialog.get_by_label("New password (optional)").fill(replacement)
            dialog.get_by_role("button", name="Save changes").click()
            expect(dialog).to_be_hidden()
            assert operator.request.get(f"{BASE}/api/session/").json()["user"] is None
            assert sign_in(operator, username, initial).status == 401
            assert sign_in(operator, username, replacement).ok

            page.get_by_role("button", name=f"Edit user {username}", exact=True).click()
            dialog.get_by_label("Active account").uncheck()
            dialog.get_by_role("button", name="Save changes").click()
            expect(dialog).to_be_hidden()
            expect(row.get_by_text("Inactive", exact=True)).to_be_visible()
            assert sign_in(operator, username, replacement).status == 401
            page.reload()
            page.get_by_role("tab", name="Users", exact=True).click()
            expect(row.get_by_text("Inactive", exact=True)).to_be_visible()
            expect(page.get_by_role("button", name=f"Edit user {manager}", exact=True)).to_have_count(0)
            page.set_viewport_size({"width": 390, "height": 844})
            assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
            page.set_viewport_size({"width": 1366, "height": 900})
            if os.environ.get("TRACE_FLOW_USERS_SCREENSHOT"):
                page.screenshot(path=os.environ["TRACE_FLOW_USERS_SCREENSHOT"], full_page=True)
            page.get_by_role("button", name=f"Edit user {username}", exact=True).click()
            dialog.get_by_label("Active account").check()
            dialog.get_by_role("button", name="Save changes").click()
            expect(dialog).to_be_hidden()
            expect(row.get_by_text("Active", exact=True)).to_be_visible()
            assert sign_in(operator, username, replacement).ok
            page.get_by_role("button", name="Change my password", exact=True).click()
            credentials_dialog = page.get_by_role("dialog", name="Change my password", exact=True)
            credentials_dialog.get_by_label("Current password", exact=True).fill(manager_password)
            credentials_dialog.get_by_label("New password", exact=True).fill("58")
            credentials_dialog.get_by_role("button", name="Save password", exact=True).click()
            expect(credentials_dialog).to_be_hidden()
            assert page.request.get(f"{BASE}/api/session/").json()["can_manage_users"]
            assert sign_in(operator, manager, "58").ok
            assert not errors, errors
            print("User creation, role restrictions, password reset, deactivation, and reactivation verified.")
        finally:
            browser.close()
            if created:
                django_shell("from django.contrib.auth import get_user_model\n"
                             f"get_user_model().objects.filter(username__in={(manager, username)!r}).delete()\n"
                             f"assert not get_user_model().objects.filter(username__in={(manager, username)!r}).exists()\n")


if __name__ == "__main__":
    main()
