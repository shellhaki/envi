// The Envi desktop app: a window and a menu bar panel, both its own client of the Envi API.

mod api;
mod session;

use std::sync::Arc;
use std::time::Duration;

use reqwest::Method;
use serde_json::{json, Value};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_positioner::{Position, WindowExt};

use api::{Api, ApiError, DeviceCode};
use session::Store;

type Shared = Arc<Api>;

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
async fn sign_in(app: AppHandle, api: State<'_, Shared>) -> Result<DeviceCode, ApiError> {
    let d = api.start_device().await?;
    let target = if d.verification_uri_complete.is_empty() { &d.verification_uri } else { &d.verification_uri_complete };
    let _ = app.opener().open_url(target, None::<&str>);
    let api = Arc::clone(&api);
    let pending = d.clone();
    tauri::async_runtime::spawn(async move {
        let result = api.finish_device(&pending).await;
        let _ = app.emit("auth-changed", json!({ "ok": result.is_ok(), "error": result.err().map(|e| e.message) }));
    });
    Ok(d)
}

#[tauri::command]
async fn sign_out(app: AppHandle, api: State<'_, Shared>) -> Result<(), ApiError> {
    api.sign_out().await?;
    let _ = app.emit("auth-changed", json!({ "ok": false }));
    Ok(())
}

#[tauri::command]
async fn projects(api: State<'_, Shared>) -> Result<Value, ApiError> {
    api.call(Method::GET, "/projects", None).await
}

#[tauri::command]
async fn environments(api: State<'_, Shared>, project_id: String) -> Result<Value, ApiError> {
    api.call(Method::GET, &format!("/projects/{}/environments", seg(&project_id)), None).await
}

/// Every value in an environment plus its revision: `{values: {KEY: value}, revision}`.
#[tauri::command]
async fn snapshot(api: State<'_, Shared>, environment_id: String) -> Result<Value, ApiError> {
    api.call(Method::GET, &format!("/environments/{}/secrets/snapshot", seg(&environment_id)), None).await
}

/// Writes several values in one write. Keys left out are kept. The server answers 409
/// `stale_revision` when someone else wrote since `expected_revision`.
#[tauri::command]
async fn save_secrets(api: State<'_, Shared>, environment_id: String, values: Value, expected_revision: i64) -> Result<Value, ApiError> {
    let body = json!({ "values": values, "expected_revision": expected_revision });
    api.call(Method::PUT, &format!("/environments/{}/secrets/snapshot", seg(&environment_id)), Some(body)).await
}

#[tauri::command]
async fn delete_secret(api: State<'_, Shared>, environment_id: String, key: String) -> Result<(), ApiError> {
    // A URL treats "." and ".." as moves between folders, so these two names can't be sent as a segment.
    if key == "." || key == ".." {
        return Err(ApiError::local("Delete this secret from the CLI."));
    }
    api.call(Method::DELETE, &format!("/environments/{}/secrets/{}", seg(&environment_id), escape(&key)), None).await.map(|_| ())
}

/// Recent audit events for an organization: who read or changed what, and when.
#[tauri::command]
async fn activity(api: State<'_, Shared>, org_id: String) -> Result<Value, ApiError> {
    api.call(Method::GET, &format!("/orgs/{}/audit-events", seg(&org_id)), None).await
}

/// Approves a waiting `envi auth` with the code the CLI printed.
#[tauri::command]
async fn approve_cli(api: State<'_, Shared>, user_code: String) -> Result<(), ApiError> {
    api.call(Method::POST, "/auth/device/approve", Some(json!({ "user_code": user_code.trim().to_uppercase() }))).await.map(|_| ())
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

#[tauri::command]
fn open_main(app: AppHandle) {
    show_main(&app);
}

#[tauri::command]
fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("only web links can be opened".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Keeps ids from changing the path they are put in.
fn seg(id: &str) -> String {
    id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect()
}

/// Percent-encodes a secret name for one path segment. Names may hold any character but `=`.
fn escape(key: &str) -> String {
    key.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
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
    let _ = panel.move_window(Position::TrayBottomCenter);
    let _ = panel.show();
    let _ = panel.set_focus();
    let _ = app.emit_to("panel", "panel-opened", ());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let api: Shared = Arc::new(Api::new(api::api_url(), Store::default_store()));
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_positioner::init())
        .manage(api)
        .invoke_handler(tauri::generate_handler![status, sign_in, sign_out, projects, environments, snapshot, save_secrets, delete_secret, activity, approve_cli, copy_secret, open_main, open_url])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "Open Envi", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Envi", true, Some("CmdOrCtrl+Q"))?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::with_id("envi")
                .icon_templated(tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?)
                .tooltip("Envi")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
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
    fn seg_drops_anything_that_could_change_the_path() {
        assert_eq!(seg("ab-12_c"), "ab-12_c");
        assert_eq!(seg("../admin?x=1"), "adminx1");
    }

    #[test]
    fn escape_keeps_a_key_inside_one_segment() {
        assert_eq!(escape("DATABASE_URL"), "DATABASE_URL");
        assert_eq!(escape("a/b c"), "a%2Fb%20c");
        assert_eq!(escape("../x"), "..%2Fx");
        assert_eq!(escape("é"), "%C3%A9");
    }
}
