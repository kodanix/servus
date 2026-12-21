const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { Backend } = require("../src/backend.cjs");
const root = path.resolve(process.argv[2]);
const runtime = path.resolve(process.argv[3]);
if (!root.split(path.sep).includes("artifacts"))
  throw new Error("Use a disposable artifacts profile.");
const backend = new Backend({ root, runtime });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function wait(route, predicate) {
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const record = await backend.request(route);
    if (predicate(record)) return record;
    if (["failed", "cancelled"].includes(record.status))
      throw new Error(record.error || record.message);
    await pause(250);
  }
  throw new Error("Timed out: " + route);
}
async function raw(route, options = {}) {
  const response = await fetch(backend.origin + route, {
    ...options,
    headers: {
      "X-Servus-Client": "1",
      "X-Servus-Desktop-Token": backend.token,
    },
  });
  if (!response.ok) throw new Error(await response.text());
  return response;
}
async function importFile(project, filename, data) {
  const imported = await (
    await raw(
      `/api/projects/${project.id}/documents?filename=${encodeURIComponent(filename)}`,
      { method: "POST", body: data },
    )
  ).json();
  await wait(`/api/projects/${project.id}/documents`, (records) => {
    const record = records.find((value) => value.id === imported.document.id);
    if (record?.status === "failed") throw new Error(record.error);
    return record?.status === "ready";
  });
  return backend.request(`/api/documents/${imported.document.id}`);
}
(async () => {
  try {
    const system = await backend.start();
    assert.equal(system.version, require("../package.json").version);
    const project = await backend.request("/api/projects", {
      name: "Packaged everyday work",
      template_id: "custom",
    });
    const source = await importFile(
      project,
      "quote.txt",
      "Acme delivery takes 12 days. Total EUR 400.",
    );
    assert.ok(source.chunks.some((chunk) => chunk.text.includes("12 days")));
    for (const format of ["docx", "pdf"]) {
      const bytes = Buffer.from(
        await (
          await raw(`/api/documents/${source.id}/export?format=${format}`)
        ).arrayBuffer(),
      );
      assert.ok(bytes.length > 300);
      const reimported = await importFile(
        project,
        `roundtrip.${format}`,
        bytes,
      );
      assert.ok(
        reimported.chunks.some((chunk) => chunk.text.includes("12 days")),
        format + " roundtrip",
      );
      fs.writeFileSync(path.join(root, `document-export.${format}`), bytes);
    }
    const task = await backend.request("/api/tasks", {
      name: "Packaged decimal totals",
      project_id: project.id,
      kind: "table_review",
      input_text: "item,amount\nA,12.50\nB,7.25",
      schedule: {
        enabled: false,
        mode: "daily",
        local_time: "09:00",
        timezone: "Europe/Budapest",
      },
    });
    const accepted = await backend.request(`/api/tasks/${task.id}/run`, {});
    const run = await wait(
      `/api/tasks/runs/${accepted.id}`,
      (value) => value.status === "completed",
    );
    assert.match(run.result.text, /19\.75/);
    const exportBytes = Buffer.from(
      await (
        await raw(`/api/tasks/runs/${run.id}/export?format=pdf`)
      ).arrayBuffer(),
    );
    assert.equal(exportBytes.subarray(0, 5).toString(), "%PDF-");
    const search = await backend.request("/api/search?q=quote");
    assert.ok(
      search.some((row) => row.kind === "document" && row.id === source.id),
    );
    console.log(
      JSON.stringify({
        version: system.version,
        document_roundtrips: ["txt", "docx", "pdf"],
        task_total: "19.75",
        iana_timezone: true,
        search: true,
      }),
    );
  } finally {
    if (backend.child) await backend.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
