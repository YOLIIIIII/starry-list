import { createServer } from "node:net";
// Real WebView2/IPC/SQLite checks. Only launches this worktree's isolated build.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
const before = process.env.SL018_REFINEMENT_BEFORE === "1";
const categoryCheck = process.env.SL018_CATEGORY_CHECK === "1";
const root = resolve(".cache/sl018a-native-" + Date.now());
const shots = resolve(
  process.env.STARRY_LIST_SMOKE_SHOTS ??
    "docs/screenshots/sl018a/refinement/" + (before ? "before" : "after"),
);
await mkdir(root, { recursive: true });
await mkdir(shots, { recursive: true });
const exe = resolve(
  process.env.STARRY_LIST_SMOKE_EXE ??
    (before
      ? ".cache/refinement-before-test.exe"
      : ".cache/sl018a-preview/Starry-List-SL018A-refined-preview.exe"),
);

let child, browser, page;
const results = {
  checks: [],
  matrix: [],
  errors: [],
  physicalMouse: false,
  realIME: false,
  installation: false,
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function launch() {
  // Refuse another process's occupied CDP port on the first launch.
  // Only a restart of our already-exited child may await WebView teardown.
  const attempts = child && child.exitCode !== null ? 20 : 1;
  for (let attempt = 0; ; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        const server = createServer();
        server.once("error", reject);
        server.listen(9258, "127.0.0.1", () => server.close(resolve));
      });
      break;
    } catch (error) {
      if (attempt + 1 >= attempts) throw error;
      await pause(250);
    }
  }
  child = spawn(exe, [], {
    windowsHide: true,
    env: {
      ...process.env,
      STARRY_LIST_TEST_DATA_DIR: root,
      WEBVIEW2_USER_DATA_FOLDER: resolve(root, "profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=9258",
      STARRY_LIST_DESKTOP_HOST: "0",
    },
  });
  child.stderr.on("data", (b) => {
    void writeFile(resolve(root, "stderr.log"), b, { flag: "a" });
  });
  for (let n = 0; n < 120; n++) {
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:9258");
      break;
    } catch {
      await pause(500);
    }
  }
  assert(browser, "isolated CDP endpoint");
  page = browser.contexts()[0].pages()[0];
  page.on("pageerror", (e) => results.errors.push(e.message));
  await page.locator("main.overview,main.focus").waitFor();
  const header = await readFile(resolve(root, "starry-list.db"));
  assert.equal(header.subarray(0, 16).toString(), "SQLite format 3\0");
  assert.equal(
    await ipc("window_host", { action: "status" }).then((s) => s.enabled),
    false,
    "B1 gate remains off",
  );
}
async function ipc(command, args = {}) {
  return page.evaluate(
    ({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args),
    { command, args },
  );
}
const localKey = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const today = localKey(new Date()),
  tomorrow = localKey(
    new Date(
      new Date().getFullYear(),
      new Date().getMonth(),
      new Date().getDate() + 1,
    ),
  );
const task = (id, date, sort_order = 0, completed = false) => ({
  id,
  date,
  title: id === "move" ? "周末计划 · 读完一章" : id,
  description: "中文长计划\n准备、行动、回顾。".repeat(25),
  short_label: null,
  priority: 1,
  category_id: null,
  completed,
  sort_order,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});
let initialSettings;
async function snapshot() {
  return ipc("load_snapshot");
}
async function openQuick() {
  if (before)
    await page.getByRole("button", { name: /^周末计划 · 读完一章/ }).click();
  await page
    .locator("#task-move")
    .getByRole("button", { name: "调整日期", exact: true })
    .click();
  await page.getByRole("dialog", { name: "调整任务日期" }).waitFor();
}
async function closeApp() {
  if (page && !page.isClosed())
    await ipc("plugin:window|close", { label: "main" });
  if (child && child.exitCode === null)
    await Promise.race([
      new Promise((r) => child.once("exit", r)),
      pause(5000),
    ]);
  if (child && child.exitCode === null) {
    child.kill();
    results.errors.push("own test process required termination");
  }
  await browser?.close();
  browser = null;
}
try {
  await launch();
  initialSettings = (await snapshot()).settings;
  for (const t of [
    task("move", today, 2),
    task("target", tomorrow, 4),
    task("done", tomorrow, 9, true),
  ])
    await ipc("save_task", { task: t });
  await ipc("save_water", {
    entry: {
      id: "synthetic-water",
      date: today,
      amount: 200,
      recorded_at: new Date().toISOString(),
    },
  });
  await ipc("save_settings", {
    settings: { ...initialSettings, active_view: "focus", water_enabled: true },
  });
  await page.reload();
  await page.locator("main.focus").waitFor();
  // Menu entry in overview, then the same panel from the focus reader.
  await page.getByRole("button", { name: "统筹总览", exact: true }).click();
  await page
    .getByRole("button", { name: "任务操作 周末计划 · 读完一章" })
    .click();
  await page.getByRole("menuitem", { name: "调整日期" }).click();
  await page.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "专注编辑", exact: true }).click();
  await openQuick();
  let dialog = page.getByRole("dialog", { name: "调整任务日期" });
  assert(await dialog.getByRole("button", { name: "确认调整" }).isDisabled());
  await page.keyboard.press("Shift+Tab");
  assert(
    await page.evaluate(
      () => !!document.activeElement.closest('[role="dialog"]'),
    ),
    "Tab stays in dialog",
  );
  await dialog.locator(`[data-date="${today}"]`).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  assert.equal(
    await dialog.getByLabel("目标日期", { exact: true }).inputValue(),
    tomorrow,
  );
  await dialog.getByRole("button", { name: "推迟一天", exact: true }).click();
  assert.equal(
    (await snapshot()).tasks.find((t) => t.id === "move").date,
    today,
  );
  await dialog.getByRole("button", { name: "确认调整" }).click();
  await dialog.waitFor({ state: "hidden" });
  let current = (await snapshot()).tasks.find((t) => t.id === "move");
  assert.equal(current.date, tomorrow);
  assert.equal(current.sort_order, 5);
  assert.equal(current.completed, false);
  assert.equal(
    await page.getByRole("region", { name: "任务详情阅读" }).count(),
    0,
  );
  assert.equal(
    await page.getByRole("button", { name: /^周末计划 · 读完一章/ }).count(),
    0,
    "stay on original date",
  );
  const rail = page.getByRole("status", {
    name: "已调整日期 周末计划 · 读完一章",
  });
  await rail.getByRole("button", { name: "查看" }).click();
  await page.getByRole("button", { name: /^周末计划 · 读完一章/ }).waitFor();
  await rail.getByRole("button", { name: "撤销", exact: true }).click();
  assert.equal(
    (await snapshot()).tasks.find((t) => t.id === "move").date,
    today,
  );
  results.checks.push(
    "overview menu / focus reader, no-op, preview, group append, stay/view, undo",
  );
  await page.getByRole("button", { name: "今天", exact: true }).click();
  // Actual SQLite failure must retain the panel's selected target.
  await openQuick();
  dialog = page.getByRole("dialog", { name: "调整任务日期" });
  await dialog.getByRole("button", { name: "提前一天", exact: true }).click();
  const db = new DatabaseSync(resolve(root, "starry-list.db"));
  db.exec(
    "CREATE TRIGGER deny_move BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT,'synthetic write failure'); END;",
  );
  await dialog.getByRole("button", { name: "确认调整" }).click();
  await dialog.getByRole("alert").waitFor();
  assert.equal(
    (await snapshot()).tasks.find((t) => t.id === "move").date,
    today,
  );
  db.exec("DROP TRIGGER deny_move");
  db.close();
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  results.checks.push(
    "actual SQLite failure retains target and persisted task",
  );
  if (
    !before &&
    !(await page.getByRole("button", { name: "编辑", exact: true }).count())
  )
    await page.getByRole("button", { name: /^周末计划 · 读完一章/ }).click();
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "编辑任务" });
  await page.screenshot({
    animations: "disabled",
    path: resolve(shots, "editor-date.png"),
  });
  await dialog.getByLabel("任务标题", { exact: true }).fill("复合修改计划");
  await dialog.getByLabel("任务日期", { exact: true }).fill("2028-02-29");
  await dialog.getByRole("button", { name: "取消", exact: true }).click();
  await page.getByRole("button", { name: "放弃修改", exact: true }).click();
  assert.equal(
    (await snapshot()).tasks.find((t) => t.id === "move").date,
    today,
  );
  await page.getByRole("button", { name: "编辑", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "编辑任务" });
  await dialog.getByLabel("任务标题", { exact: true }).fill("复合修改计划");
  await dialog.getByLabel("任务日期", { exact: true }).fill("2028-02-29");
  await dialog.getByRole("button", { name: "保存并收起" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page
    .getByRole("status", { name: "已调整日期 复合修改计划" })
    .getByRole("button", { name: "撤销", exact: true })
    .click();
  current = (await snapshot()).tasks.find((t) => t.id === "move");
  assert.equal(current.title, "复合修改计划");
  assert.equal(current.date, today);
  results.checks.push("editor cancel, leap-day compound save, move-only undo");
  if (!before) {
    await ipc("save_task", { task: task("finished", today, 10, true) });
    await page.reload();
    await page.locator("main.focus").waitFor();
    const row = page.locator("#task-finished");
    await row.getByRole("button", { name: "调整日期", exact: true }).focus();
    await page.keyboard.press("Enter");
    const d = page.getByRole("dialog", { name: "调整任务日期" });
    await d.getByRole("button", { name: "取消", exact: true }).click();
    assert(
      await row
        .getByRole("button", { name: "调整日期", exact: true })
        .evaluate((e) => e === document.activeElement),
      "cancel focus returns to row calendar",
    );
    await page.keyboard.press("Space");
    await d.getByRole("button", { name: "推迟一天", exact: true }).click();
    await d.getByRole("button", { name: "确认调整" }).click();
    await d.waitFor({ state: "hidden" });
    assert.equal(
      (await snapshot()).tasks.find((t) => t.id === "finished").completed,
      true,
    );
    assert.equal(
      (await snapshot()).tasks.find((t) => t.id === "finished").date,
      tomorrow,
    );
    await ipc("delete_task", { id: "finished" });
    results.checks.push(
      "completed direct row entry, Enter/Space, cancel focus, MOVE preserves completion",
    );
  }
  // Restore the synthetic title for matrix and persistence checks.
  await ipc("save_task", {
    task: { ...current, title: "周末计划 · 读完一章" },
  });
  await page.reload();
  await page.locator("main.focus").waitFor();
  await ipc("save_task", {
    task: {
      ...task("long", today, 15),
      title: "长标题：在窄窗里阅读计划、分类并保持日期和删除入口可用。".repeat(
        3,
      ),
      category_id: (await snapshot()).categories[0].id,
    },
  });
  await page.reload();
  await page.locator("main.focus").waitFor();
  for (const [width, height] of [
    [380, 900],
    [980, 680],
    [980, 480],
    [760, 620],
    [500, 620],
    [380, 480],
  ]) {
    for (const text_size of ["small", "standard", "large"])
      for (const appearance_mode of before || categoryCheck
        ? ["reading"]
        : ["reading", "glass", "frosted"])
        for (const header_layout of before || categoryCheck
          ? ["classic"]
          : ["classic", "compact"])
          for (const water_enabled of before || categoryCheck
            ? [true]
            : [false, true]) {
            await ipc("save_settings", {
              settings: {
                ...initialSettings,
                active_view: "focus",
                text_size,
                appearance_mode,
                header_layout,
                water_enabled,
              },
            });
            await page.reload();
            await page.locator("main.focus").waitFor();
            await ipc("plugin:window|set_size", {
              label: "main",
              value: { Logical: { width, height } },
            });
            await pause(70);
            if (
              appearance_mode === "reading" &&
              header_layout === "classic" &&
              water_enabled &&
              (width === 380 || (width === 980 && height === 680))
            )
              await page.screenshot({
                animations: "disabled",
                path: resolve(shots, `row-${width}x${height}-${text_size}.png`),
              });
            if (!before) {
              const rows = await page
                .locator(".focus .task-row")
                .evaluateAll((rows) =>
                  rows.map((r) => {
                    const title = r
                      .querySelector(".task-open")
                      .getBoundingClientRect();
                    const buttons = [
                      ...r.querySelectorAll(
                        ":scope > button, .order-buttons > button",
                      ),
                    ].map((b) => b.getBoundingClientRect());
                    return {
                      titleWidth: title.width,
                      inside: buttons.every(
                        (b) => b.left >= 0 && b.right <= innerWidth + 1,
                      ),
                      overlap: buttons.some((b, i) =>
                        buttons
                          .slice(i + 1)
                          .some(
                            (c) =>
                              Math.min(b.right, c.right) -
                                Math.max(b.left, c.left) >
                                1 &&
                              Math.min(b.bottom, c.bottom) -
                                Math.max(b.top, c.top) >
                                1,
                          ),
                      ),
                    };
                  }),
                );
              assert(
                rows.every((r) => r.titleWidth >= 60 && r.inside && !r.overlap),
                JSON.stringify({ width, text_size, rows }),
              );
            }
            await openQuick();
            const geometry = await page.evaluate(() => {
              const d = document.querySelector(".reschedule-dialog"),
                b = d.querySelector(".reschedule-footer"),
                h = d.querySelector(".dialog-heading"),
                p = d.querySelector(".reschedule-preview");
              const r = d.getBoundingClientRect(),
                br = b.getBoundingClientRect(),
                hr = h.getBoundingClientRect(),
                pr = p.getBoundingClientRect();
              return {
                w: innerWidth,
                h: innerHeight,
                overflow: document.documentElement.scrollWidth > innerWidth + 1,
                inside:
                  r.left >= 0 &&
                  r.right <= innerWidth + 1 &&
                  r.top >= 0 &&
                  r.bottom <= innerHeight + 1,
                footer: br.top >= r.top && br.bottom <= innerHeight + 1,
                close: hr.top >= 0 && hr.bottom <= innerHeight,
                preview: pr.top >= hr.bottom && pr.bottom <= innerHeight,
                shortcutBox: {
                  height: d
                    .querySelector(".reschedule-shortcuts button")
                    .getBoundingClientRect().height,
                  lineHeight: getComputedStyle(
                    d.querySelector(".reschedule-shortcuts button"),
                  ).lineHeight,
                },
                fonts: Object.fromEntries(
                  Object.entries({
                    heading: ".dialog-heading h2",
                    task: ".reschedule-title",
                    original: ".reschedule-original",
                    target: ".date-control-heading span",
                    shortcut: ".reschedule-shortcuts button",
                    month: ".date-calendar-nav strong",
                    weekday: ".date-calendar-grid small",
                    day: ".date-calendar-grid button",
                    preview: ".reschedule-preview",
                    hint: ".reschedule-preview small",
                    confirm: ".reschedule-footer .primary",
                  }).map(([k, s]) => [
                    k,
                    getComputedStyle(d.querySelector(s)).fontSize,
                  ]),
                ),
              };
            });
            assert(
              !geometry.overflow &&
                geometry.inside &&
                geometry.footer &&
                geometry.close &&
                geometry.preview,
              JSON.stringify({
                width,
                height,
                text_size,
                appearance_mode,
                header_layout,
                water_enabled,
                geometry,
              }),
            );
            results.matrix.push({
              width,
              height,
              text_size,
              appearance_mode,
              header_layout,
              water_enabled,
              ...geometry,
            });
            if (results.matrix.length % 30 === 0)
              console.log("matrix", results.matrix.length);
            if (
              appearance_mode === "reading" &&
              header_layout === "classic" &&
              water_enabled &&
              ((width === 980 && height === 680) || width === 380)
            )
              await page.screenshot({
                animations: "disabled",
                path: resolve(
                  shots,
                  `quick-${width}x${height}-${text_size}.png`,
                ),
              });
            await page
              .getByRole("dialog", { name: "调整任务日期" })
              .getByRole("button", { name: "取消", exact: true })
              .click();
            const fixed = await page.locator(".focus-composer").boundingBox();
            assert(
              fixed && fixed.y >= 0 && fixed.y + fixed.height <= height + 2,
              "fixed composer remains accessible",
            );
          }
  }
  await ipc("delete_task", { id: "long" });
  await ipc("save_settings", {
    settings: { ...initialSettings, active_view: "overview" },
  });
  await page.reload();
  await page.locator("main.overview").waitFor();
  const source = page.getByRole("button", {
      name: `选择 ${today}`,
      exact: true,
    }),
    target = page.getByRole("button", {
      name: `选择 ${tomorrow}`,
      exact: true,
    });
  assert(await source.locator("..").locator(".daily-star.planned").count());
  current = (await snapshot()).tasks.find((t) => t.id === "move");
  await ipc("revise_task", {
    expected: current,
    candidate: { ...current, date: tomorrow },
  });
  await page.reload();
  await page.locator("main.overview").waitFor();
  assert.equal(await source.locator("..").locator(".daily-star").count(), 0);
  assert(await target.locator("..").locator(".daily-star.planned").count());
  results.checks.push("two-day star refresh after move");
  const exportPath = resolve(root, "synthetic-v2.json");
  await ipc("export_backup", { path: exportPath });
  const backup = JSON.parse(await readFile(exportPath, "utf8"));
  assert.equal(backup.version, 2);
  await ipc("import_backup", { backup, replace: true });
  assert.equal((await snapshot()).water_entries[0].amount, 200);
  results.checks.push("JSON V2 restore and water unchanged");
  await closeApp();
  await launch();
  assert.equal(
    (await snapshot()).tasks.find((t) => t.id === "move").date,
    tomorrow,
  );
  results.checks.push(
    "restart persistence, independent profile, B1 gate disabled",
  );
  assert.equal(results.errors.length, 0);
} catch (e) {
  if (page && !page.isClosed()) {
    await page.screenshot({
      animations: "disabled",
      path: resolve(root, "failure.png"),
    });
    await writeFile(
      resolve(root, "failure-text.txt"),
      await page.locator("body").innerText(),
    );
  }
  throw e;
} finally {
  await closeApp();
  await writeFile(
    resolve(root, "results.json"),
    JSON.stringify(results, null, 2),
  );
  await writeFile(
    resolve(
      shots,
      categoryCheck ? "category-results.json" : "native-results.json",
    ),
    JSON.stringify(results, null, 2),
  );
}
console.log(
  JSON.stringify({
    testDir: root,
    checks: results.checks,
    matrix: results.matrix.length,
    errors: results.errors,
  }),
);
