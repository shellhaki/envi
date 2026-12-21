"""Set missing production integration secrets without touching local dev settings."""
import getpass
import json
import re
import subprocess
from pathlib import Path

SERVER = Path(__file__).resolve().parents[2] / "server"


def main():
    wrangler = ["bunx", "wrangler", "secret"]
    existing = json.loads(subprocess.check_output(wrangler + ["list"], cwd=SERVER))
    names = {item["name"] for item in existing}
    values = {}
    for name in ("VERCEL_INTEGRATION_SLUG", "VERCEL_CLIENT_ID",
                 "VERCEL_CLIENT_SECRET", "ENVI_VERCEL_SYNC_KEY"):
        if name in names:
            continue
        value = getpass.getpass(f"{name} (hidden): ").strip()
        if not value:
            raise SystemExit("Missing value. Nothing uploaded.")
        if name == "ENVI_VERCEL_SYNC_KEY" and not re.fullmatch(r"[a-fA-F0-9]{64}", value):
            raise SystemExit("Expected a 32-byte hex key. Nothing uploaded.")
        if name == "VERCEL_INTEGRATION_SLUG" and not re.fullmatch(r"[a-z0-9-]{1,32}", value):
            raise SystemExit("Enter the integration slug only. Nothing uploaded.")
        values[name] = value
    if values:
        subprocess.run(wrangler + ["bulk"], input=json.dumps(values), text=True,
                       cwd=SERVER, check=True)
    else:
        print("All required Vercel secret names are present.")


if __name__ == "__main__":
    main()
