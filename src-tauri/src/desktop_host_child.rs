//! R8 development coordinator. The validated R7 native transition lives in desktop_child.
//! UI thread only for mutations; native state, not a mode flag, decides success.
use crate::desktop_child::{self as native, Host as NativeHost, H};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    io::Write,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex, OnceLock,
    },
};
use tauri::Manager;
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};
#[derive(Default)]
struct Host {
    native: NativeHost,
    ready: bool,
    preparing: bool,
    top_before: Option<bool>,
    topology: Vec<String>,
    notice: String,
    last_error: String,
    requested: &'static str,
    history: VecDeque<Value>,
}
static HOST: OnceLock<Mutex<Host>> = OnceLock::new();
static ACTIVE: AtomicBool = AtomicBool::new(false);
static STOPPING: AtomicBool = AtomicBool::new(false);
pub fn begin_shutdown() {
    STOPPING.store(true, Ordering::SeqCst);
}
fn host() -> &'static Mutex<Host> {
    HOST.get_or_init(|| Mutex::new(Host::default()))
}
pub fn enabled() -> bool {
    std::env::var("STARRY_LIST_DESKTOP_HOST").as_deref() == Ok("1")
        && std::env::var_os("STARRY_LIST_TEST_DATA_DIR")
            .is_some_and(|p| std::path::PathBuf::from(p).is_absolute())
}
pub fn active() -> bool {
    ACTIVE.load(Ordering::SeqCst)
}
fn hwnd(w: &tauri::WebviewWindow) -> Result<H, String> {
    let h = w.hwnd().map(|h| h.0).map_err(|e| e.to_string())?;
    native::verify_owned(h)?;
    Ok(h)
}
fn topology(w: &tauri::WebviewWindow) -> Result<Vec<String>, String> {
    let mut v = w
        .available_monitors()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|m| {
            format!(
                "{:?}/{:?}/{}",
                m.position(),
                m.work_area(),
                m.scale_factor()
            )
        })
        .collect::<Vec<_>>();
    v.sort();
    Ok(v)
}
fn fit_position(x: i32, y: i32, width: u32, height: u32, area: (i32, i32, u32, u32)) -> (i32, i32) {
    let (l, t, w, h) = area;
    (
        x.clamp(l, l + (w.saturating_sub(width)) as i32),
        y.clamp(t, t + (h.saturating_sub(height)) as i32),
    )
}
fn ensure_visible(w: &tauri::WebviewWindow) -> Result<(), String> {
    let pos = w.outer_position().map_err(|e| e.to_string())?;
    let size = w.outer_size().map_err(|e| e.to_string())?;
    let monitors = w.available_monitors().map_err(|e| e.to_string())?;
    if monitors.iter().any(|m| {
        let a = m.work_area();
        pos.x >= a.position.x
            && pos.y >= a.position.y
            && pos.x as i64 + size.width as i64 <= a.position.x as i64 + a.size.width as i64
            && pos.y as i64 + size.height as i64 <= a.position.y as i64 + a.size.height as i64
    }) {
        return Ok(());
    }
    let m = monitors
        .iter()
        .find(|m| {
            let a = m.work_area();
            pos.x >= a.position.x
                && pos.y >= a.position.y
                && pos.x < a.position.x + a.size.width as i32
                && pos.y < a.position.y + a.size.height as i32
        })
        .or_else(|| monitors.first())
        .ok_or("没有可用显示器，保留普通 HWND 待 Recover")?;
    let a = m.work_area();
    let (x, y) = fit_position(
        pos.x,
        pos.y,
        size.width,
        size.height,
        (a.position.x, a.position.y, a.size.width, a.size.height),
    );
    w.set_position(tauri::PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())
}
fn persist(w: &tauri::WebviewWindow, s: &Host) -> Result<(), String> {
    if !enabled() || !s.ready || active() || s.native.active() {
        return Ok(());
    }
    let h = hwnd(w)?;
    if !native::live(h as usize) {
        return Err("拒绝保存失效 HWND 的窗口状态".into());
    }
    let v = s.native.status(h);
    if v["child"] != false || v["owner"] != "0x0" {
        return Err("拒绝保存非普通窗口坐标".into());
    }
    w.app_handle()
        .save_window_state(StateFlags::POSITION | StateFlags::SIZE | StateFlags::MAXIMIZED)
        .map_err(|e| e.to_string())
}
fn notify(w: &tauri::WebviewWindow) {
    let _ = w.with_webview(|v| {
        let result = unsafe { v.controller().NotifyParentWindowPositionChanged() };
        if let Err(e) = result {
            eprintln!("SL006 R8 WebView2 ancestor notification: {e}");
        }
    });
}
fn snapshot(w: &tauri::WebviewWindow, s: &Host) -> Result<Value, String> {
    let h = hwnd(w)?;
    let mut v = s.native.status(h);
    let actual = if active() && !s.native.active() {
        "inconsistent"
    } else if v["modeActual"] == "child" {
        "desktop"
    } else if v["modeActual"] == "normal" {
        if v["topmost"] == true {
            "top"
        } else {
            "normal"
        }
    } else {
        "inconsistent"
    };
    v["revision"] = "SL-006-B1-R8".into();
    v["identifier"] = w.app_handle().config().identifier.clone().into();
    v["enabled"] = enabled().into();
    v["ready"] = s.ready.into();
    v["desktop"] = (actual == "desktop").into();
    v["modeActual"] = actual.into();
    v["modeRequested"] = if s.requested.is_empty() {
        "normal"
    } else {
        s.requested
    }
    .into();
    v["recoveryPending"] = active().into();
    v["bottomApiApplied"] = false.into();
    v["bottomRequested"] = false.into();
    v["bottomReleased"] = true.into();
    v["ownerVerified"] = (v["owner"] == "0x0").into();
    v["windowVisible"] = v["visible"].clone();
    v["minimized"] = v["iconic"].clone();
    v["regionActive"] = native::region_active(h)?.into();
    v["placement"] = native::window_state(h);
    v["notice"] = s.notice.clone().into();
    v["lastError"] = s.last_error.clone().into();
    v["previousTop"] = s.top_before.into();
    v["frameworkTop"] = w.is_always_on_top().map_err(|e| e.to_string())?.into();
    Ok(v)
}
fn record(w: &tauri::WebviewWindow, s: &mut Host, stage: &str) {
    if !enabled() {
        return;
    }
    let mut v = snapshot(w, s).unwrap_or_else(|e| json!({"error":e}));
    v["stage"] = stage.into();
    v["unixMs"] = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .to_string()
        .into();
    if s.history.len() >= 24 {
        s.history.pop_front();
    }
    s.history.push_back(v.clone());
    if let Some(dir) = std::env::var_os("STARRY_LIST_TEST_DATA_DIR") {
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(std::path::PathBuf::from(dir).join("sl006-host-diagnostics.jsonl"))
        {
            let _ = writeln!(f, "{v}");
        }
    }
}
pub fn observe(w: &tauri::WebviewWindow, stage: &str) {
    if let Ok(mut s) = host().try_lock() {
        record(w, &mut s, stage);
    }
}
fn restore(w: &tauri::WebviewWindow, s: &mut Host) -> Result<(), String> {
    let result = s.native.restore(hwnd(w)?);
    result?;
    if let Some(top) = s.top_before {
        // Update Tao's preference, then synchronously restore our ordinary Z
        // band: a raw EXSTYLE restore alone is not a topmost-band operation.
        w.set_always_on_top(top).map_err(|e| e.to_string())?;
        native::sync_normal_topmost(hwnd(w)?, top)?;
        if s.native.status(hwnd(w)?)["topmost"] != top {
            return Err("恢复置顶后的原生回读失败；请返回普通窗口重试".into());
        }
        s.top_before = None;
    }
    ACTIVE.store(false, Ordering::SeqCst);
    s.topology.clear();
    notify(w);
    persist(w, s)
}
fn enter(w: &tauri::WebviewWindow, s: &mut Host, inject: bool) -> Result<(), String> {
    if !s.ready {
        return Err("请等待普通窗口准备完成".into());
    }
    if s.native.active() {
        return s.native.check(hwnd(w)?);
    }
    if active() {
        return Err("前次恢复尚未完成，请先返回普通窗口重试".into());
    }
    if w.is_maximized().map_err(|e| e.to_string())?
        || w.is_fullscreen().map_err(|e| e.to_string())?
    {
        return Err("请先还原普通窗口大小，再进入 Child 桌面".into());
    }
    persist(w, s)?;
    s.topology = topology(w)?;
    s.top_before = Some(
        s.native.status(hwnd(w)?)["topmost"]
            .as_bool()
            .ok_or("无法读取原生置顶状态")?,
    );
    ACTIVE.store(true, Ordering::SeqCst);
    let result = (|| {
        w.set_always_on_top(false).map_err(|e| e.to_string())?;
        native::sync_normal_topmost(hwnd(w)?, false)?;
        s.native.enter(hwnd(w)?, inject)
    })();
    if let Err(e) = result {
        let rollback = restore(w, s);
        s.last_error = format!("进入 Child 失败：{e}；回滚：{rollback:?}");
        record(w, s, "enter-failed-after-rollback");
        return Err(s.last_error.clone());
    }
    notify(w);
    s.last_error.clear();
    s.notice.clear();
    Ok(())
}
pub fn action(w: &tauri::WebviewWindow, action: &str) -> Result<Value, String> {
    if w.label() != "main" {
        return Err("仅支持主窗口".into());
    }
    hwnd(w)?;
    // Win32/COM may reenter window callbacks on this same UI thread. Never
    // block that thread waiting for the transition it is currently executing.
    let mut s = host()
        .try_lock()
        .map_err(|_| "Child 窗口转换进行中，请稍后重试")?;
    match action {
        "prepare" => {
            let allow = !s.ready && !s.preparing && !active();
            if allow {
                s.preparing = true;
            }
            let mut v = snapshot(w, &s)?;
            v["shouldPrepare"] = allow.into();
            return Ok(v);
        }
        "ready" => {
            s.ready = true;
            s.preparing = false;
            persist(w, &s)?;
            record(w, &mut s, "prepare-completed");
        }
        "restore-window-state" => {
            if active() || s.ready || !s.preparing {
                return Err("窗口状态恢复仅允许普通窗口初始化阶段".into());
            }
            w.restore_state(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .map_err(|e| e.to_string())?;
        }
        "enter" if enabled() => {
            s.requested = "desktop";
            record(w, &mut s, "enter-requested");
            enter(w, &mut s, false)?;
            record(w, &mut s, "enter-completed");
        }
        "test-rollback" if enabled() => enter(w, &mut s, true)?,
        "normal" | "rescue" | "ordinary-operation" => {
            s.requested = "normal";
            restore(w, &mut s)?;
            if action == "rescue" {
                w.unminimize().map_err(|e| e.to_string())?;
                w.show().map_err(|e| e.to_string())?;
                ensure_visible(w)?;
                persist(w, &s)?;
            }
            record(w, &mut s, "normal-restored");
        }
        "show" => {
            if s.native.active() {
                s.native.check(hwnd(w)?)?;
            } else {
                w.show().map_err(|e| e.to_string())?;
            }
        }
        "region" if enabled() && s.native.active() => {
            native::test_full_region(hwnd(w)?)?;
            s.notice = "完整区域设置/回读/清除完成；无动态穿透掩码".into();
        }
        "before-win-d" | "after-win-d" if enabled() => record(w, &mut s, action),
        "status" => {
            if s.native.active() {
                if let Err(e) = s.native.check(hwnd(w)?) {
                    let rollback = restore(w, &mut s);
                    s.last_error = format!("原生状态失配：{e}；回滚：{rollback:?}");
                    record(w, &mut s, "mismatch-rollback");
                    return Err(s.last_error.clone());
                }
            }
        }
        "test-destroy" if enabled() => {
            w.destroy().map_err(|e| e.to_string())?;
            return Ok(Value::Null);
        }
        "test-display-change" if enabled() && s.native.active() => {
            s.topology.push("injected topology mismatch".into());
        }
        "test-style-drift" if enabled() && s.native.active() => {
            native::test_style_drift(hwnd(w)?)?;
            record(w, &mut s, "injected-style-drift");
            let rollback = restore(w, &mut s);
            s.last_error = format!("测试注入样式失配，回滚：{rollback:?}");
            return Err(s.last_error.clone());
        }
        _ => return Err("开发 Child 宿主入口未启用或操作不支持".into()),
    }
    let mut v = snapshot(w, &s)?;
    v["history"] = s.history.iter().cloned().collect::<Vec<_>>().into();
    Ok(v)
}
pub fn setup(app: &tauri::AppHandle) -> Result<(), String> {
    if !enabled() {
        return Ok(());
    }
    tauri::WebviewWindowBuilder::new(
        app,
        "sl006-recovery",
        tauri::WebviewUrl::External("about:blank".parse().unwrap()),
    )
    .visible(false)
    .skip_taskbar(true)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}
pub fn tick_app(app: &tauri::AppHandle) {
    if !enabled() || STOPPING.load(Ordering::SeqCst) {
        return;
    }
    let Ok(mut s) = host().try_lock() else {
        return;
    };
    let w = app.get_webview_window("main");
    if w.as_ref()
        .and_then(|w| hwnd(w).ok())
        .is_none_or(|h| !native::live(h as usize))
    {
        s.native.abandon_destroyed();
        ACTIVE.store(false, Ordering::SeqCst);
        s.ready = false;
        s.requested = "normal";
        s.preparing = false;
        s.top_before = None;
        s.notice =
            "主 HWND 已失效；已回退重建普通窗口。未保存的编辑草稿可能丢失，已保存任务仍在。".into();
        if let Some(cfg) = app.config().app.windows.iter().find(|c| c.label == "main") {
            if let Err(e) =
                tauri::WebviewWindowBuilder::from_config(app, cfg).and_then(|b| b.build())
            {
                s.last_error = format!("普通主窗重建失败：{e}，可用 Recover 重试");
            }
        }
        return;
    }
    let w = w.unwrap();
    let Ok(h) = hwnd(&w) else {
        return;
    };
    if !s.native.active() {
        return;
    }
    let reason = if topology(&w).ok().as_ref() != Some(&s.topology) {
        Some("显示器/缩放拓扑改变，回到普通模式".into())
    } else {
        s.native.health_reason(h)
    };
    if let Some(reason) = reason {
        s.requested = "normal";
        let result = restore(&w, &mut s)
            .and_then(|_| ensure_visible(&w))
            .and_then(|_| persist(&w, &s));
        s.notice = format!("安全回退：{reason}；{result:?}");
        if let Err(e) = result {
            s.last_error = e;
        }
        record(&w, &mut s, "safety-restored");
    } else {
        record(&w, &mut s, "delayed-sample");
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recovery_fits_negative_monitor_and_oversize_windows() {
        assert_eq!(
            fit_position(-3000, -200, 900, 600, (-1920, 0, 1920, 1080)),
            (-1920, 0)
        );
        assert_eq!(
            fit_position(5000, 9000, 4000, 3000, (0, 0, 1280, 720)),
            (0, 0)
        );
        assert_eq!(
            fit_position(500, 100, 700, 600, (0, 0, 1920, 1080)),
            (500, 100)
        );
    }
}
