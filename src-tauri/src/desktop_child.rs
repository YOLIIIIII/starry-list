// R8 port of the accepted R7 MIT implementation. No Rainmeter code.
use serde_json::{json, Value};
use std::{ffi::c_void, ptr, time::Instant};
pub type H = *mut c_void;
const CHILD: isize = 0x40000000;
const POPUP: isize = 0x80000000;
const TOOL: isize = 0x80;
const APP: isize = 0x40000;
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Rect {
    pub l: i32,
    pub t: i32,
    pub r: i32,
    pub b: i32,
}
#[repr(C)]
#[derive(Default)]
struct Point {
    x: i32,
    y: i32,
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
    fn GetShellWindow() -> H;
    fn GetDesktopWindow() -> H;
    fn EnumWindows(cb: unsafe extern "system" fn(H, isize) -> i32, data: isize) -> i32;
    fn EnumChildWindows(
        parent: H,
        cb: unsafe extern "system" fn(H, isize) -> i32,
        data: isize,
    ) -> i32;
    fn FindWindowExW(parent: H, after: H, class: *const u16, title: *const u16) -> H;
    fn GetClassNameW(h: H, name: *mut u16, n: i32) -> i32;
    fn GetWindowThreadProcessId(h: H, pid: *mut u32) -> u32;
    fn GetWindowLongPtrW(h: H, index: i32) -> isize;
    fn SetWindowLongPtrW(h: H, index: i32, value: isize) -> isize;
    fn GetAncestor(h: H, flag: u32) -> H;
    fn GetWindow(h: H, flag: u32) -> H;
    fn SetParent(own: H, parent: H) -> H;
    fn IsWindow(h: H) -> i32;
    fn IsWindowVisible(h: H) -> i32;
    fn IsIconic(h: H) -> i32;
    fn GetWindowRect(h: H, rect: *mut Rect) -> i32;
    fn GetClientRect(h: H, rect: *mut Rect) -> i32;
    fn GetWindowPlacement(h: H, value: *mut Placement) -> i32;
    fn MapWindowPoints(from: H, to: H, points: *mut Rect, n: u32) -> i32;
    fn SetWindowPos(own: H, after: H, x: i32, y: i32, w: i32, h: i32, flags: u32) -> i32;
    fn ShowWindow(own: H, command: i32) -> i32;
    fn GetForegroundWindow() -> H;
    fn GetTopWindow(h: H) -> H;
    fn GetWindowDpiAwarenessContext(h: H) -> H;
    fn GetDpiForWindow(h: H) -> u32;
    fn GetWindowRgn(h: H, region: H) -> i32;
    fn SetWindowRgn(h: H, region: H, redraw: i32) -> i32;
    fn GetAwarenessFromDpiAwarenessContext(h: H) -> i32;
    fn AreDpiAwarenessContextsEqual(a: H, b: H) -> i32;
    fn SendMessageTimeoutW(
        h: H,
        msg: u32,
        w: usize,
        l: isize,
        flags: u32,
        timeout: u32,
        result: *mut usize,
    ) -> isize;
    fn SendMessageW(h: H, msg: u32, w: usize, l: isize) -> isize;
}
#[link(name = "gdi32")]
extern "system" {
    fn CreateRectRgn(l: i32, t: i32, r: i32, b: i32) -> H;
    fn DeleteObject(h: H) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn SetLastError(code: u32);
    fn GetLastError() -> u32;
    fn GetCurrentProcessId() -> u32;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> H;
    fn QueryFullProcessImageNameW(process: H, flags: u32, text: *mut u16, n: *mut u32) -> i32;
    fn CloseHandle(h: H) -> i32;
}
fn fail(op: &str) -> String {
    format!("{op}: Win32 error {}", unsafe { GetLastError() })
}
pub fn class(h: H) -> String {
    let mut text = [0u16; 256];
    let n = unsafe { GetClassNameW(h, text.as_mut_ptr(), text.len() as i32) };
    String::from_utf16_lossy(&text[..n.max(0) as usize])
}
fn pid(h: H) -> u32 {
    let mut p = 0;
    unsafe {
        GetWindowThreadProcessId(h, &mut p);
    }
    p
}
pub fn live(h: usize) -> bool {
    unsafe { IsWindow(h as H) != 0 }
}
fn own(h: H) -> Result<(), String> {
    if unsafe { IsWindow(h) } == 0 || pid(h) != unsafe { GetCurrentProcessId() } {
        return Err("mutation refused: HWND is not live/owned by this process".into());
    }
    Ok(())
}
pub fn verify_owned(h: H) -> Result<(), String> {
    own(h)
}
// Ordinary-window restoration only. EXSTYLE writes restore decorations but do
// not establish the topmost Z band. Synchronize that band once, without focus,
// after the framework has updated its cached preference. Never use on a Child.
pub fn sync_normal_topmost(h: H, top: bool) -> Result<(), String> {
    own(h)?;
    if get(h, -16) & CHILD != 0 || !unsafe { GetWindow(h, 4) }.is_null() {
        return Err("置顶恢复仅允许自有无 Owner 普通窗口".into());
    }
    let after = if top { -1isize } else { -2isize } as H;
    if unsafe { SetWindowPos(h, after, 0, 0, 0, 0, 0x1 | 0x2 | 0x10 | 0x200) } == 0 {
        return Err(fail("SetWindowPos(own normal topmost restore)"));
    }
    if (get(h, -20) & 8 != 0) != top {
        return Err("普通窗口置顶层级回读失败".into());
    }
    Ok(())
}
fn get(h: H, index: i32) -> isize {
    unsafe { GetWindowLongPtrW(h, index) }
}
fn set(h: H, index: i32, value: isize) -> Result<(), String> {
    own(h)?;
    unsafe {
        SetLastError(0);
        if SetWindowLongPtrW(h, index, value) == 0 && GetLastError() != 0 {
            return Err(fail("SetWindowLongPtr(own)"));
        }
    }
    Ok(())
}
fn reparent(h: H, parent: H) -> Result<(), String> {
    own(h)?;
    unsafe {
        SetLastError(0);
        if SetParent(h, parent).is_null() && GetLastError() != 0 {
            return Err(fail("SetParent(own)"));
        }
    }
    Ok(())
}
fn show(h: H, command: i32) -> Result<(), String> {
    own(h)?;
    unsafe {
        ShowWindow(h, command);
    }
    Ok(())
}
fn position(h: H, r: Rect, flags: u32) -> Result<(), String> {
    own(h)?;
    if unsafe { SetWindowPos(h, ptr::null_mut(), r.l, r.t, r.r - r.l, r.b - r.t, flags) } == 0 {
        return Err(fail("SetWindowPos(own)"));
    }
    Ok(())
}
fn rect(h: H) -> Result<Rect, String> {
    let mut r = Rect::default();
    if unsafe { GetWindowRect(h, &mut r) } == 0 {
        return Err(fail("GetWindowRect"));
    }
    Ok(r)
}
fn child(parent: H, name: &str) -> H {
    let n: Vec<u16> = name.encode_utf16().chain([0]).collect();
    unsafe { FindWindowExW(parent, ptr::null_mut(), n.as_ptr(), ptr::null()) }
}
#[derive(Clone, Debug)]
pub struct Target {
    pub shell: usize,
    pub host: usize,
    pub view: usize,
    pub list: usize,
    pub pid: u32,
}
fn eligible_class(name: &str) -> bool {
    matches!(name, "Progman" | "WorkerW")
}
impl Target {
    pub fn valid(&self) -> bool {
        (unsafe { GetShellWindow() as usize == self.shell })
            && live(self.host)
            && live(self.view)
            && live(self.list)
            && pid(self.host as H) == self.pid
            && pid(self.view as H) == self.pid
            && pid(self.list as H) == self.pid
            && eligible_class(&class(self.host as H))
            && class(self.view as H) == "SHELLDLL_DefView"
            && class(self.list as H) == "SysListView32"
            && unsafe {
                GetAncestor(self.view as H, 1) as usize == self.host
                    && GetAncestor(self.list as H, 1) as usize == self.view
                    && IsWindowVisible(self.host as H) != 0
            }
    }
    pub fn description(&self) -> Value {
        let attributes:Vec<Value>=[("shell",self.shell),("host",self.host),("icons",self.view),("list",self.list)].into_iter().map(|(role,h)|json!({"role":role,"style":get(h as H,-16),"exstyle":get(h as H,-20),"parent":format!("0x{:X}",unsafe{GetAncestor(h as H,1)} as usize),"owner":format!("0x{:X}",unsafe{GetWindow(h as H,4)} as usize)})).collect();
        json!({"shellClass":class(self.shell as H),"hostClass":class(self.host as H),"defViewClass":class(self.view as H),"listClass":class(self.list as H),"valid":self.valid(),"shell":format!("0x{:X}",self.shell),"host":format!("0x{:X}",self.host),"view":format!("0x{:X}",self.view),"attributes":attributes})
    }
}
fn explorer(p: u32) -> bool {
    let handle = unsafe { OpenProcess(0x1000, 0, p) };
    if handle.is_null() {
        return false;
    }
    let mut buf = [0u16; 32768];
    let mut n = buf.len() as u32;
    let ok = unsafe { QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut n) } != 0;
    unsafe {
        CloseHandle(handle);
    }
    let expected = std::path::PathBuf::from(std::env::var_os("WINDIR").unwrap_or_default())
        .join("explorer.exe");
    ok && String::from_utf16_lossy(&buf[..n as usize])
        .eq_ignore_ascii_case(&expected.to_string_lossy())
}
unsafe extern "system" fn enumerate(h: H, data: isize) -> i32 {
    let (p, rows) = &mut *(data as *mut (u32, Vec<usize>));
    if class(h) == "WorkerW" && pid(h) == *p && IsWindowVisible(h) != 0 {
        rows.push(h as usize);
    }
    1
}
fn unique(rows: &[Target]) -> Result<Target, String> {
    if rows.len() != 1 {
        Err(format!(
            "expected exactly one verified icon host; found {}",
            rows.len()
        ))
    } else {
        Ok(rows[0].clone())
    }
}
pub fn discover() -> Result<Target, String> {
    let shell = unsafe { GetShellWindow() };
    if shell.is_null() || class(shell) != "Progman" || !explorer(pid(shell)) {
        return Err("default Explorer/Progman could not be verified".into());
    }
    let mut candidates = (pid(shell), vec![shell as usize]);
    if unsafe { EnumWindows(enumerate, &mut candidates as *mut _ as isize) } == 0 {
        return Err(fail("EnumWindows(read-only)"));
    }
    unsafe {
        EnumChildWindows(shell, enumerate, &mut candidates as *mut _ as isize);
    }
    candidates.1.sort_unstable();
    candidates.1.dedup();
    let mut rows = Vec::new();
    for h in candidates.1 {
        let view = child(h as H, "SHELLDLL_DefView");
        let list = child(view, "SysListView32");
        if view.is_null() || list.is_null() {
            continue;
        }
        let t = Target {
            shell: shell as usize,
            host: h,
            view: view as usize,
            list: list as usize,
            pid: candidates.0,
        };
        if t.valid() {
            rows.push(t);
        }
    }
    unique(&rows)
}
fn query_ui(parent: H) -> Result<usize, String> {
    let mut value = 0;
    if unsafe { SendMessageTimeoutW(parent, 0x0129, 0, 0, 0x2 | 0x20, 150, &mut value) } == 0 {
        return Err(fail("WM_QUERYUISTATE(read-only timeout)"));
    }
    Ok(value & 7)
}
fn apply_ui(h: H, value: usize) -> Result<(), String> {
    own(h)?;
    // UPDATE only our subtree; CHANGEUISTATE could propagate upward into Shell.
    unsafe {
        SendMessageW(h, 0x0128, 1 | ((value & 7) << 16), 0);
        SendMessageW(h, 0x0128, 2 | (((!value) & 7) << 16), 0);
    }
    Ok(())
}
fn sync_ui(h: H, parent: H) -> Result<(), String> {
    apply_ui(h, query_ui(parent)?)
}
fn child_style(style: isize) -> isize {
    (style | CHILD | 0x06000000) & !(POPUP | 0x00CF0000)
}
fn child_ex(ex: isize) -> isize {
    (ex | TOOL) & !(APP | 8 | 0x08000000)
}
fn dpi_match(a: H, b: H) -> bool {
    let a = unsafe { GetWindowDpiAwarenessContext(a) };
    let b = unsafe { GetWindowDpiAwarenessContext(b) };
    !a.is_null() && !b.is_null() && unsafe { AreDpiAwarenessContextsEqual(a, b) } != 0
}
#[derive(Clone, Debug)]
struct Saved {
    hwnd: usize,
    style: isize,
    ex: isize,
    rect: Rect,
    ui: usize,
    dpi: u32,
    target: Target,
    since: Instant,
}
#[derive(Default)]
pub struct Host {
    saved: Option<Saved>,
    pub error: String,
}
impl Host {
    pub fn active(&self) -> bool {
        self.saved.is_some()
    }
    pub fn check(&self, h: H) -> Result<(), String> {
        let s = self.saved.as_ref().ok_or("not attached")?;
        if !s.target.valid() {
            return Err("Shell identity/hierarchy changed".into());
        }
        own(h)?;
        if s.hwnd != h as usize
            || unsafe { GetAncestor(h, 1) } as usize != s.target.host
            || get(h, -16) & CHILD == 0
            || get(h, -16) & POPUP != 0
            || get(h, -16) & 0x20000 != 0
            || get(h, -20) & TOOL == 0
            || get(h, -20) & (APP | 8 | 0x08000000) != 0
            || !unsafe { GetWindow(h, 4) }.is_null()
        {
            return Err("Child/Parent/Owner/style verification failed".into());
        }
        if !dpi_match(h, s.target.host as H) {
            return Err("DPI contexts diverged".into());
        }
        if unsafe { GetDpiForWindow(h) } != s.dpi
            || unsafe { GetDpiForWindow(s.target.host as H) } != s.dpi
        {
            return Err("窗口 DPI 已改变；拒绝沿用旧物理坐标".into());
        }
        let mut mapped = rect(h)?;
        unsafe {
            SetLastError(0);
            if MapWindowPoints(ptr::null_mut(), s.target.host as H, &mut mapped, 2) == 0
                && GetLastError() != 0
            {
                return Err(fail("map current child bounds"));
            }
        }
        let mut bounds = Rect::default();
        if unsafe { GetClientRect(s.target.host as H, &mut bounds) } == 0
            || mapped.l < 0
            || mapped.t < 0
            || mapped.r > bounds.r
            || mapped.b > bounds.b
        {
            return Err("Child 矩形超出可靠宿主区域".into());
        }
        Ok(())
    }
    pub fn enter(&mut self, h: H, inject: bool) -> Result<(), String> {
        if self.active() {
            return self.check(h);
        }
        own(h)?;
        if get(h, -16) & CHILD != 0 || !unsafe { GetWindow(h, 4) }.is_null() {
            return Err("requires own ordinary, unowned top-level window".into());
        }
        let target = discover()?;
        if !dpi_match(h, target.host as H) {
            return Err(format!("DPI mismatch: child={:?}, host={:?}; refusing cross-process SetParent to avoid forced DPI reset",unsafe{GetWindowDpiAwarenessContext(h)},unsafe{GetWindowDpiAwarenessContext(target.host as H)}));
        }
        let dpi = unsafe { GetDpiForWindow(h) };
        if dpi == 0 || dpi != unsafe { GetDpiForWindow(target.host as H) } {
            return Err("窗口与桌面宿主的 DPI 数值不一致；请先在同缩放显示器中使用普通窗口".into());
        }
        let saved = Saved {
            hwnd: h as usize,
            style: get(h, -16),
            ex: get(h, -20),
            rect: rect(h)?,
            ui: query_ui(h)?,
            dpi,
            target: target.clone(),
            since: Instant::now(),
        };
        let mut mapped = saved.rect;
        unsafe {
            SetLastError(0);
            if MapWindowPoints(ptr::null_mut(), target.host as H, &mut mapped, 2) == 0
                && GetLastError() != 0
            {
                return Err(fail("MapWindowPoints"));
            }
        }
        let mut bounds = Rect::default();
        if unsafe { GetClientRect(target.host as H, &mut bounds) } == 0
            || mapped.l < 0
            || mapped.t < 0
            || mapped.r > bounds.r
            || mapped.b > bounds.b
        {
            return Err("calendar rectangle outside verified Shell client area".into());
        }
        self.saved = Some(saved);
        let result = (|| {
            show(h, 0)?;
            set(h, -16, child_style(get(h, -16)))?;
            set(h, -20, child_ex(get(h, -20)))?;
            if !target.valid() {
                return Err("Shell changed before SetParent".into());
            }
            reparent(h, target.host as H)?;
            if inject {
                return Err("injected failure after SetParent".into());
            }
            sync_ui(h, target.host as H)?;
            // HWND_TOP is only within our CHILD sibling band; never move a Shell HWND.
            position(h, mapped, 0x10 | 0x20 | 0x40 | 0x200)?;
            self.check(h)
        })();
        if let Err(e) = result {
            let rollback = self.restore(h);
            self.error = format!("{e}; rollback={rollback:?}");
            return Err(self.error.clone());
        }
        self.error.clear();
        Ok(())
    }
    pub fn restore(&mut self, h: H) -> Result<(), String> {
        let Some(s) = self.saved.clone() else {
            return Ok(());
        };
        if h as usize != s.hwnd {
            return Err("restore HWND changed".into());
        }
        own(h)?;
        // Retain snapshot after failure. Never restore a stale Shell HWND/Owner.
        let mut errors = Vec::new();
        for result in [
            show(h, 0),
            reparent(h, ptr::null_mut()),
            set(h, -16, s.style),
            set(h, -20, s.ex),
            apply_ui(h, s.ui),
            position(h, s.rect, 0x4 | 0x10 | 0x20 | 0x200),
        ] {
            if let Err(e) = result {
                errors.push(e);
            }
        }
        if let Err(e) = show(h, 4) {
            errors.push(e);
        }
        // GA_PARENT of an unowned top-level HWND is the desktop HWND, not NULL.
        if get(h, -16) != s.style
            || get(h, -20) != s.ex
            || unsafe { GetAncestor(h, 1) } != unsafe { GetDesktopWindow() }
            || !unsafe { GetWindow(h, 4) }.is_null()
        {
            errors.push("normal relationship/style restore mismatch".into());
        }
        if rect(h)? != s.rect {
            errors.push("ordinary geometry restore mismatch".into());
        }
        if query_ui(h)? != s.ui {
            errors.push("ordinary UI state restore mismatch".into());
        }
        if errors.is_empty() {
            self.saved = None;
            self.error.clear();
            Ok(())
        } else {
            self.error = errors.join("; ");
            Err(self.error.clone())
        }
    }
    pub fn abandon_destroyed(&mut self) {
        self.saved = None;
        self.error = "attached HWND was destroyed; rebuild ordinary window from memory".into();
    }
    pub fn health_reason(&self, h: H) -> Option<String> {
        if !self.active() {
            return None;
        }
        self.check(h).err().or_else(|| {
            self.saved
                .as_ref()
                .filter(|s| s.since.elapsed().as_secs() >= 120)
                .map(|_| "120-second safety timeout".into())
        })
    }
    pub fn status(&self, h: H) -> Value {
        let parent = unsafe { GetAncestor(h, 1) };
        let style = get(h, -16);
        let ex = get(h, -20);
        let mut siblings = Vec::new();
        let mut p = unsafe { GetTopWindow(parent) };
        for rank in 0..4096 {
            if p.is_null() {
                break;
            }
            if p == h
                || self
                    .saved
                    .as_ref()
                    .is_some_and(|s| s.target.view == p as usize)
            {
                siblings.push(json!({"role":if p==h{"calendar"}else{"desktop-icons"},"rank":rank}));
            }
            p = unsafe { GetWindow(p, 2) };
        }
        let mut value = json!({"candidate":"A","mode":if self.active(){"child"}else{"normal"},"hwnd":format!("0x{:X}",h as usize),"pid":std::process::id(),"parent":format!("0x{:X}",parent as usize),"parentClass":class(parent),"owner":format!("0x{:X}",unsafe{GetWindow(h,4)} as usize),"child":style&CHILD!=0,"popup":style&POPUP!=0,"minimizeBox":style&0x20000!=0,"toolWindow":ex&TOOL!=0,"appWindow":ex&APP!=0,"topmost":ex&8!=0,"noActivate":ex&0x08000000!=0,"style":style,"exstyle":ex,"iconic":unsafe{IsIconic(h)}!=0,"visible":unsafe{IsWindowVisible(h)}!=0,"foregroundClass":class(unsafe{GetForegroundWindow()}),"dpiAwareness":unsafe{GetAwarenessFromDpiAwarenessContext(GetWindowDpiAwarenessContext(h))},"siblingOrder":siblings,"target":self.saved.as_ref().map(|s|s.target.description()),"verified":self.check(h).is_ok(),"error":self.error});
        value["modeRequested"] = if self.active() { "child" } else { "normal" }.into();
        value["modeActual"] = if self.active() {
            if self.check(h).is_ok() {
                "child"
            } else {
                "inconsistent"
            }
        } else if style & CHILD == 0 && unsafe { GetWindow(h, 4) }.is_null() {
            "normal"
        } else {
            "inconsistent"
        }
        .into();
        value["mode"] = value["modeActual"].clone();
        value["dpi"] = unsafe { GetDpiForWindow(h) }.into();
        value["parentDpi"] = unsafe { GetDpiForWindow(parent) }.into();
        value
    }
}
struct Region(H);
impl Region {
    fn new(r: Rect) -> Result<Self, String> {
        let h = unsafe { CreateRectRgn(r.l, r.t, r.r, r.b) };
        if h.is_null() {
            Err(fail("CreateRectRgn"))
        } else {
            Ok(Self(h))
        }
    }
}
impl Drop for Region {
    fn drop(&mut self) {
        unsafe {
            DeleteObject(self.0);
        }
    }
}
pub fn region_active(h: H) -> Result<bool, String> {
    own(h)?;
    let r = Region::new(Rect {
        l: 0,
        t: 0,
        r: 1,
        b: 1,
    })?;
    Ok(unsafe { GetWindowRgn(h, r.0) } != 0)
}
pub fn test_full_region(h: H) -> Result<(), String> {
    own(h)?;
    if region_active(h)? {
        return Err("拒绝覆盖现有区域".into());
    }
    let b = rect(h)?;
    let r = Region::new(Rect {
        l: 0,
        t: 0,
        r: b.r - b.l,
        b: b.b - b.t,
    })?;
    if unsafe { SetWindowRgn(h, r.0, 1) } == 0 {
        return Err(fail("SetWindowRgn(full)"));
    }
    std::mem::forget(r); // USER32 owns this HRGN after success.
    let read = region_active(h);
    if unsafe { SetWindowRgn(h, ptr::null_mut(), 1) } == 0 {
        return Err(fail("clear full test region"));
    }
    if read? {
        Ok(())
    } else {
        Err("完整区域回读失败".into())
    }
}
pub fn test_style_drift(h: H) -> Result<(), String> {
    set(h, -20, (get(h, -20) | APP) & !TOOL)
}
pub fn window_state(h: H) -> Value {
    if let Err(e) = own(h) {
        return json!({"error":e});
    }
    let mut p = Placement {
        length: size_of::<Placement>() as u32,
        ..Default::default()
    };
    let ok = unsafe { GetWindowPlacement(h, &mut p) } != 0;
    json!({"valid":true,"iconic":unsafe{IsIconic(h)}!=0,"visible":unsafe{IsWindowVisible(h)}!=0,"placementOK":ok,"showCmd":p.show,"rect":rect(h).ok().map(|r|[r.l,r.t,r.r,r.b])})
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
            parent: H,
            menu: H,
            instance: H,
            data: H,
        ) -> H;
        fn DestroyWindow(h: H) -> i32;
        fn SetThreadDpiAwarenessContext(context: H) -> H;
    }
    struct Fixture(H);
    impl Fixture {
        fn new() -> Self {
            let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
            let h = unsafe {
                CreateWindowExW(
                    0,
                    class.as_ptr(),
                    class.as_ptr(),
                    0x00cf0000,
                    0,
                    0,
                    120,
                    80,
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                    ptr::null_mut(),
                )
            };
            assert!(!h.is_null());
            Self(h)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            if own(self.0).is_ok() {
                unsafe {
                    DestroyWindow(self.0);
                }
            }
        }
    }
    struct DpiScope(H);
    impl DpiScope {
        fn new(context: isize) -> Self {
            let previous = unsafe { SetThreadDpiAwarenessContext(context as H) };
            assert!(!previous.is_null());
            Self(previous)
        }
    }
    impl Drop for DpiScope {
        fn drop(&mut self) {
            unsafe {
                SetThreadDpiAwarenessContext(self.0);
            }
        }
    }
    #[test]
    fn native_child_detaches_and_restores_styles() {
        let parent = Fixture::new();
        let calendar = Fixture::new();
        let style = get(calendar.0, -16);
        let ex = get(calendar.0, -20);
        set(calendar.0, -16, child_style(style)).unwrap();
        set(calendar.0, -20, child_ex(ex)).unwrap();
        reparent(calendar.0, parent.0).unwrap();
        assert_eq!(unsafe { GetAncestor(calendar.0, 1) }, parent.0);
        assert!(unsafe { GetWindow(calendar.0, 4) }.is_null());
        reparent(calendar.0, ptr::null_mut()).unwrap();
        set(calendar.0, -16, style).unwrap();
        set(calendar.0, -20, ex).unwrap();
        assert_eq!(unsafe { GetAncestor(calendar.0, 1) }, unsafe {
            GetDesktopWindow()
        });
        assert_eq!(get(calendar.0, -16), style);
        assert_eq!(get(calendar.0, -20), ex);
    }
    #[test]
    fn own_parent_destruction_destroys_only_own_child() {
        let parent = Fixture::new();
        let calendar = Fixture::new();
        set(calendar.0, -16, child_style(get(calendar.0, -16))).unwrap();
        reparent(calendar.0, parent.0).unwrap();
        drop(parent);
        assert!(!live(calendar.0 as usize));
    }
    #[test]
    fn real_dpi_mismatch_is_detected_without_reparenting() {
        let unaware = {
            let _scope = DpiScope::new(-1);
            Fixture::new()
        };
        let aware = {
            let _scope = DpiScope::new(-4);
            Fixture::new()
        };
        assert!(!dpi_match(unaware.0, aware.0));
        assert!(dpi_match(aware.0, aware.0));
        assert_eq!(unsafe { GetAncestor(unaware.0, 1) }, unsafe {
            GetDesktopWindow()
        });
    }
    #[test]
    fn shell_handle_is_rejected_by_mutation_guard() {
        assert!(own(unsafe { GetShellWindow() }).is_err());
    }
    #[test]
    fn full_region_interface_transfers_and_clears_ownership() {
        let w = Fixture::new();
        assert!(!region_active(w.0).unwrap());
        test_full_region(w.0).unwrap();
        assert!(!region_active(w.0).unwrap());
    }
    #[test]
    fn normal_topmost_band_restores_without_geometry_change_and_rejects_child() {
        let w = Fixture::new();
        let original = rect(w.0).unwrap();
        for _ in 0..10 {
            sync_normal_topmost(w.0, true).unwrap();
            assert_ne!(get(w.0, -20) & 8, 0);
            sync_normal_topmost(w.0, false).unwrap();
            assert_eq!(get(w.0, -20) & 8, 0);
            assert_eq!(rect(w.0).unwrap(), original);
        }
        let style = get(w.0, -16);
        set(w.0, -16, child_style(style)).unwrap();
        assert!(sync_normal_topmost(w.0, true).is_err());
        set(w.0, -16, style).unwrap();
        assert!(sync_normal_topmost(unsafe { GetShellWindow() }, true).is_err());
    }
    #[test]
    fn styles_are_child_not_owner_or_popup() {
        let s = child_style(0x94cf0000);
        assert_ne!(s & CHILD, 0);
        assert_eq!(s & (POPUP | 0x20000 | 0xcf0000), 0);
        assert_eq!(child_ex(0x40008) & (APP | 8 | 0x08000000), 0);
        assert_ne!(child_ex(0) & TOOL, 0);
    }
    #[test]
    fn ambiguous_or_missing_hosts_are_rejected() {
        assert!(unique(&[]).is_err());
        let t = Target {
            shell: 1,
            host: 2,
            view: 3,
            list: 4,
            pid: 1,
        };
        assert!(unique(&[t.clone(), t]).is_err());
    }
    #[test]
    fn unknown_shell_classes_are_rejected() {
        assert!(eligible_class("WorkerW"));
        assert!(eligible_class("Progman"));
        assert!(!eligible_class("Chrome_WidgetWin_1"));
    }
}
