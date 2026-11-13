import { beforeEach, expect, it, vi } from "vitest";
const native = vi.hoisted(() => ({
  invoke: vi.fn(),
  win: {
    isMaximized: vi.fn(),
    minimize: vi.fn(),
    startResizeDragging: vi.fn(),
  },
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: native.invoke,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => native.win,
}));
import { prepareWindow, windowAction, resizeWindow } from "./platform";
beforeEach(() => {
  native.invoke.mockReset();
  native.win.isMaximized.mockReset().mockResolvedValue(true);
  native.win.minimize.mockReset();
  native.win.startResizeDragging.mockReset();
});
it("minimize and resize request ordinary mode before framework style mutations", async () => {
  native.invoke.mockResolvedValue(null);
  await windowAction("minimize");
  expect(native.invoke).toHaveBeenCalledWith("window_host", {
    action: "ordinary-operation",
  });
  expect(native.invoke.mock.invocationCallOrder[0]).toBeLessThan(
    native.win.minimize.mock.invocationCallOrder[0],
  );
  await resizeWindow("East");
  expect(native.win.startResizeDragging).toHaveBeenCalledWith("East");
});
it("a failed native ordinary-mode restore prevents minimize/resize", async () => {
  native.invoke.mockRejectedValue(Error("native restore failed"));
  await expect(windowAction("minimize")).rejects.toThrow(
    "native restore failed",
  );
  expect(native.win.minimize).not.toHaveBeenCalled();
  await expect(resizeWindow("East")).rejects.toThrow();
  expect(native.win.startResizeDragging).not.toHaveBeenCalled();
});
it("an already prepared desktop HWND never restores window state, top or show again", async () => {
  native.invoke.mockResolvedValue({ shouldPrepare: false });
  await prepareWindow(false);
  expect(native.invoke.mock.calls).toEqual([
    ["window_host", { action: "prepare" }],
  ]);
  expect(native.win.isMaximized).not.toHaveBeenCalled();
});
it("startup finishes window-state/top before show and records readiness last", async () => {
  native.invoke.mockImplementation(async (_cmd, args) =>
    args?.action === "prepare" ? { shouldPrepare: true } : null,
  );
  await prepareWindow(true);
  expect(native.invoke.mock.calls).toEqual([
    ["window_host", { action: "prepare" }],
    ["window_host", { action: "restore-window-state" }],
    ["window_host", { action: "top", top: true }],
    ["window_host", { action: "show" }],
    ["window_host", { action: "ready" }],
  ]);
});
it("a failing restore still shows the ordinary window and reports readiness, without swallowing the error", async () => {
  native.invoke.mockImplementation(async (cmd, args) => {
    if (args?.action === "prepare") return { shouldPrepare: true };
    if (cmd === "window_host" && args?.action === "restore-window-state")
      throw Error("restore failed");
  });
  await expect(prepareWindow(false)).rejects.toThrow("restore failed");
  expect(native.invoke.mock.calls.slice(-2)).toEqual([
    ["window_host", { action: "show" }],
    ["window_host", { action: "ready" }],
  ]);
});
