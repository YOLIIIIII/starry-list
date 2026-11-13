import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(".cache/sl006-r5-delay-" + Date.now());
await mkdir(root, { recursive: true });
const child = spawn(resolve("src-tauri/target/debug/sl006-r5-probe.exe"), [], {
  windowsHide: true,
  env: {
    ...process.env,
    SL006_R5_CASE: "B",
    STARRY_LIST_DESKTOP_HOST: "1",
    STARRY_LIST_TEST_DATA_DIR: root,
    WEBVIEW2_USER_DATA_FOLDER: resolve(root, "webview"),
  },
});
const exit = new Promise((r) => {
  child.once("exit", r);
  child.once("error", r);
});
const logs = [];
child.stderr.on("data", (b) => logs.push(String(b)));
try {
  for (let i = 0; i < 135; i++) {
    assert.equal(child.exitCode, null, "research remains alive");
    await new Promise((r) => setTimeout(r, 1000));
  }
  const host = (
    await readFile(resolve(root, "sl006-host-diagnostics.jsonl"), "utf8")
  )
    .trim()
    .split(/\r?\n/)
    .map((v) => JSON.parse(v));
  assert.ok(host.some((v) => v.stage === "enter-completed"));
  assert.ok(host.some((v) => v.stage === "normal-restored"));
  assert.ok(!host.some((v) => v.stage === "timeout-restored"));
  const traces = (await readFile(resolve(root, "r5-target.jsonl"), "utf8"))
    .trim()
    .split(/\r?\n/)
    .map((v) => JSON.parse(v));
  const ordinary = traces.filter((v) => v.stage === "passive-sample");
  assert.ok(ordinary.length >= 125);
  for (const v of ordinary) {
    const w = v.windows[0];
    assert.equal(w.ownerClass, "");
    assert.equal(w.minBox, true);
    assert.equal(w.tool, false);
    assert.equal(w.topmost, false);
  }
  const duration = Number(ordinary.at(-1).utcMs) - Number(ordinary[0].utcMs);
  assert.ok(duration >= 125000);
  console.log(
    JSON.stringify({
      case: "B",
      observedMs: duration,
      samples: ordinary.length,
      staleWatchdog: false,
      physicalKeys: "NOT TESTED",
      evidence: root,
    }),
  );
} finally {
  child.kill();
  await exit;
  await writeFile(resolve(root, "stderr.log"), logs.join(""));
}
