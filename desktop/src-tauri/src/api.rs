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

pub struct Api {
    pub base: String,
    pub store: Store,
    http: reqwest::Client,
}

impl Api {
    pub fn new(base: String, store: Store) -> Api {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .user_agent(concat!("envi-desktop/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("http client");
        Api { base, store, http }
    }

    /// One request with no sign-in handling. 204 and empty bodies come back as null.
    async fn raw(&self, method: Method, path: &str, body: Option<&Value>, token: Option<&str>) -> Result<Value, ApiError> {
        let mut req = self.http.request(method, format!("{}{}", self.base, path)).header("Accept", "application/json");
        if let Some(t) = token {
            req = req.bearer_auth(t);
        }
        if let Some(b) = body {
            req = req.json(b);
        }
        let res = req.send().await.map_err(|e| ApiError::new(0, "offline", format!("Can't reach {}: {e}", self.base)))?;
        let status = res.status().as_u16();
        let text = res.text().await.unwrap_or_default();
        if status >= 400 {
            let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            let code = v["code"].as_str().unwrap_or("").to_string();
            let message = v["error"].as_str().map(str::to_string).unwrap_or_else(|| format!("The server answered {status}."));
            return Err(ApiError { status, code, message });
        }
        if text.trim().is_empty() {
            return Ok(Value::Null);
        }
        serde_json::from_str(&text).map_err(|_| ApiError::local("The server sent a reply the app can't read."))
    }

    /// A signed-in request. Refreshes an expired access token, and retries once after a 401.
    pub async fn call(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, ApiError> {
        if let Ok(t) = std::env::var("ENVI_TOKEN") {
            if !t.trim().is_empty() {
                return self.raw(method, path, body.as_ref(), Some(t.trim())).await;
            }
        }
        let s = self.store.load().map_err(ApiError::local)?.ok_or_else(ApiError::not_signed_in)?;
        let token = if s.access_expired() { self.refresh(&s.refresh).await? } else { s.access.clone() };
        match self.raw(method.clone(), path, body.as_ref(), Some(&token)).await {
            Err(e) if e.status == 401 => {
                let fresh = self.refresh(&s.refresh).await?;
                self.raw(method, path, body.as_ref(), Some(&fresh)).await
            }
            other => other,
        }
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
