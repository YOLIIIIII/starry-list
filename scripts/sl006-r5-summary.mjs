import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
function modeOf(row) {
  const w = row?.data?.windows?.find((v) => v.label === "target"),
    h = row?.data?.lastHost;
  if (!w?.valid || !w.placementOK) return "unknown";
  if (
    h?.modeActual === "desktop" &&
    h.bottomApiApplied === true &&
    w.ownerClass === "Progman" &&
    !w.minimizeBox &&
    w.toolWindow &&
    !w.appWindow &&
    !w.topmost
  )
    return "desktop";
  if (
    w.minimizeBox &&
    !w.toolWindow &&
    w.ownerClass !== "Progman" &&
    h?.bottomApiApplied === false
  )
    return w.topmost ? "top" : "normal";
  return "unknown";
}
export function summarize(rows) {
  const source = rows
    .filter((r) => ["host-source", "target-source"].includes(r.data?.stage))
    .map((r) => ({
      ...r.data.source,
      utcMs: Number(r.data.source.unixMs ?? r.data.source.utcMs),
      receivedUtc: r.utc,
    }));
  const indexed = rows.map((r, i) => ({ r, i }));
  const downs = indexed.filter(
    (v) => v.r.data?.stage === "manual-key-down-Win+D",
  );
  const pairs = [],
    invalid = [],
    unpaired = [];
  function releaseFor(d, nextIndex) {
    return indexed.find(
      (v) =>
        v.i > d.i &&
        v.i < nextIndex &&
        v.r.data?.stage === "manual-key-release" &&
        v.r.data.combo === "Win+D",
    );
  }
  function sampleFor(release, nextIndex) {
    if (!release) return null;
    let link;
    for (const v of indexed) {
      if (v.i <= release.i || v.i >= nextIndex) continue;
      if (v.r.data?.stage === "key-sample-link") link = v.r.data;
      if (v.r.data?.stage === "after-manual-key") {
        if (
          release.r.data.captureVersion === 2 &&
          link?.sequence !== release.r.data.sequence
        )
          continue;
        return v;
      }
    }
    return null;
  }
  for (let i = 0; i < downs.length;) {
    const first = downs[i],
      second = downs[i + 1];
    if (!second) {
      unpaired.push({ utc: first.r.utc, reason: "no second press" });
      break;
    }
    const firstMode = modeOf(first.r),
      secondMode = modeOf(second.r),
      gap = Date.parse(second.r.utc) - Date.parse(first.r.utc);
    if (gap < 0 || gap > 15000 || firstMode !== secondMode) {
      unpaired.push({
        utc: first.r.utc,
        mode: firstMode,
        reason: "mode changed or pair gap exceeds 15s",
      });
      i++;
      continue;
    }
    const next = downs[i + 2]?.i ?? rows.length;
    const r1 = releaseFor(first, second.i),
      r2 = releaseFor(second, next),
      s1 = sampleFor(r1, second.i),
      s2 = sampleFor(r2, next);
    const reasons = [];
    if (firstMode === "unknown") reasons.push("actual mode unknown");
    if (!r1 || !r2) reasons.push("missing distinct release records");
    if (!s1 || !s2) reasons.push("missing per-key post samples");
    const end = s2?.i ?? r2?.i ?? second.i;
    const between = indexed.filter((v) => v.i >= first.i && v.i <= end);
    if (
      between.some((v) =>
        ["overlapping-key-sequences", "mouse-button-intervention"].includes(
          v.r.data?.stage,
        ),
      )
    )
      reasons.push("overlap or mouse intervention");
    if (
      between.some(
        (v) => v.r.data?.stage === "key-sample-link" && v.r.data.contaminated,
      )
    )
      reasons.push("post sample contaminated by next key");
    if (between.some((v) => v.r.data?.stage === "poll-gap"))
      reasons.push("polling gap may hide key transitions");
    if (
      (s1 && modeOf(s1.r) !== firstMode) ||
      (s2 && modeOf(s2.r) !== firstMode)
    )
      reasons.push("mode changed during pair");
    if (between.some((v) => v.r.data?.source?.operationRequested))
      reasons.push("mode request during pair");
    const helpers = s2?.r.data.windows?.filter((w) =>
      w.label.startsWith("helper-"),
    );
    if (
      helpers?.length !== 2 ||
      !helpers.every((w) => w.valid && w.placementOK)
    )
      reasons.push("helper sample invalid");
    const baseline = indexed
      .filter((v) => v.i < first.i && v.r.data?.stage === "passive")
      .at(-1);
    const baselineHelpers = baseline?.r.data.windows?.filter((w) =>
      w.label.startsWith("helper-"),
    );
    const freshBaseline =
      baseline && Date.parse(first.r.utc) - Date.parse(baseline.r.utc) <= 500;
    const initiallyRestored =
      freshBaseline &&
      baselineHelpers?.length === 2 &&
      baselineHelpers.every((w) => w.valid && w.placementOK)
        ? baselineHelpers.every((w) => !w.iconic)
        : null;
    const pair = {
      firstUtc: first.r.utc,
      utc: second.r.utc,
      elapsedMs: second.r.elapsedMs,
      firstMode,
      secondMode,
      sampleMode: modeOf(s2?.r),
      actualMode: firstMode,
      valid: reasons.length === 0,
      helpersInitiallyRestored: initiallyRestored,
      acceptanceEligible: reasons.length === 0 && initiallyRestored === true,
      baselineUtc: baseline?.r.utc,
      acceptanceWarnings:
        initiallyRestored === true
          ? []
          : [
              "missing fresh non-minimized helper baseline; outcome is observation only",
            ],
      invalidReasons: reasons,
      captureVersion: r2?.r.data.captureVersion ?? 1,
      restored: reasons.length === 0 ? helpers.every((w) => !w.iconic) : null,
      helpers,
    };
    (pair.valid ? pairs : invalid).push(pair);
    i += 2;
  }
  const arm = rows.find((r) => r.data?.stage === "armed");
  const success = pairs.find((p) => p.restored),
    recovery = pairs.find(
      (p, i) =>
        p.restored &&
        pairs
          .slice(0, i)
          .some((v) => v.restored === false && v.actualMode === p.actualMode),
    );
  const before = recovery
    ? source
        .filter(
          (v) =>
            ["normal-restored", "timeout-restored"].includes(v.stage) &&
            v.utcMs <= Date.parse(recovery.utc),
        )
        .sort((a, b) => a.utcMs - b.utcMs)
        .at(-1)
    : null;
  return {
    collectionAudit: {
      armed: !!arm,
      armedUtc: arm?.utc,
      armedElapsedMs: arm?.elapsedMs,
      observedWinDDowns: downs.length,
      observedReleases: rows.filter(
        (r) => r.data?.stage === "manual-key-release",
      ).length,
      overlaps: rows.filter(
        (r) => r.data?.stage === "overlapping-key-sequences",
      ).length,
      validDesktopPairs: pairs.filter((p) => p.actualMode === "desktop").length,
      validNormalPairs: pairs.filter((p) => p.actualMode === "normal").length,
      acceptanceEligibleDesktopPairs: pairs.filter(
        (p) => p.actualMode === "desktop" && p.acceptanceEligible,
      ).length,
      acceptanceEligibleNormalPairs: pairs.filter(
        (p) => p.actualMode === "normal" && p.acceptanceEligible,
      ).length,
    },
    sourceEvents: source.filter(
      (s) => !["delayed-sample", "passive-sample"].includes(s.stage),
    ),
    winDPairs: pairs,
    invalidPairs: invalid,
    unpairedPresses: unpaired,
    firstObservedNormalPair: success ?? null,
    firstSuccessAfterRecordedFailure: recovery ?? null,
    observedMsAfterLastNormalReturn: before
      ? Date.parse(recovery.utc) - before.utcMs
      : null,
    waitAloneCausation:
      "not established; pairs do not cross modes, interventions or >15s gaps",
    note: "actualMode combines native attributes with logged bottom API state; old log overlap cannot be repaired into physical evidence",
  };
}
if (process.argv.includes("--self-test")) {
  assert.equal(summarize([]).collectionAudit.armed, false);
  const native = (mode) => [
    {
      label: "target",
      valid: true,
      placementOK: true,
      ownerClass: mode === "desktop" ? "Progman" : "",
      minimizeBox: mode !== "desktop",
      toolWindow: mode === "desktop",
      appWindow: mode !== "desktop",
      topmost: false,
    },
    ...["helper-a", "helper-b"].map((label) => ({
      label,
      valid: true,
      placementOK: true,
      iconic: true,
    })),
  ];
  const event = (ms, data) => ({
    utc: new Date(1794000000000 + ms).toISOString(),
    elapsedMs: ms,
    data,
  });
  const sample = (mode) => ({
    windows: native(mode),
    lastHost: { modeActual: mode, bottomApiApplied: mode === "desktop" },
  });
  const press = (ms, mode, sequence) => [
    event(ms, { stage: "manual-key-down-Win+D", ...sample(mode) }),
    event(ms + 100, {
      stage: "manual-key-release",
      combo: "Win+D",
      sequence,
      captureVersion: 2,
    }),
    event(ms + 399, {
      stage: "key-sample-link",
      sequence,
      contaminated: false,
      captureVersion: 2,
    }),
    event(ms + 400, { stage: "after-manual-key", ...sample(mode) }),
  ];
  const normal = [...press(1000, "normal", 1), ...press(3000, "normal", 2)];
  assert.equal(summarize(normal).collectionAudit.validNormalPairs, 1);
  assert.equal(summarize(normal).collectionAudit.validDesktopPairs, 0);
  assert.equal(
    summarize([...press(1000, "desktop", 1), ...press(130000, "normal", 2)])
      .winDPairs.length,
    0,
  );
  const broken = [
    event(1000, { stage: "manual-key-down-Win+D", ...sample("desktop") }),
    event(2000, { stage: "overlapping-key-sequences" }),
    ...press(2000, "desktop", 1),
  ];
  assert.equal(summarize(broken).winDPairs.length, 0);
  assert.ok(
    summarize(broken).invalidPairs[0].invalidReasons.includes(
      "missing distinct release records",
    ),
  );
  const desktop = [...press(1000, "desktop", 1), ...press(3000, "desktop", 2)];
  assert.equal(summarize(desktop).collectionAudit.validDesktopPairs, 1);
  const changed = [...press(1000, "desktop", 1), ...press(3000, "normal", 2)];
  assert.equal(summarize(changed).winDPairs.length, 0);
  assert.equal(summarize(normal).winDPairs[0].acceptanceEligible, false);
  const baseline = sample("normal");
  baseline.windows
    .filter((w) => w.label.startsWith("helper-"))
    .forEach((w) => (w.iconic = false));
  assert.equal(
    summarize([event(900, { stage: "passive", ...baseline }), ...normal])
      .winDPairs[0].acceptanceEligible,
    true,
  );
  const contaminated = JSON.parse(JSON.stringify(normal));
  contaminated.find(
    (r) => r.data.stage === "key-sample-link",
  ).data.contaminated = true;
  assert.equal(summarize(contaminated).winDPairs.length, 0);
  console.log(
    "R5 collection audit fixtures passed: cross-mode/gap/overlap rejected; modes explicit.",
  );
} else {
  const file = process.argv[2];
  if (!file) throw Error("Provide passive.jsonl path or --self-test");
  const rows = (await readFile(file, "utf8"))
    .split(/\r?\n/)
    .filter(Boolean)
    .map((v) => JSON.parse(v));
  console.log(JSON.stringify(summarize(rows), null, 2));
}
