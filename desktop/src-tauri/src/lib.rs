// The Envi desktop app: a window and a menu bar panel, both its own client of the Envi API.

mod api;
mod cache;
mod live;
mod session;

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use reqwest::Method;
use serde_json::{json, Value};
use tauri::menu::{Menu, MenuBuilder, MenuItem, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, Wry, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_positioner::{Position, WindowExt};

use api::{Api, ApiError, DeviceCode};
use cache::Cache;
use session::Store;

type Shared = Arc<Api>;

/// What both windows show about freshness: the cache, whether a background check is running, and
/// whether the API could be reached last time.
#[derive(Default)]
struct Freshness {
    cache: Cache,
    checking: AtomicUsize,
    offline: AtomicBool,
    // A live connection is open, so changes arrive as they happen and polling can be rare.
    live: AtomicBool,
    watch: live::Watch,
}

type Synced = Arc<Freshness>;

impl Freshness {
    fn state(&self) -> Value {
        json!({
            "checking": self.checking.load(Ordering::SeqCst) > 0,
            "online": !self.offline.load(Ordering::SeqCst),
            "live": self.live.load(Ordering::SeqCst),
        })
    }

    /// Notes whether a request reached the API, and tells the windows when that changes.
    fn reached(&self, app: &AppHandle, ok: bool) {
        if self.offline.swap(!ok, Ordering::SeqCst) == ok {
            let _ = app.emit("sync", self.state());
        }
    }

    fn note<T>(&self, app: &AppHandle, result: &Result<T, ApiError>) {
        match result {
            Err(e) if e.code == "offline" => self.reached(app, false),
            Err(e) if e.status == 0 => {}
            _ => self.reached(app, true),
        }
    }
}

// How often to check anyway while a live connection is open.
const LIVE_POLL: Duration = Duration::from_secs(5 * 60);

// How long a copied secret stays on the clipboard.
const CLIPBOARD_SECONDS: u64 = 30;

#[tauri::command]
async fn status(api: State<'_, Shared>) -> Result<Value, ApiError> {
    match api.call(Method::GET, "/me", None).await {
        Ok(me) => Ok(json!({ "signed_in": true, "me": me, "api_url": api.base })),
        Err(e) if e.code == "not_signed_in" => Ok(json!({ "signed_in": false, "api_url": api.base })),
        Err(e) => Err(e),
    }
}

/// Starts a browser sign-in and returns the code to show. "auth-changed" fires when it ends.
#[tauri::command]
async fn sign_in(app: AppHandle, api: State<'_, Shared>, sync: State<'_, Synced>) -> Result<DeviceCode, ApiError> {
    let d = api.start_device().await?;
    let target = if d.verification_uri_complete.is_empty() { &d.verification_uri } else { &d.verification_uri_complete };
    let _ = app.opener().open_url(target, None::<&str>);
    let api = Arc::clone(&api);
    let sync = Arc::clone(&sync);
    let pending = d.clone();
    tauri::async_runtime::spawn(async move {
        let result = api.finish_device(&pending).await;
        sync.cache.clear();
        let _ = app.emit("auth-changed", json!({ "ok": result.is_ok(), "error": result.err().map(|e| e.message) }));
    });
    Ok(d)
}

#[tauri::command]
async fn sign_out(app: AppHandle, api: State<'_, Shared>, sync: State<'_, Synced>) -> Result<(), ApiError> {
    api.sign_out().await?;
    sync.cache.clear();
    sync.watch.set(None);
    let _ = app.emit("auth-changed", json!({ "ok": false }));
    Ok(())
}

/// Any API call the interface needs, sent with the session. The routes that hand out or take tokens
/// stay on this side, so the interface never holds one.
///
/// A GET answers from the cache when it can and checks with the API in the background; "changed" tells
/// the windows when the answer moved. Any write empties the cache, since it can change what any page
/// shows.
#[tauri::command]
async fn request(app: AppHandle, api: State<'_, Shared>, sync: State<'_, Synced>, method: String, path: String, body: Option<Value>) -> Result<Value, ApiError> {
    let method = allowed(&method, &path)?;
    if method != Method::GET {
        let result = api.call(method, &path, body).await;
        sync.note(&app, &result);
        if result.is_ok() {
            sync.cache.clear();
        }
        return result;
    }
    if let Some((value, due)) = sync.cache.get(&path) {
        if due {
            tauri::async_runtime::spawn(check(app, Arc::clone(&api), Arc::clone(&sync), vec![path]));
        }
        return Ok(value);
    }
    let result = api.call_reply(Method::GET, &path, None, None).await;
    sync.note(&app, &result);
    let reply = result?;
    let value = reply.value.unwrap_or(Value::Null);
    sync.cache.put(&path, value.clone(), reply.etag);
    Ok(value)
}

/// Checks cached answers with the API, sending each one's ETag so an unchanged snapshot costs a 304.
async fn check(app: AppHandle, api: Shared, sync: Synced, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if sync.checking.fetch_add(1, Ordering::SeqCst) == 0 {
        let _ = app.emit("sync", sync.state());
    }
    let mut paths = paths.into_iter();
    for path in paths.by_ref() {
        let etag = sync.cache.etag(&path);
        let header = etag.as_deref().map(|t| ("If-None-Match", t));
        let result = api.call_reply(Method::GET, &path, None, header).await;
        sync.note(&app, &result);
        match result {
            Ok(reply) => match reply.value {
                None => sync.cache.unchanged(&path),
                Some(value) => {
                    if sync.cache.put(&path, value, reply.etag) {
                        let _ = app.emit("changed", &path);
                    }
                }
            },
            // Offline: keep what we have and stop; the rest would fail the same way.
            Err(e) if e.code == "offline" => {
                sync.cache.check_failed(&path);
                break;
            }
            // Access was lost or the thing is gone: forget it so the page asks again and shows why.
            Err(_) => {
                sync.cache.remove(&path);
                let _ = app.emit("changed", &path);
            }
        }
    }
    for path in paths {
        sync.cache.check_failed(&path);
    }
    if sync.checking.fetch_sub(1, Ordering::SeqCst) == 1 {
        let _ = app.emit("sync", sync.state());
    }
}

/// Checks what the windows showed lately. The main window calls it when it comes forward and every
/// 30 seconds while it is on screen.
#[tauri::command]
async fn recheck(app: AppHandle, window: tauri::Window, api: State<'_, Shared>, sync: State<'_, Synced>) -> Result<(), ApiError> {
    if !window.is_visible().unwrap_or(false) {
        return Ok(());
    }
    // With a live connection, changes arrive as they happen; polling is only a rare safety net.
    let paths = if sync.live.load(Ordering::SeqCst) { sync.cache.due_after(LIVE_POLL) } else { sync.cache.due() };
    if paths.is_empty() && sync.offline.load(Ordering::SeqCst) {
        // Nothing to check, but the windows still need to know when the connection is back.
        let ok = api.reachable().await;
        sync.reached(&app, ok);
        return Ok(());
    }
    tauri::async_runtime::spawn(check(app, Arc::clone(&api), Arc::clone(&sync), paths));
    Ok(())
}

#[tauri::command]
fn sync_state(sync: State<'_, Synced>) -> Value {
    sync.state()
}

/// The project whose changes should arrive as they happen. Ids are plain letters, digits and dashes.
#[tauri::command]
fn watch_project(sync: State<'_, Synced>, project: Option<String>) -> Result<(), ApiError> {
    if project.as_deref().is_some_and(|p| p.is_empty() || !p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')) {
        return Err(ApiError::local("That project id isn't allowed."));
    }
    sync.watch.set(project);
    Ok(())
}

/// Revokes a service token. The API takes the token in a header, which `request` doesn't send.
#[tauri::command]
async fn revoke_service_token(api: State<'_, Shared>, token: String) -> Result<(), ApiError> {
    api.call_with(Method::DELETE, "/service-tokens", None, Some(("X-Service-Token", token.trim()))).await.map(|_| ())
}

/// Checks a request from the interface: a known method and a plain path inside the API.
fn allowed(method: &str, path: &str) -> Result<Method, ApiError> {
    let method = match method {
        "GET" => Method::GET,
        "POST" => Method::POST,
        "PUT" => Method::PUT,
        "PATCH" => Method::PATCH,
        "DELETE" => Method::DELETE,
        _ => return Err(ApiError::local("That request isn't allowed.")),
    };
    // A URL treats "." and ".." (also written %2e) as moves between folders, so no segment may be one.
    let plain_segments = path.len() > 1
        && path[1..].split('/').all(|s| !s.is_empty() && !matches!(s.to_ascii_lowercase().as_str(), "." | ".." | "%2e" | "%2e%2e" | ".%2e" | "%2e."));
    let plain = path.starts_with('/') && !path.contains(['?', '#', '\\', ' ']) && !path.chars().any(char::is_control);
    let token_route = path.starts_with("/auth/") && path != "/auth/device/approve" && path != "/auth/device/deny";
    if !plain || !plain_segments || token_route {
        return Err(ApiError::local("That request isn't allowed."));
    }
    Ok(method)
}

/// Copies a value, then clears the clipboard after a while if it still holds that value.
#[tauri::command]
fn copy_secret(app: AppHandle, value: String) -> Result<(), String> {
    app.clipboard().write_text(value.clone()).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(CLIPBOARD_SECONDS)).await;
        if app.clipboard().read_text().ok().as_deref() == Some(value.as_str()) {
            let _ = app.clipboard().write_text(String::new());
        }
    });
    Ok(())
}

/// Shows the window, optionally at a page ("secrets", "settings", ...).
#[tauri::command]
fn open_main(app: AppHandle, page: Option<String>) {
    show_main(&app);
    if let Some(page) = page {
        let _ = app.emit_to("main", "menu", format!("go:{page}"));
    }
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("only web links can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("panel") {
        let _ = w.hide();
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn toggle_panel(app: &AppHandle) {
    let Some(panel) = app.get_webview_window("panel") else { return };
    if panel.is_visible().unwrap_or(false) {
        let _ = panel.hide();
        return;
    }
    // Under the menu bar icon when its place is known (after a click on it), else at the top right.
    if panel.move_window(Position::TrayBottomCenter).is_err() {
        let _ = panel.move_window(Position::TopRight);
    }
    let _ = panel.show();
    let _ = panel.set_focus();
    let _ = app.emit_to("panel", "panel-opened", ());
}

/// The menu bar at the top of the screen. Items with an id starting "go:" or "do:" are passed to the
/// window, which knows what they mean.
fn app_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str, label: &str, keys: &str| MenuItemBuilder::with_id(id, label).accelerator(keys).build(app);
    let envi = SubmenuBuilder::new(app, "Envi")
        .about(None)
        .item(&MenuItemBuilder::with_id("do:check-update", "Check for Updates…").build(app)?)
        .separator()
        .item(&item("go:settings", "Settings…", "CmdOrCtrl+,")?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item("do:new-secret", "New secret", "CmdOrCtrl+N")?)
        .item(&item("do:new-environment", "New environment", "CmdOrCtrl+Alt+N")?)
        .item(&item("do:new-project", "New project", "CmdOrCtrl+Shift+N")?)
        .separator()
        .item(&item("do:import", "Import .env…", "CmdOrCtrl+O")?)
        .item(&item("do:copy-env", "Copy environment as .env", "CmdOrCtrl+Shift+C")?)
        .separator()
        .close_window()
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&item("do:find", "Find", "CmdOrCtrl+F")?)
        .build()?;
    let go = SubmenuBuilder::new(app, "Go")
        .item(&item("do:palette", "Command menu…", "CmdOrCtrl+K")?)
        .separator()
        .item(&item("go:overview", "Overview", "CmdOrCtrl+1")?)
        .item(&item("go:secrets", "Secrets", "CmdOrCtrl+2")?)
        .item(&item("go:compare", "Compare environments", "CmdOrCtrl+3")?)
        .item(&item("go:sharing", "Sharing", "CmdOrCtrl+4")?)
        .item(&item("go:tokens", "Service tokens", "CmdOrCtrl+5")?)
        .item(&item("go:activity", "Activity", "CmdOrCtrl+6")?)
        .separator()
        .item(&item("do:reload", "Reload", "CmdOrCtrl+R")?)
        .build()?;
    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().separator().fullscreen().build()?;
    MenuBuilder::new(app).items(&[&envi, &file, &edit, &go, &window]).build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let api: Shared = Arc::new(Api::new(api::api_url(), Store::default_store()));
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_positioner::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_panel(app);
                    }
                })
                .build(),
        )
        .manage(api)
        .manage(Synced::default())
        .invoke_handler(tauri::generate_handler![status, sign_in, sign_out, request, recheck, sync_state, watch_project, revoke_service_token, copy_secret, open_main, open_url])
        .setup(|app| {
            // Listen for changes to the chosen project.
            let api = Arc::clone(&*app.state::<Shared>());
            let fresh = Arc::clone(&*app.state::<Synced>());
            tauri::async_runtime::spawn(live::run(app.handle().clone(), api, fresh));

            // Drop cached answers nobody has looked at for a while, secret values included.
            let sync = Arc::clone(&*app.state::<Synced>());
            tauri::async_runtime::spawn(async move {
                loop {
                    tokio::time::sleep(Duration::from_secs(60)).await;
                    sync.cache.drop_idle(cache::IDLE);
                }
            });

            app.set_menu(app_menu(app.handle())?)?;
            app.on_menu_event(|app, e| {
                let id = e.id().as_ref();
                match id {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ if id.starts_with("go:") || id.starts_with("do:") => {
                        show_main(app);
                        let _ = app.emit_to("main", "menu", id.to_string());
                    }
                    _ => {}
                }
            });
            // Option-Command-E opens the panel from anywhere. Another app may hold it already.
            let _ = app.global_shortcut().register(Shortcut::new(Some(Modifiers::ALT | Modifiers::SUPER), Code::KeyE));

            let open = MenuItem::with_id(app, "open", "Open Envi", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Envi", true, Some("CmdOrCtrl+Q"))?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::with_id("envi")
                .icon_templated(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .tooltip("Envi  ⌥⌘E")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, e| {
                    tauri_plugin_positioner::on_tray_event(tray.app_handle(), &e);
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        toggle_panel(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // The panel behaves like a menu: it goes away when you click elsewhere.
            WindowEvent::Focused(false) if window.label() == "panel" => {
                let _ = window.hide();
            }
            // Closing the window keeps Envi in the menu bar; Quit is in the menu.
            WindowEvent::CloseRequested { api, .. } if window.label() == "main" => {
                api.prevent_close();
                let _ = window.hide();
            }
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("error while building Envi")
        .run(|_app, _event| {
            // Clicking the Dock icon brings the window back after it was closed.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_api_paths_are_allowed() {
        assert_eq!(allowed("GET", "/projects").unwrap(), Method::GET);
        assert_eq!(allowed("DELETE", "/environments/ab-12/secrets/a%2Fb%20c").unwrap(), Method::DELETE);
        assert_eq!(allowed("POST", "/auth/device/approve").unwrap(), Method::POST);
    }

    #[test]
    fn unknown_methods_are_refused() {
        assert!(allowed("TRACE", "/projects").is_err());
        assert!(allowed("get", "/projects").is_err());
    }

    #[test]
    fn paths_that_leave_the_api_or_add_a_query_are_refused() {
        for p in ["", "/", "projects", "//evil.com", "/a/../b", "/a/%2E%2E/b", "/a/./b", "/a/.%2e", "/p?x=1", "/p#x", "/a b", "/a\\b", "/a\n"] {
            assert!(allowed("GET", p).is_err(), "{p:?} should be refused");
        }
    }

    #[test]
    fn token_routes_stay_on_the_rust_side() {
        for p in ["/auth/refresh", "/auth/logout", "/auth/device/token", "/auth/api-key", "/auth/verify-otp"] {
            assert!(allowed("POST", p).is_err(), "{p} should be refused");
        }
    }
}
