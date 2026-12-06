import type { Task } from "./domain";
/** Volatile undo receipt, never included in SQLite schema or JSON backups. */
export interface MoveReceipt {
  before: Task;
  after: Task;
  source_group: string;
  target_group: string;
}
