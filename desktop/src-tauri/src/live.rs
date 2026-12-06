// Keeps a WebSocket open to the chosen project's live channel. When the API says something changed, the
// cache is checked at once instead of at the next poll. Servers without live updates are polled only.

use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error as WsError, Message};

use crate::{check, Shared, Synced};

// Sent so proxies don't close a quiet connection. The Durable Object answers "pong" without waking.
const PING_EVERY: Duration = Duration::from_secs(30);
// Waits between attempts after a failure, doubling up to the last.
const RETRY_FIRST: Duration = Duration::from_secs(2);
const RETRY_LAST: Duration = Duration::from_secs(60);
// A server without live updates (self-hosted) is asked again only this often.
const UNAVAILABLE_RETRY: Duration = Duration::from_secs(10 * 60);

/// The project to watch. Either window sets it when its choice changes.
#[derive(Default)]
pub struct Watch {
    project: Mutex<Option<String>>,
    changed: Notify,
}

impl Watch {
    pub fn set(&self, project: Option<String>) {
        let mut cur = self.project.lock().unwrap();
        if *cur != project {
            *cur = project;
            self.changed.notify_waiters();
        }
    }

    fn get(&self) -> Option<String> {
        self.project.lock().unwrap().clone()
    }
}

/// The address of a project's live channel: the API address with ws or wss in front.
pub fn live_url(base: &str, project: &str) -> String {
    let rest = base.strip_prefix("https://").map(|r| format!("wss://{r}")).or_else(|| base.strip_prefix("http://").map(|r| format!("ws://{r}")));
    format!("{}/projects/{}/live", rest.unwrap_or_else(|| base.to_string()), project)
}

/// Runs for the life of the app.
pub async fn run(app: AppHandle, api: Shared, fresh: Synced) {
    let mut wait = RETRY_FIRST;
    let mut force_refresh = false;
    loop {
        let Some(project) = fresh.watch.get() else {
            fresh.watch.changed.notified().await;
            continue;
        };
        let token = match api.access_token(force_refresh).await {
            Ok(t) => t,
            Err(_) => {
                pause(&fresh, wait).await;
                wait = (wait * 2).min(RETRY_LAST);
                continue;
            }
        };
        force_refresh = false;
        let Ok(mut request) = live_url(&api.base, &project).into_client_request() else { return };
        if let Ok(value) = format!("Bearer {token}").parse() {
            request.headers_mut().insert("Authorization", value);
        }
        match tokio_tungstenite::connect_async(request).await {
            Ok((socket, _)) => {
                wait = RETRY_FIRST;
                set_live(&app, &fresh, true);
                // Anything that changed while there was no connection.
                tauri::async_runtime::spawn(check(app.clone(), Arc::clone(&api), Arc::clone(&fresh), fresh.cache.due_now()));
                listen(&app, &api, &fresh, socket, &project).await;
                set_live(&app, &fresh, false);
                continue;
            }
            Err(WsError::Http(res)) if res.status() == 501 => {
                pause(&fresh, UNAVAILABLE_RETRY).await;
                continue;
            }
            Err(WsError::Http(res)) if res.status() == 401 => force_refresh = true,
            Err(_) => {}
        }
        pause(&fresh, wait).await;
        wait = (wait * 2).min(RETRY_LAST);
    }
}

type Socket = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// Reads messages until the connection ends or another project is chosen.
async fn listen(app: &AppHandle, api: &Shared, fresh: &Synced, socket: Socket, project: &str) {
    let (mut send, mut receive) = socket.split();
    let mut ping = tokio::time::interval(PING_EVERY);
    ping.tick().await;
    loop {
        tokio::select! {
            message = receive.next() => match message {
                Some(Ok(Message::Text(text))) if text.contains("\"changed\"") => {
                    tauri::async_runtime::spawn(check(app.clone(), Arc::clone(api), Arc::clone(fresh), fresh.cache.due_now()));
                }
                Some(Ok(Message::Close(_))) | Some(Err(_)) | None => return,
                Some(Ok(_)) => {}
            },
            _ = ping.tick() => {
                // A choice made just before this loop started could miss the wake-up below.
                if fresh.watch.get().as_deref() != Some(project) || send.send(Message::text("ping")).await.is_err() {
                    return;
                }
            }
            _ = fresh.watch.changed.notified() => {
                let _ = send.close().await;
                return;
            }
        }
    }
}

/// Waits, but stops early when another project is chosen.
async fn pause(fresh: &Synced, wait: Duration) {
    tokio::select! {
        _ = tokio::time::sleep(wait) => {}
        _ = fresh.watch.changed.notified() => {}
    }
}

fn set_live(app: &AppHandle, fresh: &Synced, on: bool) {
    if fresh.live.swap(on, Ordering::SeqCst) != on {
        let _ = app.emit("sync", fresh.state());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_live_address_follows_the_api_address() {
        assert_eq!(live_url("https://api.envisecrets.com", "p1"), "wss://api.envisecrets.com/projects/p1/live");
        assert_eq!(live_url("http://127.0.0.1:8090", "p1"), "ws://127.0.0.1:8090/projects/p1/live");
    }

    #[test]
    fn choosing_the_same_project_again_changes_nothing() {
        let w = Watch::default();
        w.set(Some("p1".into()));
        assert_eq!(w.get().as_deref(), Some("p1"));
        w.set(None);
        assert_eq!(w.get(), None);
    }
}
