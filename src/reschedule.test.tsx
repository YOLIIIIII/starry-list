import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { defaults, displayTasks, type Snapshot, type Task } from "./domain";
import { makeTask } from "./test-fixtures";
const backend = vi.hoisted(() => ({
  data: null as Snapshot | null,
  fail: false,
  wait: null as Promise<void> | null,
}));
vi.mock("./platform", () => ({
  prepareWindow: vi.fn(async () => {}),
  applyFrost: vi.fn(async () => false),
  setTop: vi.fn(),
  windowAction: vi.fn(),
  repository: {
    load: vi.fn(async () => structuredClone(backend.data)),
    saveTask: vi.fn(async (t: Task) => {
      if (backend.fail) throw new Error("磁盘错误");
      backend.data!.tasks = backend.data!.tasks.map((x) =>
        x.id === t.id ? t : x,
      );
    }),
    reviseTask: vi.fn(async (expected: Task, candidate: Task) => {
      if (backend.wait) await backend.wait;
      if (backend.fail) throw new Error("磁盘错误");
      const { memoryMove } = await import("./test-move-fixture");
      return memoryMove(backend.data!, expected, candidate);
    }),
    undoMove: vi.fn(async (r) => {
      if (backend.fail) throw new Error("撤销写入失败");
      const { memoryUndo } = await import("./test-move-fixture");
      return memoryUndo(backend.data!, r);
    }),
    saveSettings: vi.fn(async (settings) => {
      backend.data!.settings = settings;
    }),
    deleteTask: vi.fn(),
    reorder: vi.fn(),
    saveMark: vi.fn(),
    exportBackup: vi.fn(),
    readBackup: vi.fn(),
    importBackup: vi.fn(),
  },
}));
import { store } from "./store";
import { repository } from "./platform";
import { quickDates, DateControl } from "./task-date";
import App from "./App";

beforeEach(async () => {
  backend.fail = false;
  backend.wait = null;
  backend.data = {
    tasks: [
      makeTask({ date: "2026-12-06", title: "周末计划" }),
      makeTask({ id: "b", date: "2026-12-07", sort_order: 4 }),
      makeTask({ id: "c", date: "2026-12-07", sort_order: 7, completed: true }),
    ],
    categories: [],
    day_marks: [],
    settings: { ...defaults, active_view: "focus" },
  };
  vi.useRealTimers();
  vi.clearAllMocks();
  await act(async () => store.load());
});
afterEach(cleanup);
async function openQuick() {
  render(<App />);
  await screen.findByRole("button", { name: "统筹总览" });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "统筹总览" }));
  });
  await screen.findByRole("button", { name: "选择 2026-12-06" });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "选择 2026-12-06" }));
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "专注编辑" }));
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "调整日期" }));
  });
  return screen.findByRole("dialog", { name: "调整任务日期" });
}
describe("SL-018-A local calendar rules", () => {
  it("task-relative offsets and next natural Monday cover year/leap boundaries", () => {
    expect(quickDates("2024-03-01", "2026-12-06").map((x) => x[1])).toEqual([
      "2024-02-29",
      "2024-03-02",
      "2026-12-06",
      "2026-12-07",
      "2026-12-07",
    ]);
    expect(quickDates("2026-12-31", "2026-12-07").at(-1)?.[1]).toBe(
      "2026-12-14",
    );
    expect(quickDates("2026-12-31", "2026-12-31")[1][1]).toBe("2027-01-01");
  });
  it("calendar arrows move focus, Enter/click selects without submitting", () => {
    const change = vi.fn();
    render(<DateControl value="2024-02-29" onChange={change} expanded />);
    fireEvent.keyDown(screen.getByRole("button", { name: /2024年2月29日/ }), {
      key: "ArrowRight",
    });
    expect(change).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /2024年3月1日/ }),
    );
    fireEvent.keyDown(document.activeElement!, { key: "PageUp" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /2024年2月1日/ }),
    );
    fireEvent.keyDown(document.activeElement!, { key: "PageDown" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /2024年3月1日/ }),
    );
    fireEvent.click(screen.getByRole("button", { name: /2024年3月1日/ }));
    expect(change).toHaveBeenCalledWith("2024-03-01");
  });
});
describe("SL-018-A guarded UI", () => {
  it("previews before confirmation; same date disabled; moves to target group end and undo", async () => {
    const d = await openQuick();
    const confirm = within(d).getByRole("button", { name: "确认调整" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(d).getByRole("button", { name: "推迟一天" }));
    expect(backend.data!.tasks[0].date).toBe("2026-12-06");
    fireEvent.click(confirm);
    await screen.findByRole("status", { name: "已调整日期 周末计划" });
    expect(backend.data!.tasks.find((t) => t.id === "a")).toMatchObject({
      date: "2026-12-07",
      sort_order: 5,
      completed: false,
    });
    expect(
      displayTasks(
        backend.data!.tasks.filter((t) => t.date === "2026-12-07"),
      ).map((t) => t.id),
    ).toEqual(["b", "a", "c"]);
    expect(screen.queryByRole("region", { name: "任务详情阅读" })).toBeNull();
    backend.fail = true;
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    await within(
      screen.getByRole("status", { name: "已调整日期 周末计划" }),
    ).findByRole("alert");
    expect(backend.data!.tasks.find((t) => t.id === "a")!.date).toBe(
      "2026-12-07",
    );
    backend.fail = false;
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    await waitFor(() =>
      expect(backend.data!.tasks.find((t) => t.id === "a")!.date).toBe(
        "2026-12-06",
      ),
    );
  });
  it("failure keeps target, retry and rapid confirmation use one write", async () => {
    const d = await openQuick();
    fireEvent.click(within(d).getByRole("button", { name: "提前一天" }));
    backend.fail = true;
    fireEvent.click(within(d).getByRole("button", { name: "确认调整" }));
    await within(d).findByRole("alert");
    expect(backend.data!.tasks[0].date).toBe("2026-12-06");
    backend.fail = false;
    let release!: () => void;
    backend.wait = new Promise<void>((r) => (release = r));
    fireEvent.click(within(d).getByRole("button", { name: "确认调整" }));
    fireEvent.click(within(d).getByRole("button", { name: "正在调整…" }));
    await act(async () => release());
    expect(vi.mocked(repository.reviseTask).mock.calls.length).toBe(2);
    await waitFor(() =>
      expect(backend.data!.tasks.find((t) => t.id === "a")!.date).toBe(
        "2026-12-05",
      ),
    );
  });
  it("compound editor cancel writes nothing; save and undo keep edited text", async () => {
    const d = await openQuick();
    fireEvent.click(within(d).getByRole("button", { name: "取消" }));
    if (!screen.queryByRole("button", { name: "编辑" }))
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "周末计划" })),
      );
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    let editor = await screen.findByRole("dialog", { name: "编辑任务" });
    fireEvent.change(within(editor).getByLabelText("任务日期"), {
      target: { value: "2027-01-01" },
    });
    fireEvent.change(within(editor).getByLabelText("任务标题"), {
      target: { value: "新计划" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "取消" }));
    fireEvent.click(screen.getByRole("button", { name: "放弃修改" }));
    expect(backend.data!.tasks[0].date).toBe("2026-12-06");
    fireEvent.click(screen.getByRole("button", { name: "编辑" }));
    editor = await screen.findByRole("dialog", { name: "编辑任务" });
    fireEvent.change(within(editor).getByLabelText("任务日期"), {
      target: { value: "2027-01-01" },
    });
    fireEvent.change(within(editor).getByLabelText("任务标题"), {
      target: { value: "新计划" },
    });
    fireEvent.click(within(editor).getByRole("button", { name: "保存并收起" }));
    await screen.findByRole("status", { name: "已调整日期 新计划" });
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    await waitFor(() =>
      expect(backend.data!.tasks.find((t) => t.id === "a")).toMatchObject({
        date: "2026-12-06",
        title: "新计划",
      }),
    );
  });
  it("undo refuses later changes and preserves current data", async () => {
    const d = await openQuick();
    fireEvent.click(within(d).getByRole("button", { name: "推迟一天" }));
    fireEvent.click(within(d).getByRole("button", { name: "确认调整" }));
    await screen.findByRole("status", { name: "已调整日期 周末计划" });
    await act(async () => store.patchTask("a", { title: "后来改过" }));
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    await screen.findByText(/无法安全撤销/);
    expect(backend.data!.tasks.find((t) => t.id === "a")).toMatchObject({
      date: "2026-12-07",
      title: "后来改过",
    });
  });
});

describe("SL-018-A row entry refinement", () => {
  it.each([false, true])(
    "direct row entry keeps details closed and cancel restores focus (completed=%s)",
    async (completed) => {
      backend.data!.tasks[0].completed = completed;
      await act(async () => store.load());
      const d = await openQuick();
      expect(screen.queryByRole("region", { name: "任务详情阅读" })).toBeNull();
      fireEvent.click(within(d).getByRole("button", { name: "取消" }));
      expect(backend.data!.tasks[0].date).toBe("2026-12-06");
      const entry = screen.getByRole("button", {
        name: "调整日期",
      });
      expect(entry.getAttribute("title")).toBe("调整日期");
      await act(async () =>
        fireEvent.click(screen.getByRole("button", { name: "周末计划" })),
      );
      expect(
        within(
          screen.getByRole("region", { name: "任务详情阅读" }),
        ).queryByRole("button", { name: "调整日期" }),
      ).toBeNull();
      expect(screen.getAllByRole("button", { name: "调整日期" })).toHaveLength(
        1,
      );
    },
  );
});
