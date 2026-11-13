// Read-only replay. No GUI/API calls, key synthesis or source-log writes.
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

export function point(row) {
  if (!row) return null;
  const d = row.data;
  return {
    utc: row.utc,
    stage: d.stage,
    foregroundRole: d.foregroundRole,
    foregroundClass: d.foregroundClass,
    hostStage: d.lastHost?.stage,
    hostUtcMs: d.lastHost?.unixMs,
    bottomApiApplied: d.lastHost?.bottomApiApplied,
    // Native samples are live; lastHost is explicitly historical metadata.
    order: d.order,
    windows: d.windows?.map((w) => ({
      label: w.label,
      valid: w.valid,
      placementOK: w.placementOK,
      iconic: w.iconic,
      showCmd: w.showCmd,
      visible: w.visible,
      ownerClass: w.ownerClass,
      ownerIsNull: /^0x0$/i.test(w.owner ?? ""),
      style: `0x${(Number(w.style) >>> 0).toString(16)}`,
      exstyle: `0x${(Number(w.exstyle) >>> 0).toString(16)}`,
      minimizeBox: w.minimizeBox,
      toolWindow: w.toolWindow,
      appWindow: w.appWindow,
      topmost: w.topmost,
    })),
  };
}

export function auditRows(rows, summary, expectHelperForeground = false) {
  const downs = rows.flatMap((r, i) =>
    r.data?.stage === "manual-key-down-Win+D" ? [{ r, i }] : [],
  );
  const snapshots = downs.map(({ r, i }) => {
    const following = rows
      .slice(i + 1)
      .find(
        (v) =>
          v.data?.stage === "after-manual-key" ||
          v.data?.stage === "manual-key-down-Win+D",
      );
    return {
      baseline: point(
        rows.slice(0, i).findLast((v) => v.data?.stage === "passive"),
      ),
      down: point(r),
      post: point(
        following?.data?.stage === "after-manual-key" ? following : null,
      ),
    };
  });
  const pairs = summary.winDPairs.map((p) => {
    const first = snapshots.find((s) => s.down.utc === p.firstUtc);
    const second = snapshots.find((s) => s.down.utc === p.utc);
    const helperForeground = /^helper-[ab]$/.test(
      first?.baseline?.foregroundRole ?? "",
    );
    const target = (v) => v?.windows?.find((w) => w.label === "target");
    const residencyObserved = [
      first?.baseline,
      first?.post,
      second?.post,
    ].every((v) => {
      const w = target(v);
      return w?.valid && w.placementOK && !w.iconic && w.visible;
    });
    const desktopAttributesObserved = [
      first?.baseline,
      first?.down,
      first?.post,
      second?.down,
      second?.post,
    ].every((v) => {
      const w = target(v);
      return (
        w?.valid &&
        w.placementOK &&
        w.ownerClass === "Progman" &&
        !w.minimizeBox &&
        w.toolWindow &&
        !w.appWindow &&
        !w.topmost &&
        v.bottomApiApplied === true
      );
    });
    return {
      ...p,
      helpers: undefined, // Do not copy raw local PIDs/HWNDs into the report.
      firstForeground: first?.baseline?.foregroundRole ?? "unknown",
      firstPostForeground: first?.post?.foregroundRole ?? "unknown",
      secondPostForeground: second?.post?.foregroundRole ?? "unknown",
      helperForeground,
      controlledExperimentEligible:
        p.valid &&
        p.acceptanceEligible &&
        p.actualMode === "desktop" &&
        desktopAttributesObserved &&
        (!expectHelperForeground || helperForeground),
      metrics: {
        helperRestoration: p.restored,
        residencyObserved,
        desktopAttributesObserved,
        altTabBehavior: "requires manual observation after pair",
        clickStaysBelow: "requires manual observation after pair",
      },
    };
  });
  const transitions = [];
  let previous;
  for (const r of rows.filter((v) => v.data?.stage === "passive")) {
    const helpers = r.data.windows?.filter((w) =>
      w.label.startsWith("helper-"),
    );
    if (
      helpers?.length !== 2 ||
      !helpers.every((w) => w.valid && w.placementOK)
    )
      continue;
    const state = helpers.map((w) => [w.label, w.iconic, w.showCmd]);
    if (JSON.stringify(state) !== previous) {
      transitions.push({ utc: r.utc, helpers: state, point: point(r) });
      previous = JSON.stringify(state);
    }
  }
  return {
    collectionAudit: summary.collectionAudit,
    pairs,
    invalidPairs: summary.invalidPairs,
    unpairedPresses: summary.unpairedPresses,
    snapshots,
    helperTransitions: transitions,
    sourceOperations: rows
      .filter(
        (r) =>
          r.data?.source?.operationRequested ||
          r.data?.source?.operationCompleted ||
          r.data?.source?.operation === "set_focus",
      )
      .map((r) => r.data.source),
    limits: [
      "Unpaired restoration is not a valid physical Win+D pair.",
      "Foreground correlation is not a cause; the next experiment changes only the pre-key foreground setup.",
      "bottomApiApplied is a historical API result; native order is sampled separately.",
      "Polling cannot certify Shell command dispatch or exclude all unrecorded user input.",
      "Alt+Tab and physical click behavior require separate manual observation after both keys.",
    ],
  };
}

export async function auditFile(file, expectHelperForeground = false) {
  const raw = await readFile(file);
  const rows = raw
    .toString("utf8")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  // Reuse the existing validity rules without changing the R5 collector/parser.
  const summary = JSON.parse(
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL("./sl006-r5-summary.mjs", import.meta.url)), file],
      { encoding: "utf8", maxBuffer: 8 * 1024 * 1024, windowsHide: true },
    ),
  );
  return {
    sha256: createHash("sha256").update(raw).digest("hex"),
    rows: rows.length,
    ...auditRows(rows, summary, expectHelperForeground),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const file = process.argv[2];
  if (!file) throw Error("Provide passive.jsonl [--helper-foreground]");
  console.log(
    JSON.stringify(
      await auditFile(file, process.argv.includes("--helper-foreground")),
      null,
      2,
    ),
  );
}
