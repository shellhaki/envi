// Talks to the Envi API. Tokens stay here, on the Rust side; the interface never sees them.

use std::time::Duration;

use reqwest::Method;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::session::{config_dir, now, Session, Store};

pub const DEFAULT_API_URL: &str = "https://api.envisecrets.com";

/// An error the interface can show. `code` is "not_signed_in" when the person has to sign in again.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ApiError {
    pub status: u16,
    pub code: String,
    pub message: String,
}

impl ApiError {
    fn new(status: u16, code: &str, message: impl Into<String>) -> ApiError {
        ApiError { status, code: code.into(), message: message.into() }
    }
    pub fn not_signed_in() -> ApiError {
        ApiError::new(401, "not_signed_in", "Sign in to Envi to continue.")
    }
    pub fn local(message: impl Into<String>) -> ApiError {
        ApiError::new(0, "local", message)
    }
}

/// The API address, chosen the way the CLI chooses it: ENVI_API_URL, then the URL saved by
/// `envi set-url`, then Envi Cloud.
pub fn api_url() -> String {
    if let Ok(v) = std::env::var("ENVI_API_URL") {
        if !v.trim().is_empty() {
            return v.trim().trim_end_matches('/').to_string();
        }
    }
    if let Ok(v) = std::fs::read_to_string(config_dir().join("api_url")) {
        if !v.trim().is_empty() {
            return v.trim().trim_end_matches('/').to_string();
        }
    }
    DEFAULT_API_URL.to_string()
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
    #[serde(default)]
    expires_in: i64,
}

impl Tokens {
    fn session(self) -> Result<Session, ApiError> {
        if self.access_token.is_empty() || self.refresh_token.is_empty() {
            return Err(ApiError::local("The server sent an incomplete sign-in."));
        }
        let expiry = if self.expires_in > 0 { now() + self.expires_in } else { 0 };
        Ok(Session { access: self.access_token, refresh: self.refresh_token, access_expiry: expiry })
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    #[serde(default)]
    pub verification_uri_complete: String,
    #[serde(default)]
    pub expires_in: u64,
    #[serde(default)]
    pub interval: u64,
}

/// An answer and its ETag. `value` is None when the server said 304: what you hold is current.
pub struct Reply {
    pub value: Option<Value>,
    pub etag: Option<String>,
}

pub struct Api {
    pub base: String,
    pub store: Store,
    http: reqwest::Client,
}

impl Api {
    pub fn new(base: String, store: Store) -> Api {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .connect_timeout(Duration::from_secs(5))
            .user_agent(concat!("envi-desktop/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("http client");
        Api { base, store, http }
    }

    /// One request with no sign-in handling. 204 and empty bodies come back as null.
    async fn raw(&self, method: Method, path: &str, body: Option<&Value>, token: Option<&str>) -> Result<Value, ApiError> {
        self.raw_with(method, path, body, token, None).await
    }

    async fn raw_with(&self, method: Method, path: &str, body: Option<&Value>, token: Option<&str>, header: Option<(&str, &str)>) -> Result<Value, ApiError> {
        Ok(self.raw_reply(method, path, body, token, header).await?.value.unwrap_or(Value::Null))
    }

    /// One request, keeping the ETag. A 304 comes back with no value.
    async fn raw_reply(&self, method: Method, path: &str, body: Option<&Value>, token: Option<&str>, header: Option<(&str, &str)>) -> Result<Reply, ApiError> {
        let mut req = self.http.request(method, format!("{}{}", self.base, path)).header("Accept", "application/json");
        if let Some((name, value)) = header {
            req = req.header(name, value);
        }
        if let Some(t) = token {
            req = req.bearer_auth(t);
        }
        if let Some(b) = body {
            req = req.json(b);
        }
        let res = req.send().await.map_err(|e| ApiError::new(0, "offline", format!("Can't reach {}: {e}", self.base)))?;
        let status = res.status().as_u16();
        let etag = res.headers().get("etag").and_then(|v| v.to_str().ok()).map(str::to_string);
        if status == 304 {
            return Ok(Reply { value: None, etag });
        }
        let text = res.text().await.unwrap_or_default();
        if status >= 400 {
            let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            let code = v["code"].as_str().unwrap_or("").to_string();
            let message = v["error"].as_str().map(str::to_string).unwrap_or_else(|| format!("The server answered {status}."));
            return Err(ApiError { status, code, message });
        }
        if text.trim().is_empty() {
            return Ok(Reply { value: Some(Value::Null), etag });
        }
        let value = serde_json::from_str(&text).map_err(|_| ApiError::local("The server sent a reply the app can't read."))?;
        Ok(Reply { value: Some(value), etag })
    }

    /// A signed-in request. Refreshes an expired access token, and retries once after a 401.
    pub async fn call(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, ApiError> {
        self.call_with(method, path, body, None).await
    }

    /// call, with one extra header.
    pub async fn call_with(&self, method: Method, path: &str, body: Option<Value>, header: Option<(&str, &str)>) -> Result<Value, ApiError> {
        Ok(self.call_reply(method, path, body, header).await?.value.unwrap_or(Value::Null))
    }

    /// call_with, keeping the ETag. Send `If-None-Match` as the header to get no value back when
    /// nothing changed.
    pub async fn call_reply(&self, method: Method, path: &str, body: Option<Value>, header: Option<(&str, &str)>) -> Result<Reply, ApiError> {
        if let Ok(t) = std::env::var("ENVI_TOKEN") {
            if !t.trim().is_empty() {
                return self.raw_reply(method, path, body.as_ref(), Some(t.trim()), header).await;
            }
        }
        let s = self.store.load().map_err(ApiError::local)?.ok_or_else(ApiError::not_signed_in)?;
        let token = if s.access_expired() { self.refresh(&s.refresh).await? } else { s.access.clone() };
        match self.raw_reply(method.clone(), path, body.as_ref(), Some(&token), header).await {
            Err(e) if e.status == 401 => {
                let fresh = self.refresh(&s.refresh).await?;
                self.raw_reply(method, path, body.as_ref(), Some(&fresh), header).await
            }
            other => other,
        }
    }

    /// A current access token for a connection the API client doesn't make itself (the live WebSocket).
    /// `force` swaps the refresh token even if the saved one looks current, after the server refused it.
    pub async fn access_token(&self, force: bool) -> Result<String, ApiError> {
        if let Ok(t) = std::env::var("ENVI_TOKEN") {
            if !t.trim().is_empty() {
                return Ok(t.trim().to_string());
            }
        }
        let s = self.store.load().map_err(ApiError::local)?.ok_or_else(ApiError::not_signed_in)?;
        if force || s.access_expired() { self.refresh(&s.refresh).await } else { Ok(s.access) }
    }

    /// Whether the API answers at all. Needs no sign-in.
    pub async fn reachable(&self) -> bool {
        self.raw(Method::GET, "/health", None, None).await.is_ok()
    }

    /// Swaps a refresh token for a new pair. Refresh tokens work once, and the CLI shares this
    /// store: if it already swapped the token, use the pair it saved instead of failing.
    async fn refresh(&self, used: &str) -> Result<String, ApiError> {
        if let Some(fresh) = self.saved_by_someone_else(used) {
            return Ok(fresh);
        }
        match self.raw(Method::POST, "/auth/refresh", Some(&json!({ "refresh_token": used })), None).await {
            Ok(v) => {
                let s = serde_json::from_value::<Tokens>(v).map_err(|_| ApiError::not_signed_in())?.session()?;
                self.store.save(&s).map_err(ApiError::local)?;
                Ok(s.access)
            }
            Err(e) if e.status == 0 && e.code == "offline" => Err(e),
            Err(_) => self.saved_by_someone_else(used).ok_or_else(ApiError::not_signed_in),
        }
    }

    fn saved_by_someone_else(&self, used: &str) -> Option<String> {
        match self.store.load() {
            Ok(Some(cur)) if cur.refresh != used => Some(cur.access),
            _ => None,
        }
    }

    pub async fn start_device(&self) -> Result<DeviceCode, ApiError> {
        let v = self.raw(Method::POST, "/auth/device/code", None, None).await?;
        let d: DeviceCode = serde_json::from_value(v).map_err(|_| ApiError::local("The server sent an unexpected sign-in reply."))?;
        if d.device_code.is_empty() || d.user_code.is_empty() {
            return Err(ApiError::local("The server sent an unexpected sign-in reply."));
        }
        Ok(d)
    }

    /// Polls until the browser approves, then saves the session. Mirrors the CLI's pollForToken.
    pub async fn finish_device(&self, d: &DeviceCode) -> Result<(), ApiError> {
        let mut interval = Duration::from_secs(if d.interval > 0 { d.interval } else { 5 });
        let deadline = now() + if d.expires_in > 0 { d.expires_in as i64 } else { 600 };
        loop {
            tokio::time::sleep(interval).await;
            if now() > deadline {
                return Err(ApiError::local("The sign-in code expired. Try again."));
            }
            match self.raw(Method::POST, "/auth/device/token", Some(&json!({ "device_code": d.device_code })), None).await {
                Ok(v) => {
                    let s = serde_json::from_value::<Tokens>(v).map_err(|_| ApiError::local("The server sent an incomplete sign-in."))?.session()?;
                    return self.store.save(&s).map_err(ApiError::local);
                }
                Err(e) => match e.code.as_str() {
                    "authorization_pending" => {}
                    "slow_down" => interval += Duration::from_secs(5),
                    "access_denied" => return Err(ApiError::local("Sign-in was denied in the browser.")),
                    "expired_token" => return Err(ApiError::local("The sign-in code expired. Try again.")),
                    _ if e.code == "offline" => {}
                    _ => return Err(e),
                },
            }
        }
    }

    /// Revokes the session upstream (best effort) and forgets it here and in the CLI.
    pub async fn sign_out(&self) -> Result<(), ApiError> {
        if let Ok(Some(s)) = self.store.load() {
            let _ = self.raw(Method::POST, "/auth/logout", Some(&json!({ "refresh_token": s.refresh })), None).await;
        }
        self.store.clear().map_err(ApiError::local)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    /// A tiny HTTP server. `answer` gets "METHOD /path", the bearer token and the body, and returns
    /// a status and body. Every request it saw is kept in order.
    async fn fake(answer: fn(&str, &str, &str) -> (u16, String)) -> (String, Arc<Mutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = Arc::clone(&seen);
        tokio::spawn(async move {
            loop {
                let (mut sock, _) = listener.accept().await.unwrap();
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                // Read the head, then as much body as Content-Length says.
                let (head, mut body) = loop {
                    let n = sock.read(&mut chunk).await.unwrap();
                    buf.extend_from_slice(&chunk[..n]);
                    if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        break (String::from_utf8_lossy(&buf[..i]).to_string(), buf[i + 4..].to_vec());
                    }
                };
                let header = |name: &str| {
                    head.lines().find_map(|l| l.split_once(':').filter(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.trim().to_string()))
                };
                let len: usize = header("content-length").and_then(|v| v.parse().ok()).unwrap_or(0);
                while body.len() < len {
                    let n = sock.read(&mut chunk).await.unwrap();
                    body.extend_from_slice(&chunk[..n]);
                }
                let line: Vec<&str> = head.lines().next().unwrap().split(' ').collect();
                let mut route = format!("{} {}", line[0], line[1]);
                if let Some(held) = header("if-none-match") {
                    route.push_str(&format!(" if {held}"));
                }
                let token = header("authorization").unwrap_or_default().trim_start_matches("Bearer ").to_string();
                let body = String::from_utf8_lossy(&body).to_string();
                log.lock().unwrap().push(format!("{route} [{token}]"));
                let (status, reply) = answer(&route, &token, &body);
                let res = format!("HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nETag: \"rev-7\"\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}", reply.len());
                sock.write_all(res.as_bytes()).await.unwrap();
            }
        });
        (base, seen)
    }

    fn api(base: String) -> (tempfile::TempDir, Api) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store { path: dir.path().join("session.db") };
        (dir, Api::new(base, store))
    }

    fn pair(access: &str, refresh: &str) -> String {
        json!({ "access_token": access, "refresh_token": refresh, "expires_in": 900 }).to_string()
    }

    #[tokio::test]
    async fn no_session_means_not_signed_in() {
        let (base, _) = fake(|_, _, _| (200, "{}".into())).await;
        let (_d, a) = api(base);
        assert_eq!(a.call(Method::GET, "/projects", None).await.unwrap_err().code, "not_signed_in");
    }

    #[tokio::test]
    async fn an_expired_token_is_refreshed_before_the_call_and_saved() {
        let (base, seen) = fake(|route, token, body| match route {
            "POST /auth/refresh" if body.contains("r1") => (200, pair("a2", "r2")),
            "GET /projects" if token == "a2" => (200, "[]".into()),
            _ => (401, "{}".into()),
        })
        .await;
        let (_d, a) = api(base);
        a.store.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 1 }).unwrap();
        assert_eq!(a.call(Method::GET, "/projects", None).await.unwrap(), json!([]));
        assert_eq!(a.store.load().unwrap().unwrap().refresh, "r2");
        assert_eq!(*seen.lock().unwrap(), vec!["POST /auth/refresh []", "GET /projects [a2]"]);
    }

    #[tokio::test]
    async fn a_401_refreshes_once_and_retries() {
        let (base, seen) = fake(|route, token, _| match route {
            "POST /auth/refresh" => (200, pair("a2", "r2")),
            "GET /me" if token == "a2" => (200, r#"{"Email":"x"}"#.into()),
            _ => (401, r#"{"code":"unauthorized","error":"authentication required"}"#.into()),
        })
        .await;
        let (_d, a) = api(base);
        a.store.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 0 }).unwrap();
        assert_eq!(a.call(Method::GET, "/me", None).await.unwrap()["Email"], "x");
        assert_eq!(seen.lock().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn a_refresh_lost_to_the_cli_uses_the_pair_the_cli_saved() {
        // The server refuses r1 because the CLI already swapped it; the CLI saved a3/r3 meanwhile.
        static STORE: Mutex<Option<std::path::PathBuf>> = Mutex::new(None);
        let (base, _) = fake(|route, token, _| match route {
            "POST /auth/refresh" => {
                let path = STORE.lock().unwrap().clone().unwrap();
                Store { path }.save(&Session { access: "a3".into(), refresh: "r3".into(), access_expiry: 0 }).unwrap();
                (401, r#"{"code":"invalid_refresh","error":"refresh token already used"}"#.into())
            }
            "GET /me" if token == "a3" => (200, "{}".into()),
            _ => (401, "{}".into()),
        })
        .await;
        let (_d, a) = api(base);
        *STORE.lock().unwrap() = Some(a.store.path.clone());
        a.store.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 1 }).unwrap();
        assert_eq!(a.call(Method::GET, "/me", None).await.unwrap(), json!({}));
    }

    #[tokio::test]
    async fn a_refused_refresh_with_nothing_newer_means_sign_in_again() {
        let (base, _) = fake(|_, _, _| (401, "{}".into())).await;
        let (_d, a) = api(base);
        a.store.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 1 }).unwrap();
        assert_eq!(a.call(Method::GET, "/me", None).await.unwrap_err(), ApiError::not_signed_in());
    }

    #[tokio::test]
    async fn errors_carry_the_servers_code_and_message() {
        let (base, _) = fake(|route, _, _| match route {
            "PUT /bad" => (409, r#"{"code":"stale_revision","error":"someone else wrote first"}"#.into()),
            _ => (500, "oops".into()),
        })
        .await;
        let (_d, a) = api(base);
        let e = a.raw(Method::PUT, "/bad", Some(&json!({})), Some("t")).await.unwrap_err();
        assert_eq!(e, ApiError { status: 409, code: "stale_revision".into(), message: "someone else wrote first".into() });
        let e = a.raw(Method::GET, "/other", None, Some("t")).await.unwrap_err();
        assert_eq!((e.status, e.code.as_str(), e.message.as_str()), (500, "", "The server answered 500."));
    }

    #[tokio::test]
    async fn an_unreachable_server_is_offline_not_signed_out() {
        let (_d, a) = api("http://127.0.0.1:9".into());
        a.store.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 1 }).unwrap();
        assert_eq!(a.call(Method::GET, "/me", None).await.unwrap_err().code, "offline");
    }

    #[tokio::test]
    async fn a_held_etag_gets_no_value_when_nothing_changed() {
        let (base, _) = fake(|route, _, _| match route {
            "GET /environments/e/secrets/snapshot if \"rev-7\"" => (304, String::new()),
            "GET /environments/e/secrets/snapshot" => (200, r#"{"values":{"A":"1"},"revision":7}"#.into()),
            _ => (404, "{}".into()),
        })
        .await;
        let (_dir, api) = api(base);
        api.store.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 0 }).unwrap();

        let first = api.call_reply(Method::GET, "/environments/e/secrets/snapshot", None, None).await.unwrap();
        assert_eq!(first.value.unwrap()["revision"], 7);
        let tag = first.etag.unwrap();
        assert_eq!(tag, "\"rev-7\"");

        let again = api.call_reply(Method::GET, "/environments/e/secrets/snapshot", None, Some(("If-None-Match", &tag))).await.unwrap();
        assert!(again.value.is_none());
    }
}
