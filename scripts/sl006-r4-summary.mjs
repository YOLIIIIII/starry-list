import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
export function summarize(records) {
  const stages = [
    "before-first-win-d",
    "after-first-win-d",
    "after-second-win-d",
    "after-win-shift-m",
  ];
  const summary = stages.map((stage) => {
    const record = records.find((v) => v.data?.stage === stage);
    const windows = record?.data?.windows;
    return {
      stage,
      observed: !!windows,
      helpers: windows
        ?.filter((w) => w.label.startsWith("helper-"))
        .map((w) => ({
          label: w.label,
          valid: w.valid,
          iconic: w.iconic,
          showCmd: w.showCmd,
          placementOK: w.placementOK,
          visible: w.visible,
        })),
      foregroundClass: record?.data?.foregroundClass,
      order: record?.data?.order,
    };
  });
  const second = summary[2],
    fourth = summary[3];
  const usable = (s) =>
    s.observed &&
    s.helpers?.length === 2 &&
    s.helpers.every((w) => w.valid && w.placementOK);
  return {
    stages: summary,
    helpersStillMinimizedAfterSecond: usable(second)
      ? second.helpers.every((w) => w.iconic)
      : null,
    helpersRestoredAfterShiftM: usable(fourth)
      ? fourth.helpers.every((w) => !w.iconic)
      : null,
    complete: summary.every(usable),
    caution:
      "Only direct samples after manually observed key releases; missing/ambiguous phases are unknown. Restoration does not prove an internal Shell mechanism.",
  };
}
if (process.argv.includes("--self-test")) {
  assert.equal(summarize([]).helpersStillMinimizedAfterSecond, null);
  const record = (stage, iconic, showCmd) => ({
    data: {
      stage,
      windows: ["helper-a", "helper-b"].map((label) => ({
        label,
        iconic,
        showCmd,
        valid: true,
        placementOK: true,
        visible: true,
      })),
    },
  });
  const input = [
    record("before-first-win-d", false, 1),
    record("after-first-win-d", true, 2),
    record("after-second-win-d", true, 2),
    record("after-win-shift-m", false, 1),
  ];
  assert.equal(summarize(input).complete, true);
  assert.equal(summarize(input).helpersStillMinimizedAfterSecond, true);
  assert.equal(summarize(input).helpersRestoredAfterShiftM, true);
  input[2].data.windows[0].iconic = false;
  assert.equal(summarize(input).helpersStillMinimizedAfterSecond, false);
  console.log("R4 summary fixture checks passed (not physical key evidence).");
} else {
  const path = process.argv[2];
  if (!path) throw Error("Provide a local passive.jsonl path, or --self-test.");
  const rows = (await readFile(path, "utf8"))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((v) => JSON.parse(v));
  console.log(JSON.stringify(summarize(rows), null, 2));
}
