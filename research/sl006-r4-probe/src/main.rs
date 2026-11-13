#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// No SQLite, no shortcuts, no external-window mutations. All HWNDs mutated here
// come from this app's WebviewWindow. The original Owner PoC is never edited.
#[path = "../../../src-tauri/src/desktop_host.rs"]
mod desktop_host;
use serde_json::{json, Value};
use std::{ffi::c_void, io::Write, ptr, sync::Mutex};
use tauri::Manager;
type H = *mut c_void;
#[repr(C)]
#[derive(Default)]
struct Point {
    x: i32,
    y: i32,
}
#[repr(C)]
#[derive(Default)]
struct Rect {
    l: i32,
    t: i32,
    r: i32,
    b: i32,
}
#[repr(C)]
#[derive(Default)]
struct Placement {
    length: u32,
    flags: u32,
    show: u32,
    min: Point,
    max: Point,
    normal: Rect,
}
#[link(name = "user32")]
extern "system" {
    fn GetTopWindow(h: H) -> H;
    fn GetWindow(h: H, flag: u32) -> H;
    fn GetForegroundWindow() -> H;
    fn GetWindowPlacement(h: H, p: *mut Placement) -> i32;
    fn GetWindowLongPtrW(h: H, i: i32) -> isize;
    fn SetWindowLongPtrW(h: H, i: i32, value: isize) -> isize;
    fn FindWindowW(c: *const u16, title: *const u16) -> H;
    fn GetClassNameW(h: H, c: *mut u16, n: i32) -> i32;
    fn IsIconic(h: H) -> i32;
    fn IsWindowVisible(h: H) -> i32;
    fn SetWindowPos(h: H, after: H, x: i32, y: i32, w: i32, height: i32, flags: u32) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn SetLastError(e: u32);
    fn GetLastError() -> u32;
}
// Observe only our own WndProcs. Always defer to the original implementation;
// no WM_MOUSEACTIVATE policy, no focus suppression, no foreign-process hook.
#[link(name = "comctl32")]
extern "system" {
    fn SetWindowSubclass(
        h: H,
        callback: Option<unsafe extern "system" fn(H, u32, usize, isize, usize, usize) -> isize>,
        id: usize,
        data: usize,
    ) -> i32;
    fn RemoveWindowSubclass(
        h: H,
        callback: Option<unsafe extern "system" fn(H, u32, usize, isize, usize, usize) -> isize>,
        id: usize,
    ) -> i32;
    fn DefSubclassProc(h: H, msg: u32, w: usize, l: isize) -> isize;
}
unsafe extern "system" fn observe_message(
    h: H,
    msg: u32,
    w: usize,
    l: isize,
    _id: usize,
    data: usize,
) -> isize {
    if [0x0018, 0x0006, 0x0021, 0x0112, 0x0005, 0x0046, 0x0047].contains(&msg) {
        log(
            json!({"nativeMessage":msg,"windowIndex":data,"wParam":w,"operation":"observe-only, DefSubclassProc follows"}),
        );
    }
    if msg == 0x0082 {
        RemoveWindowSubclass(h, Some(observe_message), 0x6002);
    }
    let result = DefSubclassProc(h, msg, w, l);
    if [0x0018, 0x0006, 0x0021, 0x0112, 0x0005, 0x0046, 0x0047].contains(&msg) {
        log(json!({"nativeMessageReturn":msg,"windowIndex":data,"result":result}));
    }
    result
}
fn observe_native(w: &tauri::WebviewWindow, index: usize) -> Result<(), String> {
    let h = w.hwnd().map_err(|e| e.to_string())?.0;
    if unsafe { SetWindowSubclass(h, Some(observe_message), 0x6002, index) } == 0 {
        return Err("own window subclass failed".into());
    }
    Ok(())
}
static EVENTS: Mutex<Vec<Value>> = Mutex::new(Vec::new());
fn log(mut v: Value) {
    v["utcMs"] = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis()
        .to_string()
        .into();
    if let Ok(mut events) = EVENTS.try_lock() {
        if events.len() >= 256 {
            events.remove(0);
        }
        events.push(v.clone());
    }
    if let Some(dir) = std::env::var_os("STARRY_LIST_TEST_DATA_DIR") {
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(std::path::PathBuf::from(dir).join("r4-target.jsonl"))
        {
            let _ = writeln!(f, "{v}");
        }
    }
}
fn class(h: H) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetClassNameW(h, buf.as_mut_ptr(), 256) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}
fn set(h: H, i: i32, v: isize) -> Result<(), String> {
    unsafe {
        SetLastError(0);
    }
    let previous = unsafe { SetWindowLongPtrW(h, i, v) };
    let error = unsafe { GetLastError() };
    if previous == 0 && error != 0 {
        return Err(format!("SetWindowLongPtr index={i}: {error}"));
    }
    if unsafe { GetWindowLongPtrW(h, i) } != v {
        return Err("style readback mismatch".into());
    }
    Ok(())
}
fn capture(app: &tauri::AppHandle, stage: &str) -> Value {
    let fg = unsafe { GetForegroundWindow() };
    let mut order = Vec::new();
    let mut h = unsafe { GetTopWindow(ptr::null_mut()) };
    // Only publish labels/ranks of our windows; never other app titles or HWNDs.
    for rank in 0..10000 {
        if h.is_null() {
            break;
        }
        for label in ["main", "helper-a", "helper-b"] {
            if app
                .get_webview_window(label)
                .and_then(|w| w.hwnd().ok())
                .is_some_and(|own| own.0 == h)
            {
                order.push(json!({"label":label,"rank":rank}));
            }
        }
        h = unsafe { GetWindow(h, 2) };
    }
    let mut rows = Vec::new();
    for label in ["main", "helper-a", "helper-b"] {
        let Some(w) = app.get_webview_window(label) else {
            continue;
        };
        let Ok(native) = w.hwnd() else {
            continue;
        };
        let h = native.0;
        let mut p = Placement {
            length: size_of::<Placement>() as u32,
            ..Default::default()
        };
        let result = unsafe { GetWindowPlacement(h, &mut p) };
        let owner = unsafe { GetWindow(h, 4) };
        let style = unsafe { GetWindowLongPtrW(h, -16) };
        let ex = unsafe { GetWindowLongPtrW(h, -20) };
        rows.push(json!({"label":label,"iconic":unsafe{IsIconic(h)}!=0,"visible":unsafe{IsWindowVisible(h)}!=0,"foreground":fg==h,"ownerClass":class(owner),"owner":format!("0x{:X}",owner as usize),"style":style,"exstyle":ex,"minBox":style & 0x20000!=0,"tool":ex&0x80!=0,"app":ex&0x40000!=0,"topmost":ex&8!=0,"placementResult":result,"placement":{"flags":p.flags,"showCmd":p.show,"rect":[p.normal.l,p.normal.t,p.normal.r,p.normal.b]}}));
    }
    let v = json!({"stage":stage,"case":std::env::var("SL006_R4_CASE").unwrap_or_default(),"foregroundClass":class(fg),"order":order,"windows":rows});
    log(v.clone());
    v
}
#[tauri::command]
fn sample(app: tauri::AppHandle, stage: String) -> Value {
    capture(&app, &stage)
}
#[tauri::command]
fn history() -> Value {
    json!(EVENTS.lock().unwrap().clone())
}
#[tauri::command]
fn end(app: tauri::AppHandle) {
    capture(&app, "exit-requested");
    if std::env::var("SL006_R4_CASE").as_deref() == Ok("b1") {
        if let Some(w) = app.get_webview_window("main") {
            let _ = desktop_host::action(&w, "normal");
        }
    }
    app.exit(0);
}
#[tauri::command]
fn activate(app: tauri::AppHandle, label: String) -> Result<Value, String> {
    if !["main", "helper-a", "helper-b"].contains(&label.as_str()) {
        return Err("own windows only".into());
    }
    log(json!({"operation":"set_focus","label":label,"kind":"API activation, not physical click"}));
    capture(&app, "before-api-activate");
    app.get_webview_window(&label)
        .ok_or("missing window")?
        .set_focus()
        .map_err(|e| e.to_string())?;
    Ok(capture(&app, "after-api-activate"))
}
fn main() {
    assert!(cfg!(debug_assertions), "research debug only");
    let dir = std::env::var_os("STARRY_LIST_TEST_DATA_DIR")
        .map(std::path::PathBuf::from)
        .expect("isolated data directory required");
    assert!(dir.is_absolute());
    std::fs::create_dir_all(&dir).unwrap();
    let case = std::env::var("SL006_R4_CASE").unwrap_or_else(|_| "normal".into());
    assert!(["normal", "bottom", "b1"].contains(&case.as_str()));
    tauri::Builder::default()
        .setup(move |app| {
            log(json!({"operation":"create-main","initialMinimizable": case=="normal"||case=="b1","initialVisible":false}));
            let main = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title(format!("R4 {case} — synthetic calendar"))
            .position(80., 100.)
            .inner_size(620., 440.)
            .visible(false)
            .minimizable(case == "normal" || case == "b1")
            .decorations(false)
            .build()?;
            observe_native(&main, 0)?;
            desktop_host::observe(&main, "r4-created");
            log(json!({"b1InitiallyActive":desktop_host::active()}));
            if case == "b1" {
                log(json!({"operation":"initial-show-before-runtime-conversion"}));
                main.show()?;
                log(json!({"operation":"runtime-R3-conversion","source":"unchanged production desktop_host"}));
                desktop_host::action(&main, "ready")?;
                desktop_host::action(&main, "enter")?;
            } else {
                let h = main.hwnd()?.0;
                if ["poc-sequence", "owner-min", "owner-tool", "bottom"].contains(&case.as_str()) {
                    let name: Vec<u16> = "Progman\0".encode_utf16().collect();
                    let host = unsafe { FindWindowW(name.as_ptr(), ptr::null()) };
                    if host.is_null() || class(host) != "Progman" {
                        return Err("Progman unavailable".into());
                    }
                    set(h, -8, host as isize)?;
                }
                if case == "bottom" {
                    log(json!({"operation":"bottom-true-before-first-show"}));
                    main.set_always_on_bottom(true)?;
                }
                log(json!({"operation":"show-configured-window"}));
                main.show()?;
                if case != "normal" && case != "owner-min" {
                    let ex = unsafe { GetWindowLongPtrW(h, -20) };
                    set(h, -20, (ex | 0x80) & !0x40000)?;
                    if unsafe { SetWindowPos(h, ptr::null_mut(), 0, 0, 0, 0, 0x237) } == 0 {
                        return Err("refresh failed".into());
                    }
                }
            }
            // Identical external observer owns the two ordinary helpers for all A/B/C/D.
            capture(app.handle(), "round-start");
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                for second in 1..=120 {
                    std::thread::sleep(std::time::Duration::from_secs(1));
                    let Some(w) = handle.get_webview_window("main") else {
                        return;
                    };
                    let own = w.clone();
                    let app = handle.clone();
                    if w.run_on_main_thread(move || {
                        capture(&app, "passive-sample");
                        if std::env::var("SL006_R4_CASE").as_deref() == Ok("b1") {
                            desktop_host::tick(&own);
                        }
                        if second == 120 {
                            end(app);
                        }
                    })
                    .is_err()
                    {
                        return;
                    }
                }
            });
            Ok(())
        })
        .on_window_event(|w, e| {
            log(json!({"event":format!("{e:?}"),"label":w.label()}));
        })
        .invoke_handler(tauri::generate_handler![sample, history, activate, end])
        .run(tauri::generate_context!())
        .expect("isolated research failed");
}
