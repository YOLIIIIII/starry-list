mod backup_io;
#[cfg(test)]
mod backup_tests;
mod db;
#[cfg(all(target_os = "windows", debug_assertions))]
mod desktop_child;
#[cfg(all(target_os = "windows", debug_assertions))]
#[path = "desktop_host_child.rs"]
mod desktop_host;
#[cfg(target_os = "windows")]
mod material;
mod reschedule;
use db::{Backup, DayMark, Settings, Snapshot, Task};
use rusqlite::Connection;
use std::sync::Mutex;
use tauri::{Manager, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_window_state::StateFlags;
#[cfg(not(all(target_os = "windows", debug_assertions)))]
use tauri_plugin_window_state::WindowExt;
struct Database(Mutex<Connection>);
#[tauri::command]
async fn native_frost_active(window: tauri::WebviewWindow) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        window
            .run_on_main_thread(move || {
                let _ = send.send(material::active());
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || receive.recv().map_err(|e| e.to_string()))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
        Ok(false)
    }
}
#[tauri::command]
async fn native_frost(window: tauri::WebviewWindow, enabled: bool) -> Result<bool, String> {
    if window.label() != "main" {
        return Err("不支持的窗口".into());
    }
    #[cfg(target_os = "windows")]
    {
        if enabled && !native_frost_supported(window.app_handle().clone()) {
            return Ok(false);
        }
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        window
            .run_on_main_thread(move || {
                let _ = send.send(material::set(
                    windows::Win32::Foundation::HWND(hwnd as _),
                    enabled,
                ));
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || receive.recv().map_err(|e| e.to_string())?)
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = enabled;
        Ok(false)
    }
}
#[tauri::command]
fn native_transparency(app: tauri::AppHandle) -> bool {
    app.config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .is_some_and(|w| w.transparent)
}
#[tauri::command]
fn native_frost_supported(app: tauri::AppHandle) -> bool {
    if !native_transparency(app) {
        return false;
    }
    // Keep the established modern-Windows compatibility floor for composition.
    #[cfg(target_os = "windows")]
    {
        windows_version::OsVersion::current().build >= 22621
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}
// Runtime top changes go through the same UI-thread coordinator as B1.
#[tauri::command]
async fn window_host(
    window: tauri::WebviewWindow,
    action: String,
    top: Option<bool>,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("仅支持主窗口".into());
    }
    let (send, receive) = std::sync::mpsc::sync_channel(1);
    let own = window.clone();
    window
        .run_on_main_thread(move || {
            let result = (|| {
                if action == "restore-window-state" {
                    #[cfg(all(target_os = "windows", debug_assertions))]
                    {
                        return desktop_host::action(&own, &action);
                    }
                    #[cfg(not(all(target_os = "windows", debug_assertions)))]
                    {
                        own.restore_state(
                            StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED,
                        )
                        .map_err(|e| e.to_string())?;
                        return Ok(serde_json::Value::Null);
                    }
                }
                #[cfg(not(all(target_os = "windows", debug_assertions)))]
                if action == "show" {
                    own.show().map_err(|e| e.to_string())?;
                    return Ok(serde_json::Value::Null);
                }
                if action == "top" {
                    #[cfg(all(target_os = "windows", debug_assertions))]
                    desktop_host::action(&own, "normal")?;
                    own.set_always_on_top(top.ok_or("缺少 top")?)
                        .map_err(|e| e.to_string())?;
                    #[cfg(all(target_os = "windows", debug_assertions))]
                    desktop_host::observe(&own, "top-applied");
                    return Ok(serde_json::Value::Null);
                }
                #[cfg(all(target_os = "windows", debug_assertions))]
                {
                    desktop_host::action(&own, &action)
                }
                #[cfg(not(all(target_os = "windows", debug_assertions)))]
                {
                    if action == "status"
                        || action == "ready"
                        || action == "prepare"
                        || action == "ordinary-operation"
                    {
                        Ok(serde_json::json!({"enabled": false, "shouldPrepare": true}))
                    } else {
                        Err("此构建不包含实验桌面宿主".into())
                    }
                }
            })();
            let _ = send.send(result);
        })
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv().map_err(|e| e.to_string())?)
        .await
        .map_err(|e| e.to_string())?
}
fn lock(state: &Database) -> Result<std::sync::MutexGuard<'_, Connection>, String> {
    state
        .0
        .lock()
        .map_err(|_| "数据库锁异常，请重启应用".into())
}
#[tauri::command]
fn load_snapshot(state: State<Database>) -> Result<Snapshot, String> {
    db::snapshot(&*lock(&state)?)
}
#[tauri::command]
fn save_task(state: State<Database>, task: Task) -> Result<(), String> {
    db::save_task(&*lock(&state)?, &task)
}
#[tauri::command]
fn delete_task(state: State<Database>, id: String) -> Result<(), String> {
    lock(&state)?
        .execute("DELETE FROM tasks WHERE id=?1", [id])
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[tauri::command]
fn save_water(state: State<Database>, entry: db::WaterEntry) -> Result<(), String> {
    db::save_water(&*lock(&state)?, &entry)
}
#[tauri::command]
fn delete_water(state: State<Database>, id: String) -> Result<(), String> {
    db::delete_water(&*lock(&state)?, &id)
}
#[tauri::command]
fn save_settings(state: State<Database>, settings: Settings) -> Result<(), String> {
    db::save_settings(&*lock(&state)?, &settings)
}
#[tauri::command]
fn save_mark(state: State<Database>, date: String, mark: Option<DayMark>) -> Result<(), String> {
    db::save_mark(&*lock(&state)?, &date, mark.as_ref())
}
#[tauri::command]
fn revise_task(
    state: State<Database>,
    expected: Task,
    candidate: Task,
) -> Result<Option<reschedule::MoveReceipt>, String> {
    reschedule::revise(&mut *lock(&state)?, &expected, &candidate)
}
#[tauri::command]
fn undo_task_move(
    state: State<Database>,
    receipt: reschedule::MoveReceipt,
) -> Result<Task, String> {
    reschedule::undo(&mut *lock(&state)?, &receipt)
}
#[tauri::command]
fn reorder_tasks(state: State<Database>, date: String, ids: Vec<String>) -> Result<(), String> {
    db::reorder(&mut *lock(&state)?, &date, &ids)
}
#[tauri::command]
async fn export_backup(app: tauri::AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Database>();
        let backup = db::export(&*lock(&state)?)?;
        backup_io::write(std::path::Path::new(&path), &backup)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn read_backup(path: String) -> Result<Backup, String> {
    tauri::async_runtime::spawn_blocking(move || backup_io::read(std::path::Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
async fn import_backup(
    app: tauri::AppHandle,
    backup: Backup,
    replace: bool,
) -> Result<Snapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Database>();
        let mut connection = lock(&state)?;
        db::import(&mut connection, backup, replace)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn run() {
    let context = tauri::generate_context!();
    let test_dir = if cfg!(debug_assertions) {
        std::env::var_os("STARRY_LIST_TEST_DATA_DIR").map(std::path::PathBuf::from)
    } else {
        None
    };
    // Refuse a test launch before single-instance or DB setup if someone used a
    // plain cargo build instead of the isolated Tauri development build.
    if test_dir.is_some() && context.config().identifier == "app.starrylist.desktop" {
        eprintln!("SL006: isolated test data requires an isolated application identifier; use scripts/sl006-b1-dev.ps1 -Build");
        return;
    }
    let window_flags = StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED;
    #[cfg(all(target_os = "windows", debug_assertions))]
    let window_flags = if desktop_host::enabled() {
        StateFlags::empty()
    } else {
        window_flags
    };
    // The frontend restores after WebView2 initialization, before showing the
    // window. Early window-ready sizing can use unsettled frame metrics.
    let mut window_state = tauri_plugin_window_state::Builder::default()
        .with_state_flags(window_flags)
        .with_denylist(&["sl006-recovery"])
        .skip_initial_state("main");
    if let Some(dir) = &test_dir {
        window_state = window_state.with_filename(dir.join("window-state.json").to_string_lossy());
    }
    tauri::Builder::default()
        .on_window_event(|window, event| {
            #[cfg(all(target_os = "windows", debug_assertions))]
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Focused(_) | tauri::WindowEvent::Resized(_)) {
                if let Some(w) = window.app_handle().get_webview_window("main") { desktop_host::observe(&w, match event { tauri::WindowEvent::Focused(_) => "focus-event", _ => "resize-event" }); }
            }
            #[cfg(all(target_os = "windows", debug_assertions))]
            if window.label() == "main" && matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                if let Some(own) = window.app_handle().get_webview_window("main") {
                    if let Err(e) = desktop_host::action(&own, "normal") {
                        if let tauri::WindowEvent::CloseRequested {api,..}=event {api.prevent_close();}
                        eprintln!("SL006 close restore: {e}");
                    }
                }
            }
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                #[cfg(target_os = "windows")]
                material::clear();
                // Child loss keeps the lifeline for ordinary reconstruction.
                // An intentional close has already restored/cleared ACTIVE.
                #[cfg(all(target_os = "windows", debug_assertions))]
                if desktop_host::enabled() && !desktop_host::active() { desktop_host::begin_shutdown();window.app_handle().exit(0); }
            }
        })
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            #[cfg(not(all(target_os = "windows", debug_assertions)))]
            let _ = &args;
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(all(target_os = "windows", debug_assertions))]
                {
                    if args.iter().any(|a| a == "--sl006-safe-normal") {
                        let own = window.clone();
                        let _ = window.run_on_main_thread(move || {
                            if let Err(e) = desktop_host::action(&own, "rescue") { eprintln!("SL006 external rescue: {e}"); }
                        });
                        return;
                    }
                    if desktop_host::active() {
                        let own = window.clone();
                        let _ = window.run_on_main_thread(move || desktop_host::observe(&own, "single-instance-ignored"));
                        return;
                    }
                }
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(window_state.build())
        .setup(move |app| {
            #[cfg(all(target_os = "windows", debug_assertions))]
            if let Some(w) = app.get_webview_window("main") { desktop_host::observe(&w, "main-created"); }
            let setup_database = || -> Result<Connection, Box<dyn std::error::Error>> {
                let dir = match &test_dir {
                    Some(dir) if dir.is_absolute() => dir.clone(),
                    Some(_) => return Err("测试数据路径必须为绝对路径".into()),
                    None => app.path().app_data_dir()?,
                };
                std::fs::create_dir_all(&dir)?;
                let mut conn = Connection::open(dir.join("starry-list.db"))?;
                db::migrate(&mut conn).map_err(std::io::Error::other)?;
                Ok(conn)
            };
            match setup_database() {
                Ok(conn) => {
                    app.manage(Database(Mutex::new(conn)));
                    // Creating another WebView may pump COM/IPC reentrantly.
                    // Database must exist before the lifeline can load.
                    #[cfg(all(target_os = "windows", debug_assertions))]
                    if desktop_host::enabled() {
                        desktop_host::setup(app.handle()).map_err(std::io::Error::other)?;
                        let handle=app.handle().clone();
                        std::thread::spawn(move ||loop{
                            std::thread::sleep(std::time::Duration::from_secs(1));
                            let own=handle.clone();
                            if handle.run_on_main_thread(move||desktop_host::tick_app(&own)).is_err(){break;}
                        });
                    }
                    Ok(())
                }
                Err(error) => {
                    app.dialog().message(format!("无法读取本地数据库：{error}\n\n请检查磁盘空间和应用数据目录权限。原有数据没有被清空。"))
                        .title("星轨日历启动失败")
                        .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                        .blocking_show();
                    Err(error)
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            window_host, native_transparency, native_frost_supported, native_frost, native_frost_active, load_snapshot, save_water, delete_water, save_task, delete_task, save_settings,
            save_mark, revise_task, undo_task_move, reorder_tasks, export_backup, read_backup, import_backup
        ])
        .build(context)
        .expect("无法启动星轨日历")
        .run(|app, event| {
            #[cfg(all(target_os = "windows", debug_assertions))]
            if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
                if let Some(w) = app.get_webview_window("main") {
                    if let Err(e) = desktop_host::action(&w, "normal") { eprintln!("SL006 exit restore: {e}"); }
                }
            }
            #[cfg(not(all(target_os = "windows", debug_assertions)))]
            let _ = (app, event);
        });
}
