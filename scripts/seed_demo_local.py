import csv
import json
import os
from pathlib import Path
import secrets
import subprocess


USERNAMES = ("2", "3", "4", "5", "6")
ROOT = Path(__file__).resolve().parents[1]
SYSTEM32 = Path(os.environ["SystemRoot"]) / "System32"
DESTINATION = Path(os.environ["LOCALAPPDATA"]) / "TraceFlow" / "demo-accounts.json"


def load_or_create_passwords():
    if DESTINATION.exists():
        return json.loads(DESTINATION.read_text(encoding="utf-8"))
    values = set()
    while len(values) < len(USERNAMES):
        values.add(str(1000 + secrets.randbelow(9000)))
    passwords = dict(zip(USERNAMES, sorted(values), strict=True))
    identity = subprocess.check_output([SYSTEM32 / "whoami.exe", "/user", "/fo", "csv", "/nh"], text=True)
    sid = next(csv.reader(identity.splitlines()))[1]
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    with DESTINATION.open("x", encoding="utf-8") as output:
        subprocess.run([SYSTEM32 / "icacls.exe", DESTINATION, "/grant:r", f"*{sid}:(F)", "/inheritance:r"],
                       check=True, stdout=subprocess.DEVNULL)
        json.dump(passwords, output, indent=2)
        output.write("\n")
    return passwords


if __name__ == "__main__":
    subprocess.run(["docker", "compose", "exec", "-T", "backend", "python", "-m", "django", "seed_demo"],
                   cwd=ROOT, input=json.dumps(load_or_create_passwords()), text=True, check=True)
    print(f"Demo account file: {DESTINATION}")
