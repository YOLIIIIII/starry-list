import { DateControl } from "./task-date";
import type { MoveReceipt } from "./task-move";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useImperativeHandle,
  forwardRef,
  useId,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Crown,
  Star,
  Plus,
  ArrowUp,
  ArrowDown,
  Trash2,
  Save,
  X,
  Circle,
  Orbit,
  Sparkles,
  PencilLine,
  Ellipsis,
  CalendarDays,
} from "lucide-react";
import { taskSchema, type Category, type Task, dayProgress } from "./domain";
import { store } from "./store";
export function Priority({ value }: { value: number }) {
  return value === 2 ? (
    <Crown size={15} className="priority crown" aria-label="非常重要" />
  ) : value === 1 ? (
    <Star size={14} className="priority star" aria-label="重要" />
  ) : null;
}
export function Progress({ tasks }: { tasks: Task[] }) {
  const { done, total } = dayProgress(tasks);
  return (
    <div
      className={`progress ${total > 0 && done === total ? "all-done" : ""}`}
    >
      <span>
        {total > 0 && done === total ? <Sparkles size={13} /> : null}
        {done} / {total} 已完成
      </span>
      <div className="progress-track">
        <i style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>
    </div>
  );
}
export function Empty({ small = false }: { small?: boolean }) {
  return (
    <div className={`empty ${small ? "small" : ""}`}>
      <div className="empty-orbit">
        <Orbit size={small ? 24 : 42} />
        <Star size={10} />
      </div>
      <span>{small ? "留一点空白给自己" : "今天的轨道，由你安排"}</span>
      {!small && <p>写下第一件小事，让计划轻轻落地。</p>}
    </div>
  );
}
export interface QuickAddHandle {
  save(): Promise<boolean>;
  isComposing(): boolean;
  isSaving(): boolean;
  focusLost(): void;
}
export const QuickAdd = forwardRef<
  QuickAddHandle,
  {
    date: string;
    autoFocus?: boolean;
    onAdded?: (task: Task) => void;
    onEnterSubmit?: () => (() => void) | undefined;
    onCancel?: () => void;
    title: string;
    onTitleChange: (value: string) => void;
    confirmCancel?: boolean;
    onContinue?: () => void;
    onDiscard?: () => void;
    onOutside?: () => void;
  }
>(function QuickAdd(
  {
    date,
    autoFocus = false,
    onAdded,
    onEnterSubmit,
    onCancel,
    title,
    onTitleChange,
    confirmCancel = false,
    onContinue,
    onDiscard,
    onOutside,
  },
  handle,
) {
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const saving = useRef<Promise<boolean> | null>(null);
  const deferred = useRef(false);
  const cancelled = useRef(false);
  const committed = useRef(false);
  const pointerGesture = useRef(false);
  const alive = useRef(true);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [failed, setFailed] = useState(false);
  const latest = useRef({ save, focusLost, date });
  latest.current = { save, focusLost, date };
  function focusLost() {
    if (!composing.current && !title.trim()) {
      onOutside?.();
      return;
    }
    if (cancelled.current || confirmCancel) return;
    if (composing.current) {
      deferred.current = true;
      return;
    }
    deferred.current = false;
    void save();
  }
  function scheduleBlur() {
    clearTimeout(blurTimer.current);
    const origin = date;
    blurTimer.current = setTimeout(() => {
      if (latest.current.date === origin) latest.current.focusLost();
    }, 0);
  }
  useEffect(() => {
    alive.current = true;
    const blur = () => latest.current.focusLost();
    window.addEventListener("blur", blur);
    return () => {
      alive.current = false;
      window.removeEventListener("blur", blur);
      clearTimeout(blurTimer.current);
    };
  }, []);
  useEffect(() => {
    function outside(e: MouseEvent) {
      const target = e.target as Element;
      if (
        !root.current?.contains(target) &&
        !e.composedPath().includes(root.current as EventTarget) &&
        !target.closest?.("[data-quick-add-trigger]")
      )
        latest.current.focusLost();
    }
    const down = () => {
      pointerGesture.current = true;
    };
    const up = () => {
      pointerGesture.current = false;
    };
    // Finish the click before collapsing a row, so a date button cannot move
    // away between pointerdown and pointerup. Keyboard blur still saves below.
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    document.addEventListener("click", outside);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      document.removeEventListener("click", outside);
    };
  }, [onOutside]);
  async function save(afterSaved?: () => void) {
    if (composing.current) return false;
    if (saving.current) return saving.current;
    if (!title.trim() || committed.current) return true;
    setBusy(true);
    const now = new Date().toISOString();
    const tasks = store.getSnapshot().data.tasks.filter((t) => t.date === date);
    const task: Task = {
      id: crypto.randomUUID(),
      date,
      title: title.trim(),
      short_label: null,
      description: null,
      completed: false,
      priority: 0,
      category_id: null,
      sort_order: Math.max(-1, ...tasks.map((t) => t.sort_order)) + 1,
      created_at: now,
      updated_at: now,
    };
    const operation = store
      .add(task)
      .then(() => {
        committed.current = true;
        onTitleChange("");
        if (onAdded) onAdded(task);
        else ref.current?.focus();
        afterSaved?.();
        return true;
      })
      .catch(() => {
        if (alive.current) setFailed(true);
        return false;
      })
      .finally(() => {
        saving.current = null;
        if (alive.current) setBusy(false);
      });
    saving.current = operation;
    return operation;
  }
  useImperativeHandle(handle, () => ({
    save,
    isComposing: () => composing.current,
    isSaving: () => saving.current !== null,
    focusLost,
  }));
  return (
    <div
      ref={root}
      className="quick-add-area"
      onBlur={(e) => {
        if (saving.current || pointerGesture.current) return;
        if (
          !e.currentTarget.contains(e.relatedTarget as Node | null) &&
          !(e.relatedTarget as Element | null)?.closest?.(
            "[data-quick-add-trigger]",
          )
        )
          scheduleBlur();
      }}
    >
      <form
        className="quick-add"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Plus size={15} />
        <input
          ref={ref}
          autoFocus={autoFocus}
          value={title}
          maxLength={500}
          onChange={(e) => {
            committed.current = false;
            cancelled.current = false;
            setFailed(false);
            onTitleChange(e.target.value);
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
            if (deferred.current) scheduleBlur();
          }}
          onKeyDown={(e) => {
            if (
              e.nativeEvent.isComposing ||
              composing.current ||
              e.keyCode === 229
            ) {
              if (e.key === "Enter" || e.key === "Escape") e.preventDefault();
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              cancelled.current = true;
              deferred.current = false;
              onCancel?.();
            }
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              if (!e.repeat) void save(onEnterSubmit?.());
            }
          }}
          placeholder="添加一件小事…"
          aria-label={`${date} 新任务标题`}
          disabled={busy}
        />
        {title && (
          <button
            type="submit"
            disabled={busy || !title.trim()}
            aria-label={`添加到 ${date}`}
          >
            {busy ? "保存中" : failed ? "重试添加" : "添加"}
          </button>
        )}
        <button
          type="button"
          className="quick-cancel"
          aria-label="取消快速新增"
          disabled={busy}
          onPointerDown={() => {
            cancelled.current = true;
            deferred.current = false;
          }}
          onClick={() => {
            cancelled.current = true;
            onCancel?.();
          }}
        >
          <X size={14} />
        </button>
      </form>
      {confirmCancel && (
        <div
          className="quick-draft-prompt"
          role="group"
          aria-label="处理未添加的任务"
        >
          <span>放弃未添加的任务？</span>
          <div>
            <button
              type="button"
              onClick={() => {
                cancelled.current = false;
                onContinue?.();
              }}
              disabled={busy}
            >
              继续填写
            </button>
            <button
              type="button"
              className="danger subtle"
              onClick={onDiscard}
              disabled={busy}
            >
              放弃草稿
            </button>
          </div>
        </div>
      )}
    </div>
  );
});
export function TaskRow({
  task,
  categories,
  onOpen,
  order,
  onMove,
  onEdit,
  onDelete,
  actionMode = "menu",
  onReschedule,
  onQuickEdit,
  inlineEditor,
  dragHandle,
}: {
  task: Task;
  categories: Category[];
  onOpen: () => void;
  order?: { first: boolean; last: boolean };
  onMove?: (delta: number) => void;
  onEdit: () => void;
  onDelete: () => void;
  actionMode?: "menu" | "delete";
  onReschedule?: () => void;
  onQuickEdit?: () => void;
  inlineEditor?: ReactNode;
  dragHandle?: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const category = categories.find((c) => c.id === task.category_id);
  return (
    <div className={`task-row ${task.completed ? "completed" : ""}`}>
      {dragHandle}
      <button
        className="check-button"
        aria-label={
          task.completed ? `取消完成 ${task.title}` : `完成 ${task.title}`
        }
        aria-pressed={task.completed}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await store.patchTask(task.id, (t) => ({
              completed: !t.completed,
            }));
          } catch {
            /* store exposes error */
          } finally {
            setBusy(false);
          }
        }}
      >
        {task.completed ? <Check size={13} /> : <Circle size={17} />}
      </button>
      {inlineEditor ?? (
        <button className="task-open" onClick={onOpen} title={task.title}>
          <span className="task-title">{task.title}</span>
          <span className="task-meta">
            <Priority value={task.priority} />
            {category && (
              <span
                className="category-label"
                title={category.name}
                style={{ color: category.color }}
              >
                {category.name}
              </span>
            )}
          </span>
        </button>
      )}
      {onQuickEdit && !inlineEditor && (
        <button
          className="task-actions-trigger"
          data-inline-title-trigger
          aria-label={`快速修改 ${task.title}`}
          title="快速修改标题"
          onClick={onQuickEdit}
        >
          <PencilLine size={14} />
        </button>
      )}
      {order && (
        <div className="order-buttons">
          <button
            aria-label={`上移 ${task.title}`}
            disabled={order.first || busy}
            onClick={() => onMove?.(-1)}
          >
            <ArrowUp size={13} />
          </button>
          <button
            aria-label={`下移 ${task.title}`}
            disabled={order.last || busy}
            onClick={() => onMove?.(1)}
          >
            <ArrowDown size={13} />
          </button>
        </div>
      )}
      {actionMode === "delete" && onReschedule && (
        <button
          className="task-actions-trigger task-date-trigger"
          aria-label="调整日期"
          title="调整日期"
          onClick={(e) => {
            e.stopPropagation();
            onReschedule();
          }}
        >
          <CalendarDays size={15} />
        </button>
      )}
      {actionMode === "delete" ? (
        <button
          className="task-delete-trigger"
          aria-label="删除任务"
          aria-description={task.title}
          title={`删除 ${task.title}`}
          onClick={onDelete}
        >
          <Trash2 size={15} />
        </button>
      ) : (
        <TaskActions
          task={task}
          onEdit={onEdit}
          onDelete={onDelete}
          onReschedule={onReschedule}
        />
      )}
    </div>
  );
}
function TaskActions({
  onReschedule,
  task,
  onEdit,
  onDelete,
}: {
  onReschedule?: () => void;
  task: Task;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 8, top: 8 });
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  function close(restore = true) {
    setOpen(false);
    if (restore) trigger.current?.focus();
  }
  useLayoutEffect(() => {
    if (!open) return;
    const rect = trigger.current!.getBoundingClientRect();
    const width = menu.current!.offsetWidth || 176;
    const height = menu.current!.offsetHeight || 100;
    setPosition({
      left: Math.max(
        8,
        Math.min(rect.right - width, window.innerWidth - width - 8),
      ),
      top: Math.max(
        8,
        rect.bottom + height + 8 <= window.innerHeight
          ? rect.bottom + 5
          : rect.top - height - 5,
      ),
    });
    menu.current
      ?.querySelector<HTMLButtonElement>("button")
      ?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (
        !menu.current?.contains(e.target as Node) &&
        !trigger.current?.contains(e.target as Node)
      )
        close(false);
    }
    function reposition(e: Event) {
      if (e.target instanceof Node && menu.current?.contains(e.target)) return;
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect || rect.bottom <= 0 || rect.top >= window.innerHeight) {
        close(false);
        return;
      }
      const width = menu.current?.offsetWidth || 176;
      const height = menu.current?.offsetHeight || 100;
      setPosition({
        left: Math.max(
          8,
          Math.min(rect.right - width, window.innerWidth - width - 8),
        ),
        top: Math.max(
          8,
          rect.bottom + height + 8 <= window.innerHeight
            ? rect.bottom + 5
            : rect.top - height - 5,
        ),
      });
    }
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", reposition);
    document.addEventListener("scroll", reposition, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", reposition);
      document.removeEventListener("scroll", reposition, true);
    };
  }, [open]);
  return (
    <>
      <button
        ref={trigger}
        className="task-actions-trigger"
        aria-label={`任务操作 ${task.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        title="任务操作"
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Ellipsis size={17} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={id}
            className="task-actions-menu"
            role="menu"
            aria-label={`${task.title} 操作菜单`}
            style={position}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                close();
              } else if (e.key === "Tab") {
                e.preventDefault();
                const buttons = Array.from(
                  document.querySelectorAll<HTMLElement>(
                    'button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),[tabindex="0"]',
                  ),
                ).filter(
                  (el) =>
                    !menu.current?.contains(el) &&
                    el.getClientRects().length > 0,
                );
                const index = buttons.indexOf(trigger.current!);
                close(false);
                buttons[index + (e.shiftKey ? -1 : 1)]?.focus();
              } else if (
                ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)
              ) {
                e.preventDefault();
                const buttons = Array.from(
                  menu.current!.querySelectorAll("button"),
                );
                const index = buttons.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                buttons[
                  e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? buttons.length - 1
                      : (index +
                          (e.key === "ArrowDown" ? 1 : -1) +
                          buttons.length) %
                        buttons.length
                ]?.focus();
              }
            }}
          >
            <button
              role="menuitem"
              onClick={() => {
                close();
                onEdit();
              }}
            >
              <PencilLine size={15} />
              编辑任务
            </button>
            {onReschedule && (
              <button
                role="menuitem"
                onClick={() => {
                  close();
                  onReschedule();
                }}
              >
                <CalendarDays size={15} />
                调整日期
              </button>
            )}
            <button
              role="menuitem"
              className="danger"
              onClick={() => {
                close();
                onDelete();
              }}
            >
              <Trash2 size={15} />
              删除任务
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}
export function TaskReader({
  task,
  categories,
  onEdit,
  onClose,
}: {
  task: Task;
  categories: Category[];
  onEdit: () => void;
  onClose: () => void;
}) {
  const category = categories.find((c) => c.id === task.category_id);
  return (
    <section className="task-reader" aria-label="任务详情阅读">
      <div className="reader-heading">
        <h3>{task.title}</h3>
        <button className="reader-edit" onClick={onEdit}>
          <PencilLine size={14} />
          编辑
        </button>
        <button aria-label="收起任务详情" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <div className="reader-meta">
        <span>{task.date}</span>
        {category && (
          <span className="category-label" style={{ color: category.color }}>
            {category.name}
          </span>
        )}
        <span>
          <Priority value={task.priority} />
          {["普通", "重要", "非常重要"][task.priority]}
        </span>
      </div>
      {task.description && (
        <div
          className="reader-description"
          role="region"
          aria-label="详细计划（只读）"
          tabIndex={0}
        >
          {task.description}
        </div>
      )}
    </section>
  );
}
export interface EditorHandle {
  save(): Promise<boolean>;
  isDirty(): boolean;
}
export const TaskEditor = forwardRef<
  EditorHandle,
  {
    task: Task;
    categories: Category[];
    onDelete: (task: Task) => void;
    onClose: () => void;
    onSaved: () => void;
    onMoved?: (receipt: MoveReceipt) => void;
  }
>(function TaskEditor(
  { task, categories, onDelete, onClose, onSaved, onMoved },
  ref,
) {
  const [draft, setDraft] = useState(task);
  const composing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = descriptionRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(340, Math.max(156, el.scrollHeight + 2))}px`;
  }, [draft.description]);
  const dirty = [
    "title",
    "description",
    "short_label",
    "date",
    "priority",
    "category_id",
  ].some((k) => draft[k as keyof Task] !== task[k as keyof Task]);
  const saving = useRef<Promise<boolean> | null>(null);
  async function saveDraft() {
    if (saving.current) return saving.current;
    if (composing.current) return false;
    if (!dirty) return true;
    const result = taskSchema.safeParse(draft);
    if (!result.success) {
      setError(result.error.issues[0].message);
      return false;
    }
    setBusy(true);
    setError(null);
    const patch = {
      title: draft.title.trim(),
      description: draft.description,
      short_label: draft.short_label?.trim() || null,
      date: draft.date,
      priority: draft.priority,
      category_id: draft.category_id,
    };
    const operation = (
      draft.date !== task.date
        ? store.editTask(task.id, patch, task)
        : store.patchTask(task.id, patch).then(() => null)
    )
      .then((receipt) => {
        if (receipt) onMoved?.(receipt);
        return true;
      })
      .catch(() => {
        setError("保存失败，你的输入仍保留在这里。");
        return false;
      })
      .finally(() => {
        setBusy(false);
        saving.current = null;
      });
    saving.current = operation;
    return operation;
  }
  useImperativeHandle(ref, () => ({ save: saveDraft, isDirty: () => dirty }));
  async function finish() {
    if (await saveDraft()) onSaved();
  }
  function requestCancel() {
    if (busy) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }
  function patch(p: Partial<Task>) {
    setDraft((d) => ({ ...d, ...p }));
  }
  return (
    <>
      <Dialog
        title="编辑任务"
        className="drawer-dialog"
        onClose={requestCancel}
      >
        <section
          className="editor"
          aria-label="任务详情编辑"
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              void finish();
            }
          }}
        >
          <div className="editor-scroll">
            <p className="save-status" role="status">
              {busy
                ? "保存中…"
                : dirty
                  ? "未保存 · 切换时自动保存"
                  : "已保存到本机"}
            </p>
            <label className="field">
              任务标题
              <input
                autoFocus
                value={draft.title}
                maxLength={500}
                onChange={(e) => patch({ title: e.target.value })}
                disabled={busy}
              />
            </label>
            <DateControl
              value={draft.date}
              onChange={(date) => patch({ date })}
              disabled={busy}
            />
            <label className="field">
              详细计划
              <textarea
                ref={descriptionRef}
                value={draft.description ?? ""}
                maxLength={100000}
                placeholder={
                  "想法、步骤、会议准备…\n在这里慢慢写，不必急着完成。"
                }
                onChange={(e) => patch({ description: e.target.value || null })}
                disabled={busy}
              />
            </label>
            <div className="editor-options">
              <fieldset>
                <legend>重要程度</legend>
                <div className="pills">
                  {([0, 1, 2] as const).map((p) => (
                    <button
                      key={p}
                      aria-label={["普通", "重要", "非常重要"][p]}
                      aria-pressed={draft.priority === p}
                      className={draft.priority === p ? "selected" : ""}
                      onClick={() => patch({ priority: p })}
                      disabled={busy}
                    >
                      <Priority value={p} />
                      {["普通", "重要", "非常重要"][p]}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
            <fieldset>
              <legend>
                分类 <span className="optional">可选</span>
              </legend>
              <div className="pills">
                <button
                  className={draft.category_id === null ? "selected" : ""}
                  aria-pressed={draft.category_id === null}
                  onClick={() => patch({ category_id: null })}
                  disabled={busy}
                >
                  不选择
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    className={draft.category_id === c.id ? "selected" : ""}
                    aria-pressed={draft.category_id === c.id}
                    onClick={() => patch({ category_id: c.id })}
                    disabled={busy}
                  >
                    <i style={{ background: c.color }} />
                    {c.name}
                  </button>
                ))}
              </div>
            </fieldset>
            <details className="advanced">
              <summary>更多选项</summary>
              <label className="field">
                日历简称 <span className="optional">留空时显示原标题</span>
                <input
                  value={draft.short_label ?? ""}
                  maxLength={100}
                  placeholder="例如：AI 调研"
                  onChange={(e) =>
                    patch({ short_label: e.target.value || null })
                  }
                  disabled={busy}
                />
              </label>
            </details>
            <button
              className="danger subtle editor-delete"
              onClick={() => onDelete(task)}
              disabled={busy}
            >
              <Trash2 size={14} />
              删除任务
            </button>
          </div>
          {error && (
            <p role="alert" className="inline-error">
              {error}
            </p>
          )}
          <div className="editor-footer">
            <span className="key-hint">Ctrl + Enter 保存</span>
            <button onClick={requestCancel} disabled={busy}>
              取消
            </button>
            <button
              className="primary"
              onClick={() => void finish()}
              disabled={busy}
            >
              <Save size={14} />
              {busy ? "保存中…" : "保存并收起"}
            </button>
          </div>
        </section>
      </Dialog>
      {confirmDiscard && (
        <Dialog title="保留这次修改？" onClose={() => setConfirmDiscard(false)}>
          <p className="dialog-copy">
            还有未保存的修改。你可以继续编辑、保存后收起，或明确放弃这次修改。
          </p>
          {error && (
            <p className="inline-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button disabled={busy} onClick={() => setConfirmDiscard(false)}>
              继续编辑
            </button>
            <button className="danger subtle" disabled={busy} onClick={onClose}>
              放弃修改
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void finish()}
            >
              保存并收起
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
});
export function Dialog({
  title,
  children,
  onClose,
  error,
  className = "",
  isolateBackground = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  error?: string | null;
  className?: string;
  isolateBackground?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!isolateBackground || !ref.current) return;
    const el = ref.current;
    const saved: [HTMLElement, boolean][] = [];
    let branch: HTMLElement = el.parentElement!;
    while (branch.parentElement) {
      for (const sibling of branch.parentElement.children) {
        if (sibling !== branch && sibling instanceof HTMLElement) {
          saved.push([sibling, sibling.inert]);
          sibling.inert = true;
        }
      }
      branch = branch.parentElement;
      if (branch === document.body) break;
    }
    const contain = (event: FocusEvent) => {
      if (event.target instanceof Node && !el.contains(event.target))
        el.querySelector<HTMLElement>("button,input")?.focus();
    };
    document.addEventListener("focusin", contain);
    return () => {
      document.removeEventListener("focusin", contain);
      saved.forEach(([node, value]) => {
        node.inert = value;
      });
    };
  }, [isolateBackground]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    (
      el.querySelector<HTMLElement>(".editor input") ??
      el.querySelector<HTMLElement>("button,input,select")
    )?.focus();
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        Array.from(document.querySelectorAll('[role="dialog"]')).at(-1) !== el
      )
        return;
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
      }
      if (e.key === "Tab") {
        const nodes = [
          ...el.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),select,textarea,a,[tabindex="0"]',
          ),
        ].filter((n) => n.getClientRects().length);
        if (!nodes.length) {
          e.preventDefault();
          return;
        }
        if (e.shiftKey && document.activeElement === nodes[0]) {
          e.preventDefault();
          nodes.at(-1)?.focus();
        } else if (!e.shiftKey && document.activeElement === nodes.at(-1)) {
          e.preventDefault();
          nodes[0].focus();
        }
      }
    }
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (previous?.isConnected) previous.focus();
    };
  }, []);
  return (
    <div
      className={`modal-backdrop ${className === "drawer-dialog" ? "drawer-backdrop" : ""}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        className={`dialog ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="dialog-heading">
          <h2>{title}</h2>
          <button aria-label="关闭对话框" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        {error && (
          <p className="inline-error" role="alert">
            {error}
          </p>
        )}
        {children}
      </div>
    </div>
  );
}
