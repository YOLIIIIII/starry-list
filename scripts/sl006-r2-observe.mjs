// Never synthesizes shortcuts or clicks; only focuses this child's own HWNDs.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const root = resolve(".cache/sl006-r2-" + Date.now());
await mkdir(root, { recursive: true });
const cases = [
  "normal",
  "poc-sequence",
  "b1",
  "no-owner",
  "owner-min",
  "owner-tool",
  "bottom",
];
const results = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
for (const variant of cases) {
  const dir = resolve(root, variant);
  await mkdir(dir, { recursive: true });
  const child = spawn(
    resolve("src-tauri/target/debug/sl006-r2-probe.exe"),
    [],
    {
      windowsHide: true,
      env: {
        ...process.env,
        SL006_R2_CASE: variant,
        STARRY_LIST_DESKTOP_HOST: "1",
        STARRY_LIST_TEST_DATA_DIR: dir,
        WEBVIEW2_USER_DATA_FOLDER: resolve(dir, "webview"),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9237",
      },
    },
  );
  const exit = new Promise((r) => child.once("exit", (code) => r(code)));
  const logs = [];
  child.stderr.on("data", (b) => logs.push(String(b)));
  child.on("error", (e) => logs.push(String(e)));
  let browser, page;
  try {
    for (let i = 0; i < 100; i++) {
      try {
        browser = await chromium.connectOverCDP("http://127.0.0.1:9237");
        break;
      } catch {
        await delay(100);
      }
    }
    assert.ok(browser, "isolated WebView available");
    for (let i = 0; i < 100; i++) {
      if (browser.contexts()[0].pages().length === 3) break;
      await delay(100);
    }
    page = browser.contexts()[0].pages()[0];
    await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
    const invoke = (cmd, args = {}) =>
      page.evaluate(
        ({ cmd, args }) => window.__TAURI_INTERNALS__.invoke(cmd, args),
        { cmd, args },
      );
    const initial = await invoke("sample", {
      stage: "automation-initial-no-keys",
    });
    assert.equal(initial.windows.length, 3);
    const activation = [];
    for (const label of ["helper-a", "helper-b", "main"]) {
      await invoke("activate", { label });
      await delay(300);
      activation.push(
        await invoke("sample", { stage: "after-api-focus-" + label }),
      );
    }
    const events = await invoke("history");
    results.push({
      variant,
      initial,
      activation,
      events,
      winD: "NOT TESTED: no synthesized shortcuts",
      click: "NOT TESTED: API focus is not physical click",
      ime: "NOT TESTED",
    });
    await invoke("end").catch(() => {});
    const code = await Promise.race([exit, delay(5000).then(() => "timeout")]);
    assert.equal(code, 0, "round exited before next round");
  } finally {
    await browser?.close();
    if (child.exitCode === null) {
      child.kill();
      await exit;
    }
    await writeFile(resolve(dir, "stderr.log"), logs.join(""));
    await writeFile(
      resolve(root, "observations.json"),
      JSON.stringify(results, null, 2),
    );
  }
}
console.log(
  JSON.stringify(
    {
      completed: results.map((r) => r.variant),
      winD: "unverified",
      evidence: root,
    },
    null,
    2,
  ),
);
