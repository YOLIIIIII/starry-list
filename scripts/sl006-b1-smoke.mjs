// Only launch the dedicated B1 identifier build. No keyboard shortcuts / other apps.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const dir = resolve(".cache/sl006-b1-" + Date.now());
await mkdir(dir, { recursive: true });
const exe = resolve("src-tauri/target/debug/starry-list.exe");
const env = {
  ...process.env,
  STARRY_LIST_DESKTOP_HOST: "1",
  STARRY_LIST_TEST_DATA_DIR: dir,
  WEBVIEW2_USER_DATA_FOLDER: resolve(dir, "webview"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9236",
};
const logs = [],
  results = [];
let child, browser, page;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function launch(args = []) {
  const p = spawn(exe, args, { env, windowsHide: true });
  p.stdout.on("data", (b) => logs.push(String(b)));
  p.stderr.on("data", (b) => logs.push(String(b)));
  return p;
}
async function invoke(action, extra = {}) {
  return page.evaluate(
    ({ action, extra }) =>
      window.__TAURI_INTERNALS__.invoke("window_host", { action, ...extra }),
    { action, extra },
  );
}
async function status() {
  return invoke("status");
}
async function normal(top = false) {
  const s = await status();
  assert.equal(s.desktop, false);
  assert.equal(s.minimizeBox, true);
  assert.equal(s.toolWindow, false);
  assert.equal(s.regionActive, false);
  assert.equal(s.topmost, top);
  assert.equal(s.bottomApiApplied, false);
  assert.equal(s.bottomReleased, true);
  assert.notEqual(s.ownerClass, "Progman");
  return s;
}
async function connect() {
  for (let i = 0; i < 120; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9236");
      break;
    } catch {
      await wait(500);
    }
  }
  assert.ok(browser, "WebView2 CDP available");
  page = browser.contexts()[0].pages()[0];
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__);
  for (let i = 0; i < 100; i++) {
    if ((await status()).ready) return;
    await wait(100);
  }
  throw Error("prepareWindow did not complete");
}
try {
  child = launch();
  await connect();
  assert.equal((await status()).identifier, "app.starrylist.sl006b1");
  assert.equal((await status()).enabled, true);
  await normal();
  results.push("startup normal");
  await page
    .getByText("SL-006-B1 开发验证（120 秒自动返回）", { exact: true })
    .click();
  await page.getByRole("button", { name: "进入桌面", exact: true }).click();
  for (let i = 0; i < 50 && !(await status()).desktop; i++) await wait(100);
  assert.equal((await status()).desktop, true);
  await page.getByRole("button", { name: "返回普通窗口", exact: true }).click();
  for (let i = 0; i < 50 && (await status()).desktop; i++) await wait(100);
  await normal();
  assert.ok(
    await page.evaluate(() => {
      const panel = [...document.querySelectorAll("details")].find((e) =>
        e.textContent.includes("SL-006-B1"),
      );
      const main = document.querySelector("main");
      return (
        panel &&
        main &&
        main.getBoundingClientRect().bottom <=
          panel.getBoundingClientRect().top + 1
      );
    }),
    "developer panel occupies layout without covering main",
  );
  results.push(
    "developer panel enter/return controls and no main overlap (DOM/CDP)",
  );
  await assert.rejects(invoke("test-rollback"), /故障注入/);
  await normal();
  results.push("failure after bottom rolls back and clears constraint");
  const geometry = () =>
    page.evaluate(async () => ({
      position: await window.__TAURI_INTERNALS__.invoke(
        "plugin:window|outer_position",
        { label: "main" },
      ),
      size: await window.__TAURI_INTERNALS__.invoke(
        "plugin:window|outer_size",
        { label: "main" },
      ),
    }));
  const beforeGeometry = await geometry();
  await invoke("enter");
  assert.equal((await status()).revision, "SL-006-B1-R3");
  assert.equal((await status()).bottomApiApplied, true);
  await invoke("test-layer-create");
  const layerLabels = (s) => s.ownZOrder.map((v) => v.label);
  const behindHelpers = (s) => {
    const order = layerLabels(s);
    assert.ok(order.indexOf("main") > order.indexOf("r3-helper-0"));
    assert.ok(order.indexOf("main") > order.indexOf("r3-helper-1"));
  };
  behindHelpers(await status());
  for (let i = 0; i < 3; i++) {
    await invoke("show");
    await invoke("test-focus");
    behindHelpers(await status());
  }
  await invoke("normal");
  await normal();
  await invoke("test-focus");
  const ordinary = await status();
  assert.equal(
    ordinary.foregroundIsMain,
    true,
    "normal window can receive focus again",
  );
  assert.equal(
    layerLabels(ordinary)[0],
    "main",
    "bottom actually released: ordinary main can rise above own helpers",
  );
  assert.deepEqual(
    await geometry(),
    beforeGeometry,
    "mode roundtrip preserves outer position and size",
  );
  await invoke("test-layer-close");
  results.push(
    "real HWND order stays behind own helpers on repeated show/focus; after release main can rise, geometry restored",
  );
  await invoke("enter");
  await wait(2100);
  assert.equal((await status()).modeActual, "desktop");
  assert.equal((await status()).ownerVerified, true);
  await invoke("show");
  await page.evaluate(() =>
    window.__TAURI_INTERNALS__.invoke("plugin:window|show", { label: "main" }),
  );
  assert.equal((await status()).modeActual, "desktop");
  assert.equal((await invoke("prepare")).shouldPrepare, false);
  await invoke("ready");
  assert.equal((await status()).modeActual, "desktop");
  const second = launch();
  await new Promise((r, reject) => {
    second.on("exit", r);
    second.on("error", reject);
  });
  assert.equal((await status()).modeActual, "desktop");
  results.push(
    "delayed readback / show / repeated prepare gate / single instance preserve desktop",
  );
  await assert.rejects(invoke("test-style-drift"), /回滚/);
  await normal();
  const drift = (await status()).history.find(
    (v) => v.stage === "injected-style-drift:mismatch-before-rollback",
  );
  assert.equal(drift.modeRequested, "desktop");
  assert.equal(drift.modeActual, "inconsistent");
  assert.equal(drift.toolWindow, false);
  results.push(
    "native style mismatch recorded before rollback, reports error and restores ordinary window",
  );
  await invoke("enter");
  // A visibility flag transition is allowed to invalidate raw TOOL style; never
  // report desktop success when Tao rewrites it. No timer repairs it in place.
  try {
    await invoke("test-hide-show");
  } catch (e) {
    assert.match(String(e), /回滚/);
  }
  const afterVisibility = await status();
  if (afterVisibility.recoveryPending)
    assert.equal(afterVisibility.modeActual, "desktop");
  await invoke("normal");
  await normal();
  results.push(
    "hide/show flag transition either verified desktop or explicit safe rollback",
  );
  for (let i = 0; i < 5; i++) {
    const s = await invoke("enter");
    assert.equal(s.ownerClass, "Progman");
    assert.equal(s.minimizeBox, false);
    assert.equal(s.toolWindow, true);
    assert.equal(s.appWindow, false);
    assert.equal(s.topmost, false);
    await invoke("enter");
    await invoke("region");
    assert.equal((await status()).regionActive, false);
    await invoke("normal");
    await invoke("normal");
    await normal();
  }
  await Promise.all(Array.from({ length: 4 }, () => invoke("enter")));
  assert.equal((await status()).bottomApiApplied, true);
  await Promise.all(Array.from({ length: 4 }, () => invoke("normal")));
  await normal();
  results.push(
    "5 repeated enter / region roundtrip / normal cycles and concurrent duplicate requests serialize",
  );
  await invoke("top", { top: true });
  await normal(true);
  await invoke("enter");
  await invoke("normal");
  await normal(true);
  await invoke("enter");
  await invoke("top", { top: false });
  await normal();
  results.push("top / desktop mutual exclusion and original top restored");
  await invoke("enter");
  const rescue = launch(["--sl006-safe-normal"]);
  await new Promise((r, reject) => {
    rescue.on("exit", r);
    rescue.on("error", reject);
  });
  for (let i = 0; i < 50 && (await status()).desktop; i++) await wait(100);
  await normal();
  results.push("external second-instance rescue without clicking window");
  await invoke("enter");
  // The developer watchdog must recover without a UI click.
  if (!process.argv.includes("--quick")) {
    for (let i = 0; i < 130 && (await status()).desktop; i++) await wait(1000);
    await normal();
    results.push("120s automatic recovery");
  } else {
    await invoke("normal");
  }
  async function closeAndRestart() {
    const ended = new Promise((r) => child.once("exit", r));
    await page
      .evaluate(() =>
        window.__TAURI_INTERNALS__.invoke("plugin:window|close", {
          label: "main",
        }),
      )
      .catch(() => {});
    await Promise.race([
      ended,
      wait(10000).then(() => {
        throw Error("normal exit timed out");
      }),
    ]);
    await browser.close();
    browser = undefined;
    page = undefined;
    child = launch();
    await connect();
  }
  await invoke("enter");
  await closeAndRestart();
  await normal();
  results.push("normal close while desktop, restart normal");
  env.STARRY_LIST_DESKTOP_HOST = "0";
  await closeAndRestart();
  assert.equal((await status()).enabled, false);
  await assert.rejects(invoke("enter"), /未启用/);
  await normal();
  results.push("debug without switch rejects enter");
  console.log(JSON.stringify(results, null, 2));
} finally {
  if (page) {
    await invoke("normal").catch(() => {});
    await invoke("test-layer-close").catch(() => {});
  }
  await browser?.close();
  child?.kill(); // Only this runner's isolated child; graceful restore already requested.
  await writeFile(
    resolve(dir, "evidence.json"),
    JSON.stringify({ results, logs }, null, 2),
  );
  console.log("Local evidence:", dir);
}
