// Keeps the last answer to each GET so a window can show it at once while the API is asked again in the
// background. Everything stays in memory, and entries nobody has looked at for a while are dropped.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;

/// Entries unused for this long are dropped, so secret values don't sit in memory.
pub const IDLE: Duration = Duration::from_secs(15 * 60);
/// An entry checked this recently is not checked again.
pub const FRESH: Duration = Duration::from_secs(5);
/// Only entries a window used this recently are checked in the background.
pub const RECENT: Duration = Duration::from_secs(5 * 60);

struct Entry {
    value: Value,
    etag: Option<String>,
    used: Instant,
    checked: Instant,
    checking: bool,
}

#[derive(Default)]
pub struct Cache {
    entries: Mutex<HashMap<String, Entry>>,
}

impl Cache {
    /// The saved answer for a path, and whether the caller should check it now. Saying yes marks the
    /// check as started, so two callers never check the same path at once.
    pub fn get(&self, path: &str) -> Option<(Value, bool)> {
        let mut map = self.entries.lock().unwrap();
        let e = map.get_mut(path)?;
        e.used = Instant::now();
        let due = !e.checking && e.checked.elapsed() >= FRESH;
        if due {
            e.checking = true;
        }
        Some((e.value.clone(), due))
    }

    pub fn etag(&self, path: &str) -> Option<String> {
        self.entries.lock().unwrap().get(path).and_then(|e| e.etag.clone())
    }

    /// Saves a fresh answer. True if it differs from the one saved before.
    pub fn put(&self, path: &str, value: Value, etag: Option<String>) -> bool {
        let mut map = self.entries.lock().unwrap();
        let now = Instant::now();
        let used = map.get(path).map_or(now, |e| e.used);
        let changed = map.get(path).is_some_and(|e| e.value != value);
        map.insert(path.to_string(), Entry { value, etag, used, checked: now, checking: false });
        changed
    }

    /// The API said the saved answer is still current.
    pub fn unchanged(&self, path: &str) {
        if let Some(e) = self.entries.lock().unwrap().get_mut(path) {
            e.checked = Instant::now();
            e.checking = false;
        }
    }

    /// A check failed; the saved answer stays and can be checked again later.
    pub fn check_failed(&self, path: &str) {
        if let Some(e) = self.entries.lock().unwrap().get_mut(path) {
            e.checking = false;
        }
    }

    pub fn remove(&self, path: &str) {
        self.entries.lock().unwrap().remove(path);
    }

    /// Paths used lately and not checked lately, marked as being checked.
    pub fn due(&self) -> Vec<String> {
        self.due_after(FRESH)
    }

    /// Paths used lately and not checked for at least `age`, marked as being checked.
    pub fn due_after(&self, age: Duration) -> Vec<String> {
        let mut map = self.entries.lock().unwrap();
        let mut out = Vec::new();
        for (path, e) in map.iter_mut() {
            if !e.checking && e.used.elapsed() < RECENT && e.checked.elapsed() >= age {
                e.checking = true;
                out.push(path.clone());
            }
        }
        out.sort();
        out
    }

    /// Paths used lately, however recently checked, marked as being checked. For when the API said
    /// something changed.
    pub fn due_now(&self) -> Vec<String> {
        let mut map = self.entries.lock().unwrap();
        let mut out = Vec::new();
        for (path, e) in map.iter_mut() {
            if !e.checking && e.used.elapsed() < RECENT {
                e.checking = true;
                out.push(path.clone());
            }
        }
        out.sort();
        out
    }

    /// Drops entries nobody has used for longer than `idle`.
    pub fn drop_idle(&self, idle: Duration) {
        self.entries.lock().unwrap().retain(|_, e| e.used.elapsed() < idle);
    }

    pub fn clear(&self) {
        self.entries.lock().unwrap().clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // Pretends an entry was last checked long ago, so it is due again.
    fn age(cache: &Cache, path: &str) {
        cache.entries.lock().unwrap().get_mut(path).unwrap().checked = Instant::now() - FRESH;
    }

    #[test]
    fn nothing_saved_means_no_answer() {
        assert!(Cache::default().get("/projects").is_none());
    }

    #[test]
    fn a_fresh_answer_is_not_checked_again_at_once() {
        let c = Cache::default();
        c.put("/projects", json!([1]), None);
        assert_eq!(c.get("/projects"), Some((json!([1]), false)));
        assert!(c.due().is_empty());
    }

    #[test]
    fn an_old_answer_is_checked_by_only_one_caller() {
        let c = Cache::default();
        c.put("/projects", json!([1]), None);
        age(&c, "/projects");
        assert_eq!(c.get("/projects"), Some((json!([1]), true)));
        assert_eq!(c.get("/projects"), Some((json!([1]), false)));
        assert!(c.due().is_empty());
        c.check_failed("/projects");
        assert_eq!(c.due(), vec!["/projects".to_string()]);
    }

    #[test]
    fn put_says_whether_the_answer_changed() {
        let c = Cache::default();
        assert!(!c.put("/p", json!({"a": 1}), Some("\"rev-1\"".into())));
        assert!(!c.put("/p", json!({"a": 1}), Some("\"rev-1\"".into())));
        assert!(c.put("/p", json!({"a": 2}), Some("\"rev-2\"".into())));
        assert_eq!(c.etag("/p").as_deref(), Some("\"rev-2\""));
    }

    #[test]
    fn unchanged_ends_the_check() {
        let c = Cache::default();
        c.put("/p", json!(1), None);
        age(&c, "/p");
        assert_eq!(c.due(), vec!["/p".to_string()]);
        c.unchanged("/p");
        assert!(c.due().is_empty());
        assert_eq!(c.get("/p"), Some((json!(1), false)));
    }

    #[test]
    fn a_change_from_the_api_checks_even_fresh_answers() {
        let c = Cache::default();
        c.put("/p", json!(1), None);
        assert!(c.due().is_empty());
        assert_eq!(c.due_now(), vec!["/p".to_string()]);
        assert!(c.due_now().is_empty());
    }

    #[test]
    fn idle_entries_are_dropped_and_clear_drops_all() {
        let c = Cache::default();
        c.put("/a", json!(1), None);
        c.drop_idle(IDLE);
        assert!(c.get("/a").is_some());
        c.drop_idle(Duration::ZERO);
        assert!(c.get("/a").is_none());
        c.put("/b", json!(1), None);
        c.clear();
        assert!(c.get("/b").is_none());
    }
}
