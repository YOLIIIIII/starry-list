// Facility test only. No key synthesis; verifies that missing key evidence stays unknown.
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const exec = promisify(execFile);
const root = resolve(".cache/sl006-r5-smoke-" + Date.now());
await mkdir(root, { recursive: true });
const child = spawn(resolve("src-tauri/target/debug/sl006-r5-probe.exe"), [], {
  windowsHide: true,
  env: {
    ...process.env,
    SL006_R5_CASE: "A",
    STARRY_LIST_DESKTOP_HOST: "1",
    STARRY_LIST_TEST_DATA_DIR: root,
    WEBVIEW2_USER_DATA_FOLDER: resolve(root, "webview"),
  },
});
const targetErrors = [];
child.stderr.on("data", (b) => targetErrors.push(String(b)));
const exited = new Promise((r) => child.once("exit", r));
const script = resolve(root, "observer-smoke.ps1");
const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
let targetHwnd;
for (let i = 0; i < 100; i++) {
  try {
    const rows = (
      await readFile(resolve(root, "sl006-host-diagnostics.jsonl"), "utf8")
    )
      .trim()
      .split(/\r?\n/);
    targetHwnd = JSON.parse(rows[0]).hwnd;
    if (targetHwnd) break;
  } catch {
    /* Wait for the target's own startup diagnostic file. */
  }
  await new Promise((r) => setTimeout(r, 100));
}
assert.ok(targetHwnd, "target publishes own HWND for exact attachment");
await writeFile(
  script,
  `$ErrorActionPreference='Stop'\nAdd-Type -Path ${quote(resolve("research/sl006-r5-observer/Observer.cs"))} -ReferencedAssemblies System.dll,System.Core.dll,System.Drawing.dll,System.Windows.Forms.dll,System.Web.Extensions.dll\nStart-Sleep -Seconds 2\n[R5Observer]::Configure(${quote(resolve(root, "sl006-host-diagnostics.jsonl"))},180)\n[R5Observer]::Smoke(${child.pid},${BigInt(targetHwnd).toString()},${quote(root)})\n`,
);
try {
  await exec(
    "powershell.exe",
    ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-File", script],
    { windowsHide: true },
  );
  const rows = (await readFile(resolve(root, "passive.jsonl"), "utf8"))
    .trim()
    .split(/\r?\n/)
    .map((v) => JSON.parse(v));
  const samples = rows.filter((v) => v.data.windows);
  assert.ok(samples.length >= 3);
  for (const s of samples) {
    assert.equal(s.data.windows.length, 3);
    assert.ok(s.data.windows.every((w) => w.valid && w.placementOK));
  }
  assert.ok(
    rows.some(
      (v) => v.data.stage === "own-native-message" && v.data.message === 0x46,
    ),
  );
  assert.equal(
    rows.filter((v) => v.data.stage === "manual-key-release").length,
    0,
  );
  assert.equal(rows.at(-1).data.completedStages, 0);
  assert.ok(rows.some((v) => v.data.stage === "host-source"));
  assert.ok(rows.some((v) => v.data.stage === "target-source"));
  for (let i = 1; i < rows.length; i++)
    assert.ok(
      rows[i].elapsedMs >= rows[i - 1].elapsedMs,
      "observer monotonic time must not restart at ARM",
    );
  console.log(
    JSON.stringify({
      facility: "passed",
      samples: samples.length,
      manualKeyStages: 0,
      evidence: root,
    }),
  );
} finally {
  await writeFile(resolve(root, "target-stderr.log"), targetErrors.join(""));

  child.kill();
  await exited;
}
