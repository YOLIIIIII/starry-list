//! SL-018-A: atomic cross-day edits, with conservative, field-limited undo.
use crate::db::{self, Task};
use chrono::Utc;
use rusqlite::{Connection, TransactionBehavior};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct MoveReceipt {
    pub before: Task,
    pub after: Task,
    pub source_group: String,
    pub target_group: String,
}
fn same(a: &Task, b: &Task) -> bool {
    serde_json::to_value(a).ok() == serde_json::to_value(b).ok()
}
fn group(tasks: &[Task], date: &str, completed: bool, exclude: &str) -> String {
    let mut list: Vec<_> = tasks
        .iter()
        .filter(|t| t.date == date && t.completed == completed && t.id != exclude)
        .collect();
    list.sort_by(|a, b| {
        (a.sort_order, &a.created_at, &a.id).cmp(&(b.sort_order, &b.created_at, &b.id))
    });
    serde_json::to_string(&list).expect("Task serialization")
}
pub fn revise(
    conn: &mut Connection,
    expected: &Task,
    candidate: &Task,
) -> Result<Option<MoveReceipt>, String> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let tasks = db::snapshot(&tx)?.tasks;
    let current = tasks
        .iter()
        .find(|t| t.id == expected.id)
        .ok_or("任务已不存在，请重新打开")?;
    if !same(current, expected) {
        return Err("任务已变化，请重新打开后调整日期".into());
    }
    if current.date == candidate.date {
        return Ok(None);
    }
    if candidate.id != current.id
        || candidate.completed != current.completed
        || candidate.created_at != current.created_at
    {
        return Err("改期不能改变任务身份、完成状态或创建时间".into());
    }
    let mut after = candidate.clone();
    after.sort_order = tasks
        .iter()
        .filter(|t| t.date == after.date && t.completed == after.completed)
        .map(|t| t.sort_order)
        .max()
        .unwrap_or(-1)
        .checked_add(1)
        .filter(|n| *n <= 2147483647)
        .ok_or("目标日期排序空间不足")?;
    after.title = after.title.trim().to_string();
    after.updated_at = Utc::now().to_rfc3339();
    let source_group = group(&tasks, &current.date, current.completed, &current.id);
    db::save_task(&tx, &after)?;
    let target_group = group(&db::snapshot(&tx)?.tasks, &after.date, after.completed, "");
    let receipt = MoveReceipt {
        before: current.clone(),
        after,
        source_group,
        target_group,
    };
    tx.commit().map_err(|e| e.to_string())?;
    Ok(Some(receipt))
}
pub fn undo(conn: &mut Connection, receipt: &MoveReceipt) -> Result<Task, String> {
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|e| e.to_string())?;
    let tasks = db::snapshot(&tx)?.tasks;
    let current = tasks
        .iter()
        .find(|t| t.id == receipt.after.id)
        .ok_or("任务已删除，无法撤销改期")?;
    if receipt.before.id != current.id
        || !same(current, &receipt.after)
        || group(
            &tasks,
            &receipt.before.date,
            receipt.before.completed,
            &current.id,
        ) != receipt.source_group
        || group(&tasks, &current.date, current.completed, "") != receipt.target_group
    {
        return Err("任务或相关日期顺序已变化，无法安全撤销；请重新调整日期".into());
    }
    let mut restored = current.clone();
    // Undo only this move, preserving the compound edit's title/description etc.
    restored.date = receipt.before.date.clone();
    restored.sort_order = receipt.before.sort_order;
    restored.updated_at = Utc::now().to_rfc3339();
    db::save_task(&tx, &restored)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(restored)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn task(id: &str, date: &str, n: i64, completed: bool) -> Task {
        Task {
            id: id.into(),
            date: date.into(),
            title: id.into(),
            short_label: None,
            description: None,
            completed,
            priority: 2,
            category_id: None,
            sort_order: n,
            created_at: "2026-12-06T00:00:00Z".into(),
            updated_at: "2026-12-06T00:00:00Z".into(),
        }
    }
    fn setup() -> Connection {
        let mut c = Connection::open_in_memory().unwrap();
        db::migrate(&mut c).unwrap();
        c
    }
    #[test]
    fn move_groups_compound_edit_and_limited_undo() {
        for done in [false, true] {
            let mut c = setup();
            let a = task("a", "2026-12-31", 4, done);
            for t in [
                &a,
                &task("b", "2027-01-01", 7, done),
                &task("c", "2027-01-01", 90, !done),
            ] {
                db::save_task(&c, t).unwrap();
            }
            let mut next = a.clone();
            next.date = "2027-01-01".into();
            next.title = "changed title".into();
            next.description = Some("long draft".repeat(1000));
            let receipt = revise(&mut c, &a, &next).unwrap().unwrap();
            assert_eq!(receipt.after.sort_order, 8);
            assert_eq!(receipt.after.completed, done);
            assert_eq!(receipt.after.created_at, a.created_at);
            let restored = undo(&mut c, &receipt).unwrap();
            assert_eq!(restored.date, a.date);
            assert_eq!(restored.sort_order, 4);
            assert_eq!(restored.title, next.title);
            assert_eq!(restored.description, next.description);
            let data = db::snapshot(&c).unwrap();
            assert_eq!(
                data.tasks.iter().find(|t| t.id == "b").unwrap().sort_order,
                7
            );
            assert_eq!(data.tasks.len(), 3);
        }
    }
    #[test]
    fn same_day_is_noop_and_stale_edit_rejected() {
        let mut c = setup();
        let a = task("a", "2024-02-29", 0, false);
        db::save_task(&c, &a).unwrap();
        assert!(revise(&mut c, &a, &a).unwrap().is_none());
        assert!(same(&db::snapshot(&c).unwrap().tasks[0], &a));
        let mut changed = a.clone();
        changed.title = "new".into();
        db::save_task(&c, &changed).unwrap();
        let mut next = a.clone();
        next.date = "2024-03-01".into();
        assert!(revise(&mut c, &a, &next).is_err());
    }
    #[test]
    fn failed_transaction_retains_original_and_undo_can_retry() {
        let mut c = setup();
        let a = task("a", "2026-12-06", 0, false);
        db::save_task(&c, &a).unwrap();
        let mut next = a.clone();
        next.date = "2026-12-05".into();
        c.execute_batch("CREATE TRIGGER deny BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT,'disk failure'); END;").unwrap();
        assert!(revise(&mut c, &a, &next).is_err());
        assert!(same(&db::snapshot(&c).unwrap().tasks[0], &a));
        c.execute_batch("DROP TRIGGER deny").unwrap();
        let r = revise(&mut c, &a, &next).unwrap().unwrap();
        c.execute_batch("CREATE TRIGGER deny BEFORE UPDATE ON tasks BEGIN SELECT RAISE(ABORT,'disk failure'); END;").unwrap();
        assert!(undo(&mut c, &r).is_err());
        assert!(same(&db::snapshot(&c).unwrap().tasks[0], &r.after));
        c.execute_batch("DROP TRIGGER deny").unwrap();
        undo(&mut c, &r).unwrap();
    }
    #[test]
    fn undo_rejects_delete_second_move_reorder_and_changed_source() {
        for conflict in 0..4 {
            let mut c = setup();
            let a = task("a", "2026-12-06", 0, false);
            db::save_task(&c, &a).unwrap();
            let mut next = a.clone();
            next.date = "2026-12-07".into();
            let r = revise(&mut c, &a, &next).unwrap().unwrap();
            match conflict {
                0 => {
                    c.execute("DELETE FROM tasks WHERE id='a'", []).unwrap();
                }
                1 => {
                    let mut t = r.after.clone();
                    t.date = "2026-12-08".into();
                    db::save_task(&c, &t).unwrap();
                }
                2 => {
                    let mut t = r.after.clone();
                    t.sort_order = 7;
                    db::save_task(&c, &t).unwrap();
                }
                _ => db::save_task(&c, &task("new", "2026-12-06", 1, false)).unwrap(),
            }
            let before = serde_json::to_value(db::snapshot(&c).unwrap()).unwrap();
            assert!(undo(&mut c, &r).is_err());
            assert_eq!(
                before,
                serde_json::to_value(db::snapshot(&c).unwrap()).unwrap()
            );
        }
    }
    #[test]
    fn reopen_backup_v2_and_water_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("synthetic.db");
        let mut c = Connection::open(&path).unwrap();
        db::migrate(&mut c).unwrap();
        let a = task("a", "2026-12-06", 0, false);
        db::save_task(&c, &a).unwrap();
        c.execute("INSERT INTO water_entries(id,date,amount,recorded_at) VALUES('water','2026-12-06',200,'2026-12-06T00:00:00Z')",[]).unwrap();
        let mut next = a.clone();
        next.date = "2027-01-01".into();
        revise(&mut c, &a, &next).unwrap();
        drop(c);
        let c = Connection::open(&path).unwrap();
        let backup = db::export(&c).unwrap();
        assert_eq!(backup.version, 2);
        let mut other = setup();
        db::import(&mut other, backup, true).unwrap();
        let s = db::snapshot(&other).unwrap();
        assert_eq!(s.tasks[0].date, "2027-01-01");
        assert_eq!(s.water_entries[0].amount, 200);
        let version: i64 = other
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, 2);
    }
}
