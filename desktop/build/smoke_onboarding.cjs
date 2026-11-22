const path = require("node:path");
const fs = require("node:fs");
const { Backend } = require("../src/backend.cjs");
const root = path.resolve(process.argv[2]);
if (!root.includes("artifacts"))
  throw new Error("Use a disposable artifacts directory.");
fs.mkdirSync(root, { recursive: true });
const backend = new Backend({
  root,
  runtime: path.resolve(process.argv[3] || path.join(__dirname, "../runtime")),
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
(async () => {
  try {
    await backend.start();
    await backend.request("/api/onboarding/start", { small: true });
    let previous = "",
      complete;
    const deadline = Date.now() + 20 * 60 * 1000;
    while (Date.now() < deadline) {
      const state = await backend.request("/api/onboarding");
      const message = `${state.job?.status}: ${state.job?.message}`;
      if (message !== previous) {
        console.log(message);
        previous = message;
      }
      if (state.job?.status === "completed") {
        complete = state;
        break;
      }
      if (
        ["failed", "cancelled", "outcome_unknown"].includes(state.job?.status)
      )
        throw new Error(message);
      await sleep(3000);
    }
    if (!complete?.model_id) throw new Error("Onboarding did not finish.");
    const chat = await backend.request("/api/text/chats", {
      model_id: complete.model_id,
      title: "Desktop installation check",
    });
    const sent = await backend.request(`/api/text/chats/${chat.id}/messages`, {
      content: "Reply with one short sentence: what is 2 plus 2?",
    });
    console.log("Chat request:", sent.id || sent.job_id || "accepted");
    const chatDeadline = Date.now() + 120000;
    while (Date.now() < chatDeadline) {
      const value = await backend.request(`/api/text/chats/${chat.id}`);
      const answer = value.messages?.findLast(
        (message) => message.role === "assistant",
      );
      if (answer?.status === "completed") {
        console.log("Real reply:", answer.content);
        await backend.prepareUpdate();
        return;
      }
      if (answer?.status === "failed")
        throw new Error(answer.error || answer.content);
      await sleep(1500);
    }
    throw new Error("Timed out waiting for the real reply.");
  } finally {
    if (backend.child) await backend.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
