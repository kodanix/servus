// Exercise the installed runtime against a disposable profile across versions.
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Backend } = require("../src/backend.cjs");
const root = path.resolve(process.argv[2]);
const runtime = path.resolve(process.argv[3]);
const mode = process.argv[4];
const expectedVersion = process.argv[5] || require("../package.json").version;
if (
  !root.split(path.sep).includes("artifacts") ||
  !["seed", "verify"].includes(mode)
)
  throw new Error("Use an artifacts profile and seed/verify mode.");
const backend = new Backend({ root, runtime });
const fixturePath = path.join(root, "upgrade-fixture.json");
const contents = "A saved conversation survives an application upgrade.";
(async () => {
  try {
    const system = await backend.start();
    if (mode === "seed") {
      assert.equal(system.version, expectedVersion);
      const project = await backend.request("/api/projects", {
        name: "Upgrade preservation",
        template_id: "custom",
      });
      const created = await backend.request("/api/text/chats", {
        title: "Saved before upgrade",
      });
      const chat = await backend.request(
        `/api/text/chats/${created.id}`,
        { temperature: 0.37, system_prompt: "Preserve my settings." },
        "PATCH",
      );
      const fixture = { project, chat };
      fs.writeFileSync(fixturePath, JSON.stringify(fixture));
      fs.writeFileSync(path.join(project.folder, "preserve.txt"), contents);
      fs.writeFileSync(
        path.join(root, "data/models/preserve.marker"),
        contents,
      );
      await backend.stop();
      const environment = Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) =>
            !key.startsWith("PYTHON") &&
            !key.startsWith("UV_") &&
            key !== "VIRTUAL_ENV",
        ),
      );
      execFileSync(
        backend.python,
        [
          "-c",
          [
            "import json,sys",
            "from pathlib import Path",
            "from servus.core.config import Settings",
            "from servus.infrastructure.persistence.store import Store",
            "root=Path(sys.argv[1])",
            "store=Store(Settings(data_dir=root/'data', projects_dir=root/'Projects'))",
            "record=store.get('chat', json.loads((root/'upgrade-fixture.json').read_text())['chat']['id'])",
            "record['messages']=[{'id':'upgrade-user','role':'user','content':'Remember this fixture.','status':'completed'}, {'id':'upgrade-assistant','role':'assistant','content':sys.argv[2],'status':'completed'}]",
            "store.persist('chat',record,Path(record['folder'])/'chat.json')",
            "store.close()",
          ].join("\n"),
          root,
          contents,
        ],
        { env: environment, windowsHide: true, stdio: "pipe" },
      );
    } else {
      assert.equal(system.version, expectedVersion);
      const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
      const chat = await backend.request(`/api/text/chats/${fixture.chat.id}`);
      assert.equal(chat.title, "Saved before upgrade");
      assert.equal(chat.temperature, 0.37);
      assert.equal(chat.system_prompt, "Preserve my settings.");
      assert.equal(chat.messages[1].content, contents);
      assert.equal(
        fs.readFileSync(
          path.join(fixture.project.folder, "preserve.txt"),
          "utf8",
        ),
        contents,
      );
      assert.equal(
        fs.readFileSync(path.join(root, "data/models/preserve.marker"), "utf8"),
        contents,
      );
      const updates = await backend.request(
        `/api/text/chats/${chat.id}/updates`,
      );
      assert.ok(updates.revision);
      const templates = await backend.request("/api/tasks/templates");
      assert.equal(templates.length, 10);
      const backups = fs.readdirSync(path.join(root, "data/backups"));
      assert.ok(
        backups.some((name) => name.startsWith(`before-${expectedVersion}-`)),
      );
    }
    console.log(
      JSON.stringify({ mode, version: system.version, passed: true }),
    );
  } finally {
    if (backend.child) await backend.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
