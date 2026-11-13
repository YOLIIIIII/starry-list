// Own isolated HWNDs/WebView2 only. No Windows shortcut synthesis.
import { chromium } from "@playwright/test";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const dir = resolve(`.cache/sl006-r7-smoke-${Date.now()}`);
await mkdir(dir, { recursive: true });
const logs = [],
  checks = [];
const exec = promisify(execFile);
const child = spawn(resolve("src-tauri/target/debug/sl006-r7-probe.exe"), [], {
  windowsHide: true,
  env: {
    ...process.env,
    SL006_R7_DATA: dir,
    SL006_R7_WITNESSES: "1",
    WEBVIEW2_USER_DATA_FOLDER: resolve(dir, "webview"),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9239",
  },
});
child.stderr.on("data", (b) => logs.push(String(b)));
const ended = new Promise((r) => child.once("exit", r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let browser, page;
const invoke = (action) =>
  page.evaluate(
    (action) => window.__TAURI__.core.invoke("host_action", { action }),
    action,
  );
try {
  for (let i = 0; i < 100; i++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9239");
      break;
    } catch {
      await wait(300);
    }
  }
  assert.ok(browser, "isolated WebView2 CDP initialized");
  for (let i = 0; i < 100 && !page; i++) {
    for (const candidate of browser.contexts()[0].pages()) {
      if (
        await candidate
          .locator("#enter")
          .count()
          .catch(() => 0)
      ) {
        page = candidate;
        break;
      }
    }
    if (!page) await wait(100);
  }
  assert.ok(page, "calendar WebView (not hidden lifeline/witness)");
  await page.waitForSelector("#enter");
  for (let i = 0; i < 100 && !(await invoke("status")).ready; i++)
    await wait(100);
  const before = await invoke("status");
  assert.equal(before.ready, true);
  assert.equal(before.child, false);
  assert.equal(before.minimizeBox, true);
  checks.push("ordinary startup and WebView2 content");
  const sourceRows = async () =>
    (await readFile(resolve(dir, "r7.jsonl"), "utf8"))
      .trim()
      .split(/\r?\n/)
      .map(JSON.parse);
  const shellBefore = (await sourceRows()).find((r) => r.stage === "startup")
    .data.discovery.Ok.attributes;
  await assert.rejects(invoke("test-rollback"), /injected failure/);
  let state = await invoke("status");
  assert.equal(state.child, false);
  assert.equal(state.style, before.style);
  assert.equal(state.exstyle, before.exstyle);
  checks.push(
    "failure after real SetParent rolls back native style/relationship/geometry",
  );
  for (let i = 0; i < 3; i++) {
    state = await invoke("enter");
    assert.equal(state.verified, true);
    assert.equal(state.child, true);
    assert.equal(state.popup, false);
    assert.equal(state.owner, "0x0");
    assert.equal(state.minimizeBox, false);
    assert.equal(state.toolWindow, true);
    assert.equal(state.appWindow, false);
    assert.equal(state.topmost, false);
    assert.equal(state.noActivate, false);
    assert.ok(["Progman", "WorkerW"].includes(state.parentClass));
    assert.deepEqual(
      state.target.attributes,
      shellBefore,
      "Shell styles/relationships were never changed",
    );
    const order = state.siblingOrder.map((r) => r.role);
    assert.ok(
      order.indexOf("calendar") < order.indexOf("desktop-icons"),
      "our child is above the icon view, not permanently occluded",
    );
    await wait(700);
    assert.equal((await invoke("status")).verified, true);
    state = await invoke("normal");
    assert.equal(state.child, false);
    assert.equal(state.style, before.style);
    assert.equal(state.exstyle, before.exstyle);
  }
  checks.push(
    "3 native child attach/detach cycles, Parent!=Owner, TOOL/APP, sibling order and delayed stability",
  );
  await Promise.all(
    Array.from({ length: 12 }, (_, i) => invoke(i % 2 ? "normal" : "enter")),
  );
  state = await invoke("normal");
  assert.equal(state.child, false);
  assert.equal(state.style, before.style);
  assert.equal(state.exstyle, before.exstyle);
  checks.push(
    "12 rapid IPC mode requests serialized; normal styles and geometry restored",
  );
  await invoke("enter");
  await page.locator("#text").fill("R7 synthetic 中文文本");
  await page.locator("#done").check();
  await page.locator("#save").click();
  await page.waitForFunction(() =>
    document.querySelector("#saved").textContent.includes("#1"),
  );
  await page.screenshot({ path: resolve(dir, "webview-child.png") });
  checks.push(
    "WebView2 child renders and receives CDP DOM/button edits (not physical IME)",
  );
  await exec(
    "powershell.exe",
    [
      "-NoProfile",
      "-File",
      resolve("scripts/sl006-r7-dev.ps1"),
      "-Recover",
      "-InstanceDirectory",
      dir,
    ],
    { windowsHide: true },
  );
  for (let i = 0; i < 30 && (await invoke("status")).child; i++)
    await wait(100);
  state = await invoke("status");
  assert.equal(state.child, false);
  assert.equal(state.style, before.style);
  assert.equal(state.exstyle, before.exstyle);
  const m = await page.evaluate(() => window.__TAURI__.core.invoke("model"));
  assert.equal(m.text, "R7 synthetic 中文文本");
  assert.equal(m.done, true);
  checks.push("independent file recovery, normal styles and memory retained");
  await invoke("enter");
  await invoke("test-destroy");
  page = undefined;
  for (let i = 0; i < 100 && !page; i++) {
    for (const candidate of browser.contexts()[0].pages()) {
      if (
        await candidate
          .locator("#enter")
          .count()
          .catch(() => 0)
      ) {
        page = candidate;
        break;
      }
    }
    if (!page) await wait(100);
  }
  assert.ok(page, "destroyed attached HWND rebuilt as ordinary WebView2");
  await page.waitForFunction(() =>
    document.querySelector("#text").value.includes("R7 synthetic"),
  );
  state = await invoke("status");
  assert.equal(state.child, false);
  assert.equal(state.style, before.style);
  assert.equal(state.exstyle, before.exstyle);
  checks.push(
    "own attached HWND destruction: normal WebView rebuilt with saved in-memory task (no Explorer restart)",
  );
  if (process.argv.includes("--watchdog")) {
    const started = Date.now();
    await invoke("enter");
    while ((await invoke("status")).child && Date.now() - started < 125000)
      await wait(1000);
    assert.equal((await invoke("status")).child, false);
    const elapsedMs = Date.now() - started;
    assert.ok(elapsedMs >= 119000 && elapsedMs < 125000);
    checks.push(`actual 120-second watchdog restores normal: ${elapsedMs}ms`);
  }
  await invoke("enter");
  await invoke("exit");
  await Promise.race([
    ended,
    wait(10000).then(() => {
      throw Error("clean exit timeout");
    }),
  ]);
  const rows = (await readFile(resolve(dir, "r7.jsonl"), "utf8"))
    .trim()
    .split(/\r?\n/)
    .map(JSON.parse);
  assert.ok(
    rows.some((r) => r.stage === "exit-restore" && r.data.result === "Ok(())"),
  );
  assert.ok(
    rows.some(
      (r) =>
        r.stage === "webview-ancestor-notification" &&
        r.data.result === "Ok(())",
    ),
  );
  assert.ok(
    rows
      .filter((r) => r.stage === "webview-ancestor-notification")
      .every((r) => r.data.result === "Ok(())"),
  );
  const handles = [
    ...new Set(
      rows.flatMap((r) => r.data.ownedWindows ?? []).map((r) => r.hwnd),
    ),
  ];
  const cleanup = await exec(
    "python",
    [
      "-c",
      `import ctypes as c,sys,json
u=c.WinDLL('user32');u.IsWindow.argtypes=[c.c_void_p];u.GetWindowThreadProcessId.argtypes=[c.c_void_p,c.POINTER(c.c_ulong)]
live=[]
for value in sys.argv[2:]:
 p=c.c_ulong();h=c.c_void_p(int(value,16));u.GetWindowThreadProcessId(h,c.byref(p))
 if u.IsWindow(h) and p.value==int(sys.argv[1]):live.append(value)
print(json.dumps(live))`,
      String(child.pid),
      ...handles,
    ],
    { windowsHide: true },
  );
  assert.ok(
    handles.length >= 5,
    "original and rebuilt main plus lifeline and witnesses recorded",
  );
  assert.deepEqual(JSON.parse(cleanup.stdout), []);
  checks.push(
    "all recorded own HWNDs gone after exit (including hidden lifeline and rebuilt main)",
  );
  checks.push("attached process exits after normal restore");
  await writeFile(
    resolve(dir, "results.json"),
    JSON.stringify(
      { checks, physicalShortcuts: "not run", realIME: "not run" },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ evidence: dir, checks }, null, 2));
} catch (e) {
  await writeFile(
    resolve(dir, "failure.json"),
    JSON.stringify({ checks, error: String(e) }, null, 2),
  );
  throw e;
} finally {
  await writeFile(resolve(dir, "stderr.log"), logs.join(""));
  await browser?.close().catch(() => {});
  if (child.exitCode === null) {
    child.kill();
    await ended;
  }
}
