import secrets
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / ".env"
PSQL = [
    "docker", "exec", "-i", "shared-postgres-postgres-1", "sh", "-c",
    'exec psql -X -Atq -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d postgres',
]


def run_sql(sql):
    return subprocess.run(PSQL, input=sql, text=True, check=True, stdout=subprocess.PIPE).stdout.strip()


def main():
    if ENV_FILE.exists():
        raise SystemExit("An .env file already exists; no changes made.")

    exists = run_sql(
        "SELECT EXISTS (SELECT FROM pg_roles WHERE rolname = 'trace_flow') "
        "OR EXISTS (SELECT FROM pg_database WHERE datname = 'trace_flow');\n"
    )
    if exists != "f":
        raise SystemExit("The trace_flow database or role already exists; no changes made.")

    password = secrets.token_hex(32)
    django_key = secrets.token_hex(48)
    run_sql(
        f"CREATE ROLE trace_flow WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '{password}';\n"
        "CREATE DATABASE trace_flow OWNER trace_flow;\n"
    )
    with ENV_FILE.open("x", encoding="utf-8") as local_settings:
        local_settings.write(
            f"DJANGO_SECRET_KEY={django_key}\n"
            "POSTGRES_DB=trace_flow\nPOSTGRES_USER=trace_flow\n"
            f"POSTGRES_PASSWORD={password}\n"
        )
    print("Created the trace_flow database, application role, and local .env.")


if __name__ == "__main__":
    main()