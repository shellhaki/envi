// The sign-in session, kept in the same SQLite file the envi CLI uses, so one sign-in covers both.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};

#[derive(Debug, Clone, PartialEq)]
pub struct Session {
    pub access: String,
    pub refresh: String,
    /// Unix seconds when the access token expires; 0 when unknown.
    pub access_expiry: i64,
}

impl Session {
    pub fn access_expired(&self) -> bool {
        self.access_expiry > 0 && now() >= self.access_expiry
    }
}

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// The CLI's config folder: ENVI_CONFIG_DIR, or envi/ in the user's config folder
/// (~/Library/Application Support/envi on macOS, as Go's os.UserConfigDir gives).
pub fn config_dir() -> PathBuf {
    if let Ok(v) = std::env::var("ENVI_CONFIG_DIR") {
        if !v.trim().is_empty() {
            return PathBuf::from(v);
        }
    }
    dirs::config_dir().unwrap_or_else(|| PathBuf::from(".")).join("envi")
}

pub struct Store {
    pub path: PathBuf,
}

impl Store {
    pub fn default_store() -> Store {
        Store { path: config_dir().join("session.db") }
    }

    /// Load returns None when nobody is signed in.
    pub fn load(&self) -> Result<Option<Session>, String> {
        if !self.path.exists() {
            return Ok(None);
        }
        let db = Connection::open(&self.path).map_err(|e| format!("open session store: {e}"))?;
        let has_table: Option<String> = db
            .query_row("SELECT name FROM sqlite_master WHERE type='table' AND name='session'", [], |r| r.get(0))
            .optional()
            .map_err(|e| format!("read session store: {e}"))?;
        if has_table.is_none() {
            return Ok(None);
        }
        // Stores made by old CLI versions have no access_expiry column.
        let has_expiry: bool = db
            .query_row("SELECT COUNT(*) > 0 FROM pragma_table_info('session') WHERE name='access_expiry'", [], |r| r.get(0))
            .map_err(|e| format!("read session store: {e}"))?;
        let expiry = if has_expiry { "COALESCE(access_expiry, 0)" } else { "0" };
        db.query_row(&format!("SELECT access, refresh, {expiry} FROM session WHERE id=1"), [], |r| {
            Ok(Session { access: r.get(0)?, refresh: r.get(1)?, access_expiry: r.get(2)? })
        })
        .optional()
        .map_err(|e| format!("read session: {e}"))
    }

    pub fn save(&self, s: &Session) -> Result<(), String> {
        make_private_file(&self.path)?;
        let db = Connection::open(&self.path).map_err(|e| format!("open session store: {e}"))?;
        db.execute(
            "CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY CHECK(id=1), access TEXT NOT NULL, refresh TEXT NOT NULL, access_expiry INTEGER NOT NULL DEFAULT 0)",
            [],
        )
        .map_err(|e| e.to_string())?;
        // Stores made by old CLI versions lack access_expiry.
        if let Err(e) = db.execute("ALTER TABLE session ADD COLUMN access_expiry INTEGER NOT NULL DEFAULT 0", []) {
            if !e.to_string().contains("duplicate column name") {
                return Err(e.to_string());
            }
        }
        db.execute(
            "INSERT INTO session(id, access, refresh, access_expiry) VALUES(1, ?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET access=excluded.access, refresh=excluded.refresh, access_expiry=excluded.access_expiry",
            params![s.access, s.refresh, s.access_expiry],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn clear(&self) -> Result<(), String> {
        match fs::remove_file(&self.path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

/// Creates the folder (0700) and file (0600) before SQLite opens it, as the CLI does.
fn make_private_file(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    }
    fs::OpenOptions::new().create(true).append(true).mode(0o600).open(path).map_err(|e| e.to_string())?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("envi").join("session.db");
        (dir, Store { path })
    }

    #[test]
    fn empty_store_means_signed_out() {
        let (_d, s) = store();
        assert_eq!(s.load().unwrap(), None);
    }

    #[test]
    fn save_then_load_round_trips() {
        let (_d, s) = store();
        let v = Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 1_900_000_000 };
        s.save(&v).unwrap();
        assert_eq!(s.load().unwrap(), Some(v));
    }

    #[test]
    fn save_overwrites_the_single_row() {
        let (_d, s) = store();
        s.save(&Session { access: "a1".into(), refresh: "r1".into(), access_expiry: 0 }).unwrap();
        s.save(&Session { access: "a2".into(), refresh: "r2".into(), access_expiry: 5 }).unwrap();
        assert_eq!(s.load().unwrap().unwrap().refresh, "r2");
    }

    #[test]
    fn reads_a_store_written_by_an_old_cli_without_expiry() {
        let (_d, s) = store();
        fs::create_dir_all(s.path.parent().unwrap()).unwrap();
        let db = Connection::open(&s.path).unwrap();
        db.execute("CREATE TABLE session (id INTEGER PRIMARY KEY CHECK(id=1), access TEXT NOT NULL, refresh TEXT NOT NULL)", []).unwrap();
        db.execute("INSERT INTO session(id, access, refresh) VALUES(1, 'a', 'r')", []).unwrap();
        drop(db);
        assert_eq!(s.load().unwrap(), Some(Session { access: "a".into(), refresh: "r".into(), access_expiry: 0 }));
        s.save(&Session { access: "b".into(), refresh: "q".into(), access_expiry: 9 }).unwrap();
        assert_eq!(s.load().unwrap().unwrap().access_expiry, 9);
    }

    #[test]
    fn file_is_private() {
        use std::os::unix::fs::PermissionsExt;
        let (_d, s) = store();
        s.save(&Session { access: "a".into(), refresh: "r".into(), access_expiry: 0 }).unwrap();
        assert_eq!(fs::metadata(&s.path).unwrap().permissions().mode() & 0o777, 0o600);
        assert_eq!(fs::metadata(s.path.parent().unwrap()).unwrap().permissions().mode() & 0o777, 0o700);
    }

    #[test]
    fn clear_signs_out_and_is_safe_twice() {
        let (_d, s) = store();
        s.save(&Session { access: "a".into(), refresh: "r".into(), access_expiry: 0 }).unwrap();
        s.clear().unwrap();
        s.clear().unwrap();
        assert_eq!(s.load().unwrap(), None);
    }

    #[test]
    fn expiry_zero_never_counts_as_expired() {
        assert!(!Session { access: "a".into(), refresh: "r".into(), access_expiry: 0 }.access_expired());
        assert!(Session { access: "a".into(), refresh: "r".into(), access_expiry: 1 }.access_expired());
    }
}
