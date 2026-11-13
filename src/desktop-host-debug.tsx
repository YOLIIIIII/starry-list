import { useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
type Status = { enabled: boolean; ready: boolean; desktop: boolean } & Record<
  string,
  unknown
>;
export function DesktopHostDebug() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    const refresh = () =>
      void invoke<Status>("window_host", { action: "status" })
        .then((s) => {
          if (alive) setStatus(s);
          if (!s.enabled) clearInterval(timer);
        })
        .catch((e) => {
          if (alive) {
            setError(String(e));
            setStatus((previous) =>
              previous
                ? {
                    ...previous,
                    desktop: false,
                    modeActual: "verification-failed",
                  }
                : previous,
            );
          }
        });
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  if (!status?.enabled) return null;
  async function act(action: string) {
    setBusy(true);
    setError("");
    try {
      setStatus(await invoke<Status>("window_host", { action }));
    } catch (e) {
      setError(String(e));
      setStatus((previous) =>
        previous
          ? { ...previous, desktop: false, modeActual: "verification-failed" }
          : previous,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {typeof status.notice === "string" && status.notice && (
        <p role="alert">{status.notice}</p>
      )}
      <details
        style={{
          flexShrink: 0,
          maxHeight: "30vh",
          overflow: "auto",
          padding: "4px 12px",
          background: "#f8f3ff",
          color: "#302640",
        }}
      >
        <summary>SL-006-B1 开发验证（120 秒自动返回）</summary>
        <p role="status">
          请求：{String(status.modeRequested)} / 实际：
          {String(status.modeActual)}
          （R8 · Child）
        </p>
        {typeof status.lastError === "string" && status.lastError && (
          <p role="alert">{status.lastError}</p>
        )}
        <p>完整日历区域；尚未支持透明区域穿透。置顶操作会先退出桌面模式。</p>
        <button
          disabled={busy || !status.ready}
          onClick={() => void act("enter")}
        >
          进入桌面
        </button>{" "}
        <button disabled={busy} onClick={() => void act("normal")}>
          返回普通窗口
        </button>{" "}
        <button
          disabled={busy || !status.desktop}
          onClick={() => void act("region")}
        >
          验证完整区域接口
        </button>{" "}
        <button disabled={busy} onClick={() => void act("status")}>
          刷新状态
        </button>
        <button disabled={busy} onClick={() => void act("before-win-d")}>
          记录 Win+D 前
        </button>{" "}
        <button disabled={busy} onClick={() => void act("after-win-d")}>
          记录 Win+D 后
        </button>
        <p>
          每秒原生采样保存在独立测试目录 sl006-host-diagnostics.jsonl；120
          秒到期会返回普通模式。
        </p>
        {error && <p role="alert">{error}</p>}
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>
          {JSON.stringify(status, null, 2)}
        </pre>
      </details>
    </>
  );
}
