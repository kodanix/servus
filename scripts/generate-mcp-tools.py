"""Write the tool reference from an isolated app, never the user's workspace."""

import json
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient

from servus.app.factory import create_app
from servus.core.config import Settings

root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="servus-tools-reference-") as directory:
    temporary = Path(directory)
    settings = Settings(data_dir=temporary / "data", projects_dir=temporary / "Projects")
    with TestClient(create_app(settings)) as client:
        response = client.get("/api/assistant/tools")
        response.raise_for_status()
        catalogue = response.json()
(root / "docs/mcp-tools.json").write_text(
    json.dumps(catalogue, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
)
print(f"Wrote {len(catalogue)} tool definitions.")
