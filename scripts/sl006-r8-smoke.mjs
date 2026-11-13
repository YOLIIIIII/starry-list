// Formal application, unique test SQLite/profile, own HWNDs only. No Win+D synthesis.
import { chromium } from "@playwright/test";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const exec = promisify(execFile),
  wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = resolve(`.cache/sl006-r8-smoke-${Date.now()}`);
await mkdir(dir, { recursive: true });
const server = createServer();
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
await new Promise((r) => server.close(r));
const exe = resolve(".cache/sl006-r8-bin/starry-list.exe");
const env = {
  ...process.env,
  STARRY_LIST_TEST_DATA_DIR: dir,
  STARRY_LIST_DESKTOP_HOST: "1",
  WEBVIEW2_USER_DATA_FOLDER: resolve(dir, "webview"),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
};
const results = [],
  logs = [];
let child, browser, page;
function launch(args = []) {
  const p = spawn(exe, args, { env, windowsHide: true });
  p.stderr.on("data", (b) => logs.push(String(b)));
  return p;
}
const ipc = (command, args = {}) =>
  page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
const action = (action, extra = {}) => ipc("window_host", { action, ...extra });
async function connect() {
  for (let i = 0; i < 150 && !browser; i++) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
    } catch {
      await wait(200);
    }
  }
  assert.ok(browser, "isolated formal WebView2 initialized");
  page = undefined;
  for (let i = 0; i < 150 && !page; i++) {
    for (const p of browser.contexts()[0].pages()) {
      if (
        await p
          .locator(".app-shell")
          .count()
          .catch(() => 0)
      ) {
        page = p;
        break;
      }
    }
    if (!page) await wait(100);
  }
  assert.ok(page, "formal React calendar, not recovery lifeline");
  for (let i = 0; i < 150 && !(await action("status")).ready; i++)
    await wait(100);
  assert.equal((await action("status")).ready, true);
  await page.locator("main.overview, main.focus").waitFor();
}
async function normal(top = false) {
  const s = await action("status");
  assert.equal(s.child, false);
  assert.equal(s.owner, "0x0");
  assert.equal(s.minimizeBox, true);
  assert.equal(s.toolWindow, false);
  assert.equal(s.appWindow, true);
  assert.equal(s.topmost, top);
  assert.equal(s.bottomApiApplied, false);
  return s;
}
async function desktop() {
  const s = await action("enter");
  assert.equal(s.revision, "SL-006-B1-R8");
  assert.equal(s.modeActual, "desktop");
  assert.equal(s.child, true);
  assert.equal(s.popup, false);
  assert.equal(s.owner, "0x0");
  assert.equal(s.toolWindow, true);
  assert.equal(s.appWindow, false);
  assert.equal(s.minimizeBox, false);
  assert.equal(s.topmost, false);
  assert.equal(s.noActivate, false);
  assert.equal(s.bottomApiApplied, false);
  assert.ok(["Progman", "WorkerW"].includes(s.parentClass));
  return s;
}
async function second(args = []) {
  const p = launch(args);
  await new Promise((r, j) => {
    p.once("exit", r);
    p.once("error", j);
  });
  await wait(150);
}
async function exitAndRestart() {
  await action("normal");
  const ended = new Promise((r) => child.once("exit", r));
  await ipc("plugin:window|close", { label: "main" }).catch(() => {});
  await Promise.race([
    ended,
    wait(12000).then(() => {
      throw Error("normal close timeout");
    }),
  ]);
  await browser.close();
  browser = undefined;
  page = undefined;
  child = launch();
  await connect();
}
try {
  child = launch();
  await connect();
  assert.equal((await action("status")).identifier, "app.starrylist.sl006r8");
  await normal();
  await ipc("plugin:window|set_size", {
    label: "main",
    value: { Logical: { width: 760, height: 600 } },
  });
  await ipc("plugin:window|set_position", {
    label: "main",
    value: { Physical: { x: 80, y: 80 } },
  });
  await wait(300);
  const base = await normal();
  results.push(
    "formal startup normal, unique App ID/database/profile and native state",
  );
  await page.getByRole("button", { name: "统筹总览", exact: true }).click();
  await page.getByRole("region", { name: "月历" }).waitFor();
  const add = page.getByRole("button", { name: /为 .* 添加任务/ }).first();
  const name = await add.getAttribute("aria-label");
  const date = name.match(/\d{4}-\d\d-\d\d/)[0];
  await add.click();
  await page
    .getByRole("textbox", { name: `${date} 新任务标题` })
    .fill("R8 正式日历隔离任务");
  await page
    .getByRole("button", { name: `添加到 ${date}`, exact: true })
    .click();
  let snap = await ipc("load_snapshot");
  assert.equal(snap.tasks.length, 1);
  await page
    .getByRole("button", { name: `${date} 1 项任务`, exact: true })
    .click();
  await page.getByRole("button", { name: "专注编辑", exact: true }).click();
  await page
    .locator(".task-open")
    .filter({ hasText: "R8 正式日历隔离任务" })
    .click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  const draft = "R8 草稿：跨模式保持，同一 WebView2 保存到测试 SQLite。";
  await page
    .getByRole("textbox", { name: "详细计划", exact: true })
    .fill(draft);
  await page.evaluate(() => (window.__r8Document = "same-webview"));
  await desktop();
  assert.equal(
    await page
      .getByRole("textbox", { name: "详细计划", exact: true })
      .inputValue(),
    draft,
  );
  await action("normal");
  await desktop();
  assert.equal(await page.evaluate(() => window.__r8Document), "same-webview");
  assert.equal(
    await page
      .getByRole("textbox", { name: "详细计划", exact: true })
      .inputValue(),
    draft,
  );
  await page.getByRole("button", { name: "保存并收起", exact: true }).click();
  snap = await ipc("load_snapshot");
  assert.equal(snap.tasks[0].description, draft);
  const sql = await exec("python", [
    "-c",
    "import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); print(json.dumps(c.execute('SELECT description FROM tasks WHERE id=?',(sys.argv[2],)).fetchone()))",
    resolve(dir, "starry-list.db"),
    snap.tasks[0].id,
  ]);
  assert.equal(JSON.parse(sql.stdout)[0], draft);
  results.push(
    "real React task create/edit/save, dirty drawer and document survive normal/Child, verified independent SQLite",
  );
  await page.getByRole("button", { name: "设置", exact: true }).click();
  for (const label of ["梦幻毛玻璃", "阅读优先", "轻玻璃"]) {
    await page.getByRole("radio", { name: new RegExp("^" + label) }).click();
    await wait(200);
    assert.equal((await action("status")).modeActual, "desktop");
  }
  await page.getByRole("button", { name: "关闭对话框", exact: true }).click();
  assert.equal((await ipc("load_snapshot")).settings.appearance_mode, "glass");
  results.push(
    "existing glass/frosted/reading settings and native material calls preserve Child Parent and styles",
  );
  const saved = await readFile(resolve(dir, "window-state.json"), "utf8");
  assert.equal((await action("prepare")).shouldPrepare, false);
  await assert.rejects(action("restore-window-state"), /初始化/);
  await assert.rejects(
    ipc("plugin:window-state|save_window_state", { flags: 7 }),
  );
  await assert.rejects(
    ipc("plugin:window-state|restore_state", { label: "main", flags: 7 }),
  );
  for (let i = 0; i < 3; i++) await action("show");
  await second();
  assert.equal((await action("status")).modeActual, "desktop");
  assert.equal(
    await readFile(resolve(dir, "window-state.json"), "utf8"),
    saved,
  );
  results.push(
    "prepare/show/single-instance preserve Child; plugin IPC denied; ordinary window-state file unchanged while Child",
  );
  await action("normal");
  let state = await normal();
  assert.deepEqual(state.placement.rect, base.placement.rect);
  await assert.rejects(action("test-rollback"), /回滚/);
  await normal();
  for (let i = 0; i < 4; i++) {
    await desktop();
    await action("region");
    assert.equal((await action("status")).regionActive, false);
    await action("normal");
    await normal();
  }
  await Promise.all(
    Array.from({ length: 12 }, (_, i) => action(i % 2 ? "normal" : "enter")),
  );
  await action("normal");
  await normal();
  results.push(
    "real SetParent failure rollback, 4 region/transition cycles and 12 fast serialized requests",
  );
  await page.getByRole("button", { name: "始终置顶", exact: true }).click();
  for (let i = 0; i < 30 && !(await action("status")).topmost; i++)
    await wait(100);
  await normal(true);
  for (let i = 0; i < 3; i++) {
    await desktop();
    await action("normal");
    const pinned = await normal(true);
    assert.equal(pinned.frameworkTop, true);
    assert.deepEqual(pinned.placement.rect, base.placement.rect);
  }
  assert.equal((await ipc("load_snapshot")).settings.always_on_top, true);
  await page.getByRole("button", { name: "取消置顶", exact: true }).click();
  for (let i = 0; i < 30 && (await action("status")).topmost; i++)
    await wait(100);
  await normal();
  await desktop();
  await action("ordinary-operation");
  await normal();
  await desktop();
  await assert.rejects(action("test-style-drift"), /回滚/);
  await normal();
  results.push("ordinary/top/Child exclusivity and style mismatch rollback");
  await desktop();
  await action("test-display-change");
  for (let i = 0; i < 30 && (await action("status")).desktop; i++)
    await wait(100);
  await normal();
  results.push(
    "injected display topology mismatch safely returns ordinary; no actual monitor/Shell manipulation",
  );
  await desktop();
  await exec(
    "powershell.exe",
    ["-NoProfile", "-File", resolve("scripts/sl006-b1-dev.ps1"), "-Recover"],
    { windowsHide: true },
  );
  await normal();
  results.push(
    "external single-instance Recover, no click on hidden main required",
  );
  await desktop();
  await action("test-destroy").catch(() => {});
  await wait(1500);
  await connect();
  await normal();
  assert.equal((await ipc("load_snapshot")).tasks[0].description, draft);
  results.push(
    "own main HWND destroyed: recovered normal React/WebView, saved SQL task retained; no Explorer operation",
  );
  if (!process.argv.includes("--quick")) {
    const started = Date.now();
    await desktop();
    while ((await action("status")).desktop && Date.now() - started < 125000)
      await wait(1000);
    await normal();
    assert.ok(Date.now() - started >= 119000);
    results.push(
      `actual 120s safety return (${Date.now() - started}ms), ordinary attributes verified`,
    );
  }
  await desktop();
  await exitAndRestart();
  await normal();
  assert.equal((await ipc("load_snapshot")).tasks[0].description, draft);
  const persisted = JSON.parse(
    await readFile(resolve(dir, "window-state.json"), "utf8"),
  );
  assert.equal(persisted.main.x, base.placement.rect[0]);
  assert.equal(persisted.main.y, base.placement.rect[1]);
  results.push(
    "close/restart uses ordinary geometry and preserves actual SQLite task",
  );
  env.STARRY_LIST_DESKTOP_HOST = "0";
  await exitAndRestart();
  assert.equal((await action("status")).enabled, false);
  await assert.rejects(action("enter"), /未启用/);
  await normal();
  results.push("debug without explicit switch rejects Child entry");
  console.log(JSON.stringify({ dir, results }, null, 2));
} catch (e) {
  if (page)
    await writeFile(
      resolve(dir, "failure.json"),
      JSON.stringify(
        {
          error: String(e),
          url: page.url(),
          snapshot: await ipc("load_snapshot").catch(() => null),
          dom: await page
            .evaluate(() => ({
              text: document.body.innerText.slice(0, 1600),
              buttons: [...document.querySelectorAll("button")]
                .slice(0, 25)
                .map((b) => ({
                  aria: b.getAttribute("aria-label"),
                  text: b.textContent,
                })),
            }))
            .catch(() => null),
        },
        null,
        2,
      ),
    );
  throw e;
} finally {
  if (page) await action("normal").catch(() => {});
  await browser?.close().catch(() => {});
  child?.kill();
  await writeFile(
    resolve(dir, "results.json"),
    JSON.stringify(
      {
        results,
        logs,
        physicalWinD:
          "not synthesized; official calendar awaits user acceptance",
      },
      null,
      2,
    ),
  );
  console.log("R8 evidence:", dir);
}
