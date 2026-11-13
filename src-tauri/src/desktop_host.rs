//! B1: own top-level HWND only. All calls are serialized on the UI thread.
use std::{collections::VecDeque, ffi::c_void, io::Write, ptr, sync::Mutex, time::Instant};
use tauri::Manager;
type Handle = *mut c_void;
const OWNER: i32 = -8;
const STYLE: i32 = -16;
const EXSTYLE: i32 = -20;
const MIN: isize = 0x20000;
const TOOL: isize = 0x80;
const APP: isize = 0x40000;
#[link(name = "user32")]
extern "system" {
    fn GetTopWindow(h: Handle) -> Handle;
    fn GetForegroundWindow() -> Handle;
    fn CreateWindowExW(
        ex: u32,
        class: *const u16,
        title: *const u16,
        style: u32,
        x: i32,
        y: i32,
        w: i32,
        h: i32,
        parent: Handle,
        menu: Handle,
        instance: Handle,
        param: Handle,
    ) -> Handle;
    fn DestroyWindow(h: Handle) -> i32;
    fn FindWindowW(class: *const u16, title: *const u16) -> Handle;
    fn GetClassNameW(h: Handle, name: *mut u16, count: i32) -> i32;
    fn GetWindowLongPtrW(h: Handle, index: i32) -> isize;
    fn SetWindowLongPtrW(h: Handle, index: i32, value: isize) -> isize;
    fn IsWindow(h: Handle) -> i32;
    fn IsIconic(h: Handle) -> i32;
    fn IsWindowVisible(h: Handle) -> i32;
    fn GetWindow(h: Handle, command: u32) -> Handle;
    fn SetWindowPos(
        h: Handle,
        after: Handle,
        x: i32,
        y: i32,
        w: i32,
        height: i32,
        flags: u32,
    ) -> i32;
    fn GetWindowRgn(h: Handle, r: Handle) -> i32;
    fn SetWindowRgn(h: Handle, r: Handle, redraw: i32) -> i32;
    fn GetWindowRect(h: Handle, rect: *mut Rect) -> i32;
}
#[link(name = "gdi32")]
extern "system" {
    fn CreateRectRgn(l: i32, t: i32, r: i32, b: i32) -> Handle;
    fn DeleteObject(h: Handle) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn SetLastError(error: u32);
    fn GetLastError() -> u32;
}
#[repr(C)]
#[derive(Default)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}
struct Region(Handle);
impl Drop for Region {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                DeleteObject(self.0);
            }
        }
    }
}
impl Region {
    fn rect(w: i32, h: i32) -> Result<Self, String> {
        let r = unsafe { CreateRectRgn(0, 0, w, h) };
        if r.is_null() {
            Err(error("CreateRectRgn"))
        } else {
            Ok(Self(r))
        }
    }
    fn transfer(mut self, hwnd: Handle) -> Result<(), String> {
        check(unsafe { SetWindowRgn(hwnd, self.0, 1) }, "SetWindowRgn")?;
        self.0 = ptr::null_mut(); // Windows owns HRGN only on success.
        Ok(())
    }
}
fn error(op: &str) -> String {
    format!("{op}: Win32 error {}", unsafe { GetLastError() })
}
fn check(result: i32, op: &str) -> Result<(), String> {
    if result == 0 {
        Err(error(op))
    } else {
        Ok(())
    }
}
fn get(h: Handle, index: i32) -> Result<isize, String> {
    unsafe {
        SetLastError(0);
    }
    let value = unsafe { GetWindowLongPtrW(h, index) };
    if value == 0 && unsafe { GetLastError() } != 0 {
        Err(error("GetWindowLongPtrW"))
    } else {
        Ok(value)
    }
}
fn set(h: Handle, index: i32, value: isize) -> Result<(), String> {
    unsafe {
        SetLastError(0);
    }
    let old = unsafe { SetWindowLongPtrW(h, index, value) };
    if old == 0 && unsafe { GetLastError() } != 0 {
        return Err(error("SetWindowLongPtrW"));
    }
    if get(h, index)? != value {
        return Err(format!("窗口回读不一致 index={index}"));
    }
    Ok(())
}
fn refresh(h: Handle) -> Result<(), String> {
    check(
        unsafe { SetWindowPos(h, ptr::null_mut(), 0, 0, 0, 0, 0x237) },
        "style refresh",
    )
}
fn class(h: Handle) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), 256) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}
fn hwnd(w: &tauri::WebviewWindow) -> Result<Handle, String> {
    let h = w.hwnd().map_err(|e| e.to_string())?.0 as Handle;
    check(unsafe { IsWindow(h) }, "own HWND lifetime")?;
    Ok(h)
}
struct Saved {
    hwnd: usize,
    owner: isize,
    exstyle: isize,
    minimizable: bool,
    top: bool,
    host: usize,
    since: Instant,
}
#[derive(Default)]
struct Host {
    saved: Option<Saved>,
    ready: bool,
    notice: String,
    preparing: bool,
    requested: String,
    last_error: String,
    history: VecDeque<serde_json::Value>,
    bottom_applied: bool,
    helpers: Vec<usize>,
}
static HOST: Mutex<Host> = Mutex::new(Host {
    saved: None,
    ready: false,
    notice: String::new(),
    preparing: false,
    requested: String::new(),
    last_error: String::new(),
    history: VecDeque::new(),
    bottom_applied: false,
    helpers: Vec::new(),
});
pub fn enabled() -> bool {
    std::env::var("STARRY_LIST_DESKTOP_HOST").as_deref() == Ok("1")
        && std::env::var_os("STARRY_LIST_TEST_DATA_DIR")
            .is_some_and(|p| std::path::PathBuf::from(p).is_absolute())
}
pub fn active() -> bool {
    HOST.lock().map_or(true, |s| s.saved.is_some())
}
// Local diagnostic file contains only our HWND/style metadata, never task text.
fn snapshot(w: &tauri::WebviewWindow, s: &Host) -> Result<serde_json::Value, String> {
    let h = hwnd(w)?;
    let style = get(h, STYLE)?;
    let ex = get(h, EXSTYLE)?;
    let owner = unsafe { GetWindow(h, 4) };
    let owner_verified = s.saved.as_ref().map_or(owner.is_null(), |v| {
        owner as usize == v.host && class(owner) == "Progman"
    });
    let minimized = unsafe { IsIconic(h) } != 0;
    let visible = unsafe { IsWindowVisible(h) } != 0;
    let actual = if s.saved.is_some() {
        if s.bottom_applied
            && verify(h, s.saved.as_ref().unwrap().host as Handle).is_ok()
            && !minimized
            && visible
        {
            "desktop"
        } else {
            "inconsistent"
        }
    } else if ex & 8 != 0 {
        "top"
    } else {
        "normal"
    };
    let region = Region::rect(1, 1)?;
    Ok(serde_json::json!({
        "identifier": w.app_handle().config().identifier, "revision": "SL-006-B1-R3",
        "enabled": enabled(), "ready": s.ready, "desktop": actual == "desktop",
        "bottomRequested": s.saved.is_some(), "bottomApiApplied": s.bottom_applied,
        "bottomReleased": s.saved.is_none() && !s.bottom_applied,
        "ownZOrder": own_order(w, s), "foregroundIsMain": unsafe { GetForegroundWindow() } == h,
        "recoveryPending": s.saved.is_some(), "modeRequested": if s.requested.is_empty() { "normal" } else { &s.requested },
        "modeActual": actual, "hwnd": format!("0x{:X}", h as usize), "owner": format!("0x{:X}", owner as usize),
        "ownerClass": class(owner), "ownerVerified": owner_verified, "minimizeBox": style & MIN != 0,
        "toolWindow": ex & TOOL != 0, "appWindow": ex & APP != 0, "minimized": minimized,
        "windowVisible": visible, "topmost": ex & 8 != 0,
        "regionActive": unsafe { GetWindowRgn(h, region.0) } != 0,
        "style": format!("0x{:08X}", style as u32), "exstyle": format!("0x{:08X}", ex as u32),
        "notice": s.notice, "lastError": s.last_error,
        "elapsedSeconds": s.saved.as_ref().map(|v| v.since.elapsed().as_secs())
    }))
}
// Actual order of owned HWNDs only; API flags alone never prove bottom behavior.
fn own_order(w: &tauri::WebviewWindow, s: &Host) -> Vec<serde_json::Value> {
    let mut windows: Vec<(String, usize)> = w
        .app_handle()
        .webview_windows()
        .into_iter()
        .filter_map(|(label, own)| own.hwnd().ok().map(|h| (label, h.0 as usize)))
        .collect();
    windows.extend(
        s.helpers
            .iter()
            .enumerate()
            .map(|(i, h)| (format!("r3-helper-{i}"), *h)),
    );
    let mut result = Vec::new();
    let mut h = unsafe { GetTopWindow(ptr::null_mut()) };
    for rank in 0..10000 {
        if h.is_null() {
            break;
        }
        if let Some((label, _)) = windows.iter().find(|(_, v)| *v == h as usize) {
            result.push(serde_json::json!({"label":label,"rank":rank}));
        }
        h = unsafe { GetWindow(h, 2) };
    }
    result
}
fn record(w: &tauri::WebviewWindow, s: &mut Host, stage: &str) {
    if !enabled() {
        return;
    }
    let mut value = snapshot(w, s).unwrap_or_else(|e| serde_json::json!({"error": e}));
    value["stage"] = stage.into();
    value["unixMs"] = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .to_string()
        .into();
    eprintln!("SL006 {value}");
    if let Some(dir) = std::env::var_os("STARRY_LIST_TEST_DATA_DIR") {
        if let Ok(mut file) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(std::path::PathBuf::from(dir).join("sl006-host-diagnostics.jsonl"))
        {
            let _ = writeln!(file, "{value}");
        }
    }
    if s.history.len() >= 128 {
        s.history.pop_front();
    }
    s.history.push_back(value);
}
pub fn observe(w: &tauri::WebviewWindow, stage: &str) {
    // Native calls may synchronously deliver events while HOST is held.
    if let Ok(mut s) = HOST.try_lock() {
        if stage == "top-applied" {
            if let Ok(ex) = hwnd(w).and_then(|h| get(h, EXSTYLE)) {
                s.requested = if ex & 8 != 0 { "top" } else { "normal" }.into();
            }
        }
        record(w, &mut s, stage);
    }
}
fn validate_or_rollback(w: &tauri::WebviewWindow, s: &mut Host, stage: &str) -> Result<(), String> {
    let Some(v) = &s.saved else {
        return Ok(());
    };
    let h = hwnd(w)?;
    let result = if !s.bottom_applied {
        Err("bottom 请求状态丢失".into())
    } else {
        verify(h, v.host as Handle)
    }
    .and_then(|_| {
        if unsafe { IsIconic(h) } != 0 || unsafe { IsWindowVisible(h) } == 0 {
            Err("桌面主窗口已最小化或不可见".into())
        } else {
            Ok(())
        }
    });
    if let Err(e) = result {
        record(w, s, &format!("{stage}:mismatch-before-rollback"));
        let rollback = restore(w, s);
        s.last_error = format!("{stage}: {e}；已请求回滚：{rollback:?}");
        record(w, s, "mismatch-after-rollback");
        return Err(s.last_error.clone());
    }
    Ok(())
}
fn restore(w: &tauri::WebviewWindow, state: &mut Host) -> Result<(), String> {
    let Some(s) = &state.saved else {
        return Ok(());
    };
    let h = hwnd(w)?;
    if h as usize != s.hwnd {
        return Err("HWND 已更换，拒绝修改其他窗口".into());
    }
    // Attempt every restoration even when an earlier step failed. Retain snapshot
    // on failure so the external rescue / watchdog can retry.
    let mut errors = Vec::new();
    // Release Tao's layer constraint BEFORE Owner/style/top restoration.
    match w.set_always_on_bottom(false) {
        Ok(()) => state.bottom_applied = false,
        Err(e) => errors.push(e.to_string()),
    }
    for result in [
        w.hide().map_err(|e| e.to_string()),
        check(
            unsafe { SetWindowRgn(h, ptr::null_mut(), 1) },
            "clear region",
        ),
        set(
            h,
            OWNER,
            if s.owner == 0 || unsafe { IsWindow(s.owner as Handle) } != 0 {
                s.owner
            } else {
                0
            },
        ),
        w.set_minimizable(s.minimizable).map_err(|e| e.to_string()),
        set(h, EXSTYLE, (s.exstyle & !8) | (get(h, EXSTYLE)? & 8)),
        w.set_always_on_top(s.top).map_err(|e| e.to_string()),
    ] {
        if let Err(e) = result {
            errors.push(e);
        }
    }
    // All Tao mutations, including show, precede the final native restoration.
    for result in [
        w.unminimize().map_err(|e| e.to_string()),
        w.show().map_err(|e| e.to_string()),
        set(h, EXSTYLE, s.exstyle),
        refresh(h),
    ] {
        if let Err(e) = result {
            errors.push(e);
        }
    }
    if (get(h, STYLE)? & MIN != 0) != s.minimizable {
        errors.push("恢复最小化样式回读失败".into());
    }
    if get(h, EXSTYLE)? != s.exstyle {
        errors.push("恢复扩展样式回读失败".into());
    }
    let region = Region::rect(1, 1)?;
    if unsafe { GetWindowRgn(h, region.0) } != 0 {
        errors.push("恢复完整区域失败".into());
    }
    if errors.is_empty() {
        state.saved = None;
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}
fn enter(
    w: &tauri::WebviewWindow,
    state: &mut Host,
    fail_after_bottom: bool,
) -> Result<(), String> {
    if state.saved.is_some() {
        return validate_or_rollback(w, state, "repeat-enter");
    }
    if !state.ready {
        return Err("请等待普通窗口初始化完成".into());
    }
    let h = hwnd(w)?;
    if get(h, STYLE)? & 0x40000000 != 0 {
        return Err("拒绝对子窗口更改 Owner".into());
    }
    let region = Region::rect(1, 1)?;
    if unsafe { GetWindowRgn(h, region.0) } != 0 {
        return Err("已有窗口区域，拒绝覆盖".into());
    }
    let wide: Vec<u16> = "Progman\0".encode_utf16().collect();
    let host = unsafe { FindWindowW(wide.as_ptr(), ptr::null()) };
    if host.is_null() || unsafe { IsWindow(host) } == 0 || class(host) != "Progman" {
        return Err("Progman 不可用".into());
    }
    state.saved = Some(Saved {
        hwnd: h as usize,
        owner: get(h, OWNER)?,
        exstyle: get(h, EXSTYLE)?,
        minimizable: w.is_minimizable().map_err(|e| e.to_string())?,
        top: w.is_always_on_top().map_err(|e| e.to_string())?,
        host: host as usize,
        since: Instant::now(),
    });
    let result = (|| {
        // Unlike the PoC this HWND has already been shown as an ordinary app.
        // Withdraw it before changing Owner/taskbar identity, then show once.
        w.hide().map_err(|e| e.to_string())?;
        w.set_always_on_top(false).map_err(|e| e.to_string())?;
        w.set_minimizable(false).map_err(|e| e.to_string())?;
        w.unminimize().map_err(|e| e.to_string())?;
        set(h, OWNER, host as isize)?;
        w.set_always_on_bottom(true).map_err(|e| e.to_string())?;
        state.bottom_applied = true;
        if fail_after_bottom {
            return Err("B1-R3 隔离验证故障注入：bottom 后中断".into());
        }
        w.show().map_err(|e| e.to_string())?;
        set(h, EXSTYLE, (get(h, EXSTYLE)? | TOOL) & !APP)?;
        refresh(h)?;
        verify(h, host)
    })();
    if let Err(e) = result {
        let rollback = restore(w, state);
        state.last_error = format!("进入失败：{e}；回滚：{rollback:?}");
        record(w, state, "enter-failed-after-rollback");
        return Err(state.last_error.clone());
    }
    Ok(())
}
fn verify(h: Handle, host: Handle) -> Result<(), String> {
    let ex = get(h, EXSTYLE)?;
    if (!host.is_null() && (unsafe { IsWindow(host) } == 0 || class(host) != "Progman"))
        || get(h, OWNER)? != host as isize
        || get(h, STYLE)? & MIN != 0
        || ex & TOOL == 0
        || ex & (APP | 8) != 0
    {
        Err("桌面宿主窗口样式/Owner 回读失败".into())
    } else {
        Ok(())
    }
}
pub fn action(w: &tauri::WebviewWindow, action: &str) -> Result<serde_json::Value, String> {
    if w.label() != "main" {
        return Err("仅支持主窗口".into());
    }
    let mut s = HOST.lock().map_err(|_| "宿主状态锁异常")?;
    match action {
        "prepare" => {
            let allowed = !s.ready && !s.preparing && s.saved.is_none();
            if allowed {
                s.preparing = true;
            }
            record(
                w,
                &mut s,
                if allowed {
                    "prepare-start"
                } else {
                    "prepare-skipped"
                },
            );
            let mut value = snapshot(w, &s)?;
            value["shouldPrepare"] = allowed.into();
            return Ok(value);
        }
        "ready" => {
            s.ready = true;
            s.preparing = false;
            record(w, &mut s, "prepare-completed");
            validate_or_rollback(w, &mut s, "prepare-completed")?;
        }
        "enter" if enabled() => {
            s.requested = "desktop".into();
            s.last_error.clear();
            s.notice.clear();
            record(w, &mut s, "enter-requested");
            enter(w, &mut s, false)?;
            validate_or_rollback(w, &mut s, "enter-completed")?;
            record(w, &mut s, "enter-completed");
        }
        "test-rollback" if enabled() => enter(w, &mut s, true)?,
        "normal" | "rescue" => {
            s.requested = "normal".into();
            restore(w, &mut s)?;
            record(w, &mut s, "normal-restored");
            if action == "rescue" {
                w.unminimize().map_err(|e| e.to_string())?;
                w.show().map_err(|e| e.to_string())?;
                w.set_position(tauri::PhysicalPosition::new(80, 80))
                    .map_err(|e| e.to_string())?;
                w.set_focus().map_err(|e| e.to_string())?;
            }
        }
        "region" if enabled() && s.saved.is_some() => {
            let h = hwnd(w)?;
            let mut rect = Rect::default();
            check(unsafe { GetWindowRect(h, &mut rect) }, "GetWindowRect")?;
            let result = (|| {
                Region::rect(rect.right - rect.left, rect.bottom - rect.top)?.transfer(h)?;
                let copy = Region::rect(1, 1)?;
                check(unsafe { GetWindowRgn(h, copy.0) }, "region read-back")
            })();
            let clear = check(
                unsafe { SetWindowRgn(h, ptr::null_mut(), 1) },
                "clear test region",
            );
            result?;
            clear?;
            s.notice = "完整区域设置/回读/清除完成；没有透明穿透掩码".into();
        }
        "status" => {
            validate_or_rollback(w, &mut s, "status")?;
        }
        "before-win-d" | "after-win-d" if enabled() => {
            record(w, &mut s, action);
            validate_or_rollback(w, &mut s, action)?;
        }
        "show" => {
            w.show().map_err(|e| e.to_string())?;
            record(w, &mut s, "after-show");
            validate_or_rollback(w, &mut s, "after-show")?;
        }
        "test-focus" if enabled() => {
            w.set_focus().map_err(|e| e.to_string())?;
            validate_or_rollback(w, &mut s, "after-test-focus")?;
            record(w, &mut s, "after-test-focus");
        }
        "test-layer-create" if enabled() && s.helpers.is_empty() => {
            let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
            for index in 0..2 {
                let title: Vec<u16> = format!("SL006 R3 synthetic helper {index}\0")
                    .encode_utf16()
                    .collect();
                let h = unsafe {
                    CreateWindowExW(
                        0,
                        class.as_ptr(),
                        title.as_ptr(),
                        0x10cf0000,
                        250 + index * 120,
                        200,
                        350,
                        260,
                        ptr::null_mut(),
                        ptr::null_mut(),
                        ptr::null_mut(),
                        ptr::null_mut(),
                    )
                };
                if h.is_null() {
                    return Err(error("create own test helper"));
                }
                s.helpers.push(h as usize);
            }
        }
        "test-layer-close" if enabled() => {
            for h in s.helpers.drain(..) {
                unsafe {
                    DestroyWindow(h as Handle);
                }
            }
        }
        "test-style-drift" if enabled() && s.saved.is_some() => {
            let h = hwnd(w)?;
            set(h, EXSTYLE, (get(h, EXSTYLE)? | APP) & !TOOL)?;
            validate_or_rollback(w, &mut s, "injected-style-drift")?;
        }
        "test-hide-show" if enabled() && s.saved.is_some() => {
            w.hide().map_err(|e| e.to_string())?;
            w.show().map_err(|e| e.to_string())?;
            record(w, &mut s, "test-hide-show");
            validate_or_rollback(w, &mut s, "test-hide-show")?;
        }
        _ => return Err("开发宿主入口未启用或操作不可用".into()),
    }
    let mut value = snapshot(w, &s)?;
    value["history"] = serde_json::to_value(&s.history).map_err(|e| e.to_string())?;
    Ok(value)
}

pub fn tick(w: &tauri::WebviewWindow) {
    let Ok(mut s) = HOST.lock() else {
        return;
    };
    if s.saved.is_none() {
        return;
    }
    record(w, &mut s, "delayed-sample");
    if validate_or_rollback(w, &mut s, "delayed-sample").is_err() {
        return;
    }
    if s.saved
        .as_ref()
        .is_some_and(|v| v.since.elapsed().as_secs() >= 120)
    {
        let result = restore(w, &mut s);
        s.notice = format!(
            "120 秒开发验证超时，自动恢复：{}",
            match result {
                Ok(()) => "成功".into(),
                Err(e) => e,
            }
        );
        record(w, &mut s, "timeout-restored");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[link(name = "user32")]
    extern "system" {
        fn CreateWindowExW(
            ex: u32,
            class: *const u16,
            title: *const u16,
            style: u32,
            x: i32,
            y: i32,
            w: i32,
            h: i32,
            parent: Handle,
            menu: Handle,
            instance: Handle,
            param: Handle,
        ) -> Handle;
        fn DestroyWindow(h: Handle) -> i32;
    }
    #[link(name = "gdi32")]
    extern "system" {
        fn PtInRegion(h: Handle, x: i32, y: i32) -> i32;
    }
    struct OwnWindow(Handle);
    impl Drop for OwnWindow {
        fn drop(&mut self) {
            unsafe {
                DestroyWindow(self.0);
            }
        }
    }
    fn window() -> OwnWindow {
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        let h = unsafe {
            CreateWindowExW(
                0,
                class.as_ptr(),
                ptr::null(),
                0x80000000,
                0,
                0,
                100,
                100,
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
                ptr::null_mut(),
            )
        };
        assert!(!h.is_null());
        OwnWindow(h)
    }
    #[test]
    fn native_region_transfer_readback_clear_and_failure_cleanup() {
        let w = window(); // Hidden, isolated HWND; no Shell or real calendar clipping.
        for _ in 0..50 {
            Region::rect(40, 100).unwrap().transfer(w.0).unwrap();
            let copy = Region::rect(1, 1).unwrap();
            assert_ne!(unsafe { GetWindowRgn(w.0, copy.0) }, 0);
            assert_ne!(unsafe { PtInRegion(copy.0, 20, 20) }, 0);
            assert_eq!(unsafe { PtInRegion(copy.0, 70, 20) }, 0);
            check(unsafe { SetWindowRgn(w.0, ptr::null_mut(), 1) }, "clear").unwrap();
            assert_eq!(unsafe { GetWindowRgn(w.0, copy.0) }, 0);
            assert!(Region::rect(40, 100)
                .unwrap()
                .transfer(ptr::null_mut())
                .is_err());
        }
    }
    #[test]
    fn native_style_readback_and_invariant_rejection() {
        let w = window();
        let original = get(w.0, EXSTYLE).unwrap();
        assert!(verify(w.0, ptr::null_mut()).is_err());
        for _ in 0..50 {
            set(w.0, EXSTYLE, (original | TOOL) & !APP).unwrap();
            verify(w.0, ptr::null_mut()).unwrap();
            set(w.0, EXSTYLE, original).unwrap();
            assert!(verify(w.0, ptr::null_mut()).is_err());
        }
        assert!(set(ptr::null_mut(), EXSTYLE, TOOL).is_err());
    }
}
