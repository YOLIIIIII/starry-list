import { test } from "node:test";
import assert from "node:assert/strict";
import { auditRows } from "./sl006-r6-audit.mjs";

const summary = {
  collectionAudit: {},
  winDPairs: [],
  invalidPairs: [],
  unpairedPresses: [{ utc: "first", reason: "no second press" }],
};
const row = (utc, stage, foregroundRole, iconic = false) => ({
  utc,
  data: {
    stage,
    foregroundRole,
    lastHost: { bottomApiApplied: true },
    windows: ["target", "helper-a", "helper-b"].map((label) => ({
      label,
      valid: true,
      placementOK: true,
      iconic: label === "target" ? false : iconic,
      showCmd: iconic ? 2 : 1,
      visible: true,
      ownerClass: label === "target" ? "Progman" : "",
      minimizeBox: label !== "target",
      toolWindow: label === "target",
      appWindow: label !== "target",
      topmost: false,
    })),
  },
});
test("an observed restore without a second key stays unpaired", () => {
  const result = auditRows(
    [
      row("base", "passive", "helper-a"),
      row("first", "manual-key-down-Win+D", "helper-a", true),
      row("post", "after-manual-key", "other", true),
      row("later", "passive", "other"),
    ],
    summary,
  );
  assert.equal(result.pairs.length, 0);
  assert.equal(result.unpairedPresses.length, 1);
  assert.equal(result.helperTransitions.length, 1);
  assert.equal(result.snapshots[0].post.utc, "post");
});
test("a complete desktop pair still needs the requested foreground control", () => {
  const rows = [
    row("base", "passive", "target"),
    row("first", "manual-key-down-Win+D", "target", true),
    row("post1", "after-manual-key", "target", true),
    row("second", "manual-key-down-Win+D", "target", true),
    row("post2", "after-manual-key", "target", true),
  ];
  const complete = {
    ...summary,
    unpairedPresses: [],
    winDPairs: [
      {
        firstUtc: "first",
        utc: "second",
        valid: true,
        acceptanceEligible: true,
        actualMode: "desktop",
        restored: false,
      },
    ],
  };
  let p = auditRows(rows, complete, true).pairs[0];
  assert.equal(p.controlledExperimentEligible, false);
  assert.equal(p.metrics.helperRestoration, false);
  assert.equal(p.metrics.residencyObserved, true);
  rows[0].data.foregroundRole = "helper-a";
  p = auditRows(rows, complete, true).pairs[0];
  assert.equal(p.controlledExperimentEligible, true);
  assert.match(p.metrics.altTabBehavior, /manual/);
  rows[0].data.windows[0].appWindow = true;
  assert.equal(
    auditRows(rows, complete, true).pairs[0].controlledExperimentEligible,
    false,
  );
  rows[0].data.windows[0].appWindow = false;
  complete.winDPairs[0].acceptanceEligible = false;
  assert.equal(
    auditRows(rows, complete, true).pairs[0].controlledExperimentEligible,
    false,
  );
});
test("a second down cannot stand in for a missing first post sample", () => {
  const result = auditRows(
    [
      row("base", "passive", "helper-a"),
      row("first", "manual-key-down-Win+D", "helper-a"),
      row("second", "manual-key-down-Win+D", "target", true),
      row("post2", "after-manual-key", "target", true),
    ],
    summary,
  );
  assert.equal(result.snapshots[0].post, null);
  assert.equal(result.snapshots[1].post.utc, "post2");
});
