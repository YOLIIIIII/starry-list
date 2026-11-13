import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(".cache/sl006-r5-auto-" + Date.now());
await mkdir(root, { recursive: true });
const child = spawn(resolve("src-tauri/target/debug/sl006-r5-probe.exe"), [], {
  windowsHide: true,
  env: {
    ...process.env,
    SL006_R5_CASE: "D",
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9239",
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
let browser;
try {
  for (let i = 0; i < 100; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9239");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  assert.ok(browser);
  const page = browser.contexts()[0].pages()[0];
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("host_action", { action: "enter" }),
  );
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
  assert.ok(host.some((v) => v.stage === "timeout-restored"));
  const timeout = host.find((v) => v.stage === "timeout-restored");
  const entry = host.find((v) => v.stage === "enter-completed");
  assert.ok(Number(timeout.unixMs) - Number(entry.unixMs) >= 119000);
  assert.equal(timeout.bottomReleased, true);
  const traces = (await readFile(resolve(root, "r5-target.jsonl"), "utf8"))
    .trim()
    .split(/\r?\n/)
    .map((v) => JSON.parse(v));
  const ordinary = traces.filter((v) => v.stage === "passive-sample");
  assert.ok(ordinary.length >= 125);
  const after = ordinary.filter(
    (v) => Number(v.utcMs) > Number(timeout.unixMs),
  );
  assert.ok(after.length >= 5);
  for (const v of after) {
    const w = v.windows[0];
    assert.equal(w.ownerClass, "");
    assert.equal(w.minBox, true);
    assert.equal(w.tool, false);
  }
  const duration = Number(ordinary.at(-1).utcMs) - Number(ordinary[0].utcMs);
  assert.ok(duration >= 125000);
  console.log(
    JSON.stringify({
      case: "D",
      observedMs: duration,
      samples: ordinary.length,
      watchdogReturnedAtMs: Number(timeout.unixMs) - Number(entry.unixMs),
      physicalKeys: "NOT TESTED",
      evidence: root,
    }),
  );
} finally {
  await browser?.close();
  child.kill();
  await exit;
  await writeFile(resolve(root, "stderr.log"), logs.join(""));
}
