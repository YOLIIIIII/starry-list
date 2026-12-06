import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import {
  differenceInCalendarDays,
  format,
  startOfWeek,
  addWeeks,
} from "date-fns";
import { zhCN } from "date-fns/locale";
import {
  dateSchema,
  dayKey,
  localDay,
  monthDays,
  shiftDay,
  shiftMonth,
  type Task,
} from "./domain";
import { Dialog } from "./components";
import { store } from "./store";
import type { MoveReceipt } from "./task-move";

export const dateLabel = (date: string) =>
  dateSchema.safeParse(date).success
    ? format(localDay(date), "yyyy年M月d日 · EEEE", { locale: zhCN })
    : "请选择有效日期";
export function quickDates(taskDate: string, today = dayKey(new Date())) {
  return [
    ["提前一天", shiftDay(taskDate, -1)],
    ["推迟一天", shiftDay(taskDate, 1)],
    ["今天", today],
    ["明天", shiftDay(today, 1)],
    [
      "下周一",
      dayKey(addWeeks(startOfWeek(localDay(today), { weekStartsOn: 1 }), 1)),
    ],
  ] as const;
}

/** Shared themed calendar; native input remains a labelled keyboard/system fallback. */
export function DateControl({
  value,
  onChange,
  disabled = false,
  label = "任务日期",
  expanded = false,
}: {
  value: string;
  onChange(date: string): void;
  disabled?: boolean;
  label?: string;
  expanded?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const valid = dateSchema.safeParse(value).success;
  const [month, setMonth] = useState(valid ? value : dayKey(new Date()));
  const root = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    root.current
      ?.querySelector<HTMLButtonElement>(
        `[data-date="${pendingFocus.current}"]`,
      )
      ?.focus();
    pendingFocus.current = null;
  }, [month]);
  useEffect(() => {
    if (dateSchema.safeParse(value).success) setMonth(value);
  }, [value]);
  function choose(date: string) {
    if (dateSchema.safeParse(date).success) {
      onChange(date);
      setMonth(date);
    }
  }
  function focusDate(date: string) {
    if (!dateSchema.safeParse(date).success) return;
    pendingFocus.current = date;
    const button = root.current?.querySelector<HTMLButtonElement>(
      `[data-date="${date}"]`,
    );
    if (button) {
      button.focus();
      pendingFocus.current = null;
    }
    setMonth(date);
  }
  return (
    <div className="date-control" ref={root}>
      <div className="date-control-heading">
        <CalendarDays size={17} />
        <strong>{label}</strong>
        <span>{dateLabel(value)}</span>
      </div>
      <div className="date-control-input">
        <input
          aria-label={label}
          type="date"
          min="1900-01-01"
          max="9999-12-31"
          value={value}
          disabled={disabled}
          onChange={(e) => choose(e.target.value)}
        />
        <button
          type="button"
          aria-expanded={open}
          disabled={disabled}
          onClick={() => {
            if (valid) setMonth(value);
            setOpen(!open);
          }}
        >
          {open ? "收起日历" : "选择日期"}
        </button>
      </div>
      {open && (
        <div className="date-calendar" aria-label={`${label}日历`}>
          <div className="date-calendar-nav">
            <button
              type="button"
              aria-label="日期选择上个月"
              disabled={disabled || month.slice(0, 7) <= "1900-01"}
              onClick={() => setMonth(shiftMonth(month, -1))}
            >
              <ChevronLeft size={16} />
            </button>
            <strong aria-live="polite">
              {format(localDay(month), "yyyy年 M月")}
            </strong>
            <button
              type="button"
              aria-label="日期选择下个月"
              disabled={disabled || month.slice(0, 7) >= "9999-12"}
              onClick={() => setMonth(shiftMonth(month, 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>
          <div
            className="date-calendar-grid"
            role="group"
            aria-label="选择日期"
          >
            {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
              <small key={d}>{d}</small>
            ))}
            {monthDays(month).map((date) => (
              <button
                type="button"
                key={date}
                data-date={date}
                aria-label={dateLabel(date)}
                aria-pressed={date === value}
                className={`${date.slice(0, 7) !== month.slice(0, 7) ? "outside" : ""} ${date === value ? "selected" : ""}`}
                disabled={disabled || !dateSchema.safeParse(date).success}
                tabIndex={
                  date ===
                  (valid && value.slice(0, 7) === month.slice(0, 7)
                    ? value
                    : month.slice(0, 7) + "-01")
                    ? 0
                    : -1
                }
                onClick={() => choose(date)}
                onKeyDown={(e) => {
                  const offsets: Record<string, number> = {
                    ArrowLeft: -1,
                    ArrowRight: 1,
                    ArrowUp: -7,
                    ArrowDown: 7,
                  };
                  if (e.key in offsets) {
                    e.preventDefault();
                    focusDate(shiftDay(date, offsets[e.key]));
                  } else if (e.key === "Home" || e.key === "End") {
                    e.preventDefault();
                    const start = dayKey(
                      startOfWeek(localDay(date), { weekStartsOn: 1 }),
                    );
                    focusDate(e.key === "Home" ? start : shiftDay(start, 6));
                  } else if (e.key === "PageUp" || e.key === "PageDown") {
                    e.preventDefault();
                    focusDate(shiftMonth(date, e.key === "PageUp" ? -1 : 1));
                  }
                }}
              >
                {Number(date.slice(-2))}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function RescheduleDialog({
  task,
  onClose,
  onMoved,
}: {
  task: Task;
  onClose(): void;
  onMoved(receipt: MoveReceipt): void;
}) {
  const [target, setTarget] = useState(task.date),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const saving = useRef(false);
  const valid = dateSchema.safeParse(target).success;
  const delta = valid
    ? differenceInCalendarDays(localDay(target), localDay(task.date))
    : 0;
  async function save() {
    if (saving.current || !valid || target === task.date) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const receipt = await store.editTask(task.id, { date: target }, task);
      if (receipt) onMoved(receipt);
      onClose();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "调整失败，目标日期仍保留，请重试。",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="调整任务日期"
      className="reschedule-dialog"
      isolateBackground
      onClose={() => {
        if (!saving.current) onClose();
      }}
    >
      <div className="reschedule-scroll">
        <p className="reschedule-title">{task.title}</p>
        <p className="reschedule-original">原定：{dateLabel(task.date)}</p>
        <div className="reschedule-shortcuts" aria-label="快捷日期">
          {quickDates(task.date).map(([label, date]) => (
            <button
              type="button"
              key={label}
              disabled={busy || !dateSchema.safeParse(date).success}
              aria-pressed={target === date}
              onClick={() => setTarget(date)}
            >
              {label}
            </button>
          ))}
        </div>
        <DateControl
          value={target}
          onChange={setTarget}
          disabled={busy}
          label="目标日期"
          expanded
        />
      </div>
      <div className="reschedule-footer">
        <p className="reschedule-preview" role="status">
          {task.date} → {valid ? target : "待选择"}
          <small>
            {target === task.date
              ? "日期未变化"
              : valid
                ? `${delta > 0 ? "推迟" : "提前"} ${Math.abs(delta)} 天 · 保留完成状态`
                : "请选择有效日期"}
          </small>
        </p>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            className="primary"
            disabled={busy || !valid || target === task.date}
            onClick={() => void save()}
          >
            {busy ? "正在调整…" : "确认调整"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
