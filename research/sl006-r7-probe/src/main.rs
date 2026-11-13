#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod native;
use native::{Host, H};
use serde_json::{json, Value};
use std::{
    io::Write,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{Manager, State};
#[derive(Default)]
struct Model {
    text: String,
    done: bool,
    revision: u32,
}
#[derive(Default)]
struct Research {
    host: Mutex<Host>,
    model: Mutex<Model>,
    stopping: AtomicBool,
    ready: AtomicBool,
}
fn directory() -> std::path::PathBuf {
    std::env::var_os("SL006_R7_DATA").unwrap().into()
}
fn log(stage: &str, data: Value) {
    let v = json!({"utcMs":std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis().to_string(),"stage":stage,"data":data});
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(directory().join("r7.jsonl"))
    {
        let _ = writeln!(f, "{v}");
    }
}
fn hwnd(w: &tauri::WebviewWindow) -> Result<H, String> {
    w.hwnd().map(|h| h.0).map_err(|e| e.to_string())
}
fn notify(w: &tauri::WebviewWindow) {
    let _ = w.with_webview(|view| {
        let result = unsafe { view.controller().NotifyParentWindowPositionChanged() };
        log(
            "webview-ancestor-notification",
            json!({"result":format!("{result:?}")}),
        );
    });
}
fn status(app: &tauri::AppHandle, host: &Host, h: H) -> Value {
    let mut v = host.status(h);
    v["ready"] = app.state::<Research>().ready.load(Ordering::SeqCst).into();
    v["placement"] = native::window_state(h);
    v["ownedWindows"] = app
        .webview_windows()
        .into_iter()
        .filter_map(|(label, w)| {
            hwnd(&w)
                .ok()
                .map(|h| json!({"label":label,"hwnd":format!("0x{:X}",h as usize)}))
        })
        .collect::<Vec<_>>()
        .into();
    v["witnesses"] = app
        .webview_windows()
        .into_iter()
        .filter(|(label, _)| label.starts_with("witness-"))
        .filter_map(|(label, w)| {
            hwnd(&w)
                .ok()
                .map(|h| json!({"label":label,"native":native::window_state(h)}))
        })
        .collect::<Vec<_>>()
        .into();
    v
}
fn build_main(app: &tauri::AppHandle) -> Result<tauri::WebviewWindow, String> {
    tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::App("index.html".into()))
        .title("SL006 R7 A — isolated child calendar")
        .position(70., 80.)
        .inner_size(620., 450.)
        .decorations(false)
        .visible(true)
        .minimizable(true)
        .build()
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn model(state: State<Research>) -> Value {
    let m = state.model.lock().unwrap();
    json!({"text":m.text,"done":m.done,"revision":m.revision})
}
#[tauri::command]
fn save(text: String, done: bool, state: State<Research>) -> Value {
    let mut m = state.model.lock().unwrap();
    m.text = text;
    m.done = done;
    m.revision += 1;
    json!({"text":m.text,"done":m.done,"revision":m.revision})
}
#[tauri::command]
fn host_action(app: tauri::AppHandle, action: String) -> Result<Value, String> {
    let own = app.get_webview_window("main").ok_or("missing main")?;
    let app2 = app.clone();
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    own.run_on_main_thread(move || {
        let state = app2.state::<Research>();
        if action != "status" && !state.ready.load(Ordering::SeqCst) {
            let _ = tx.send(Err("research startup not ready".into()));
            return;
        }
        let mut host = state.host.lock().unwrap();
        let result = (|| {
            let w = app2.get_webview_window("main").ok_or("missing main")?;
            let h = hwnd(&w)?;
            match action.as_str() {
                "enter" => host.enter(h, false)?,
                "test-rollback" => host.enter(h, true)?,
                "normal" => host.restore(h)?,
                "test-destroy" => {
                    w.destroy().map_err(|e| e.to_string())?;
                    return Ok(json!({"destroyedForTest":true}));
                }
                "status" => {}
                "exit" => {
                    host.restore(h)?;
                    state.stopping.store(true, Ordering::SeqCst);
                }
                _ => return Err("unsupported research action".into()),
            }
            if action != "status" {
                notify(&w);
            }
            Ok(status(&app2, &host, h))
        })();
        log(
            &action,
            match &result {
                Ok(v) => v.clone(),
                Err(e) => json!({"error":e}),
            },
        );
        let _ = tx.send(result);
        drop(host);
        if state.stopping.load(Ordering::SeqCst) {
            app2.exit(0);
        }
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}
fn main() {
    assert!(cfg!(debug_assertions), "research debug only");
    let dir = directory();
    assert!(
        dir.is_absolute()
            && dir
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("sl006-r7-"),
        "unique isolated R7 directory required"
    );
    std::fs::create_dir_all(&dir).unwrap();
    tauri::Builder::default().manage(Research::default())
        .setup(|app| {
            // Hidden ordinary native window keeps the event loop alive if Shell destroys our child.
            tauri::WebviewWindowBuilder::new(app,"lifeline",tauri::WebviewUrl::App("witness.html".into())).title("R7 recovery lifeline").visible(false).skip_taskbar(true).build()?;
            let w=build_main(app.handle())?;
            if std::env::var("SL006_R7_WITNESSES").as_deref()==Ok("1") {
                for (label,x) in [("witness-a",750.),("witness-b",950.)] {
                    tauri::WebviewWindowBuilder::new(app,label,tauri::WebviewUrl::App("witness.html".into())).title(format!("R7 OWN ordinary {label}"))
                        .position(x,120.).inner_size(360.,240.).visible(true).build()?;
                }
            }
            let info=json!({"pid":std::process::id(),"hwnd":format!("0x{:X}",hwnd(&w)? as usize),"identifier":"app.starrylist.research.r7"});
            std::fs::write(directory().join("instance.json"),serde_json::to_vec_pretty(&info)?)?;
            log("startup",json!({"native":app.state::<Research>().host.lock().unwrap().status(hwnd(&w)?),"discovery":native::discover().map(|t|t.description())}));
            app.state::<Research>().ready.store(true,Ordering::SeqCst);
            let handle=app.handle().clone();
            std::thread::spawn(move || {let mut sequence=0u32;loop {
                std::thread::sleep(std::time::Duration::from_millis(250));
                sequence+=1;
                let app=handle.clone();
                if handle.run_on_main_thread(move || {
                    let state=app.state::<Research>();if state.stopping.load(Ordering::SeqCst){return;}
                    let mut host=state.host.lock().unwrap();
                    let requested=directory().join("recover.request");let recover=requested.exists();
                    if recover {let _=std::fs::remove_file(&requested);}
                    let window=app.get_webview_window("main");
                    if window.as_ref().and_then(|w|hwnd(w).ok()).is_none_or(|h|!native::live(h as usize)) {
                        if host.active(){host.abandon_destroyed();}
                        if let Err(e)=build_main(&app){log("rebuild-error",json!({"error":e}));}else{log("rebuilt-normal",json!({"state":"memory retained"}));}
                        return;
                    }
                    let h=hwnd(window.as_ref().unwrap()).unwrap();
                    if let Some(reason)=host.health_reason(h).or_else(||recover.then(||"external recovery request".into())) {
                        let result=host.restore(h);notify(window.as_ref().unwrap());log("safety-restore",json!({"reason":reason,"result":format!("{result:?}"),"native":status(&app,&host,h)}));
                    }
                    if sequence.is_multiple_of(4) {log("passive",status(&app,&host,h));}
                }).is_err(){break;}
            }});
            Ok(())
        })
        .on_window_event(|w,event| {
            if w.label()=="main" && matches!(event,tauri::WindowEvent::CloseRequested{..}) {
                let state=w.state::<Research>();if let Ok(mut host)=state.host.lock(){if let Ok(h)=w.hwnd(){let result=host.restore(h.0);log("close-restore",json!({"result":format!("{result:?}")}));}}
                state.stopping.store(true,Ordering::SeqCst);w.app_handle().exit(0);
            }
        })
        .invoke_handler(tauri::generate_handler![host_action,model,save])
        .build(tauri::generate_context!()).expect("isolated R7 build failed")
        .run(|app,event|{
            if matches!(event,tauri::RunEvent::ExitRequested{..}) {
                let state=app.state::<Research>();state.stopping.store(true,Ordering::SeqCst);
                if let Some(w)=app.get_webview_window("main"){if let Ok(h)=hwnd(&w){let result=state.host.lock().unwrap().restore(h);log("exit-restore",json!({"result":format!("{result:?}")}));}}
            }
        });
}
