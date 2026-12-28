import os
import runpy
from pathlib import Path
from unittest.mock import patch

from django.test import SimpleTestCase


class SettingsContractTests(SimpleTestCase):
    settings_path = Path(__file__).with_name("settings.py")

    def load_settings(self, local_demo):
        environment = {
            "DJANGO_SECRET_KEY": "isolated-settings-test-key",
            "TRACE_FLOW_LOCAL_DEMO": "1" if local_demo else "0",
        }
        with patch.dict(os.environ, environment, clear=False):
            return runpy.run_path(str(self.settings_path))

    def test_password_validators_are_disabled_in_all_modes(self):
        normal = self.load_settings(local_demo=False)
        demo = self.load_settings(local_demo=True)
        self.assertEqual(normal["AUTH_PASSWORD_VALIDATORS"], [])
        self.assertEqual(demo["AUTH_PASSWORD_VALIDATORS"], [])
