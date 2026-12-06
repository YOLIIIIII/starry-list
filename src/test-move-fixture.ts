// Synthetic IPC test double only; SQLite transaction tests are authoritative.
import { displayTasks, type Snapshot, type Task } from "./domain";
import type { MoveReceipt } from "./task-move";
const group = (
  data: Snapshot,
  date: string,
  completed: boolean,
  exclude = "",
) =>
  JSON.stringify(
    displayTasks(
      data.tasks.filter(
        (t) => t.date === date && t.completed === completed && t.id !== exclude,
      ),
    ),
  );
export function memoryMove(
  data: Snapshot,
  expected: Task,
  candidate: Task,
): MoveReceipt | null {
  const current = data.tasks.find((t) => t.id === expected.id);
  if (JSON.stringify(current) !== JSON.stringify(expected))
    throw new Error("任务已变化");
  if (candidate.date === expected.date) return null;
  const source_group = group(
    data,
    expected.date,
    expected.completed,
    expected.id,
  );
  const after = {
    ...candidate,
    sort_order:
      Math.max(
        -1,
        ...data.tasks
          .filter(
            (t) =>
              t.date === candidate.date && t.completed === current!.completed,
          )
          .map((t) => t.sort_order),
      ) + 1,
    updated_at: new Date().toISOString(),
  };
  data.tasks = data.tasks.map((t) => (t.id === expected.id ? after : t));
  return {
    before: structuredClone(expected),
    after,
    source_group,
    target_group: group(data, after.date, after.completed),
  };
}
export function memoryUndo(data: Snapshot, r: MoveReceipt): Task {
  const current = data.tasks.find((t) => t.id === r.after.id);
  if (
    JSON.stringify(current) !== JSON.stringify(r.after) ||
    group(data, r.before.date, r.before.completed, r.after.id) !==
      r.source_group ||
    group(data, r.after.date, r.after.completed) !== r.target_group
  )
    throw new Error("任务或相关日期顺序已变化，无法安全撤销；请重新调整日期");
  const result = {
    ...current!,
    date: r.before.date,
    sort_order: r.before.sort_order,
    updated_at: new Date().toISOString(),
  };
  data.tasks = data.tasks.map((t) => (t.id === result.id ? result : t));
  return result;
}
