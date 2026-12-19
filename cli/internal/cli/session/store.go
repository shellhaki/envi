package session

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// ErrNotFound means no session is stored yet (as opposed to a store that couldn't be read).
var ErrNotFound = errors.New("no stored session")

// ErrNoUserKey means no private key is cached: sign in through the browser to get one.
var ErrNoUserKey = errors.New("no stored encryption key")

// Session is a locally cached login.
type Session struct {
	Access, Refresh string
	AccessExpiry    time.Time
}

type Store struct{ Path string }

func (s Store) Save(v Session) error {
	// Keep the session folder private to this user.
	if err := os.MkdirAll(filepath.Dir(s.Path), 0700); err != nil {
		return err
	}
	// Create the file with private permissions before SQLite opens it.
	f, err := os.OpenFile(s.Path, os.O_CREATE|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	if err = os.Chmod(s.Path, 0600); err != nil {
		return err
	}
	db, err := sql.Open("sqlite", s.Path)
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err = db.Exec(`CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY CHECK(id=1), access TEXT NOT NULL, refresh TEXT NOT NULL, access_expiry INTEGER NOT NULL DEFAULT 0)`); err != nil {
		return err
	}
	// Add the access_expiry column to stores created before it existed.
	if _, err = db.Exec(`ALTER TABLE session ADD COLUMN access_expiry INTEGER NOT NULL DEFAULT 0`); err != nil && !isDuplicateColumn(err) {
		return err
	}
	var expiry int64
	if !v.AccessExpiry.IsZero() {
		expiry = v.AccessExpiry.Unix()
	}
	_, err = db.Exec(`INSERT INTO session(id,access,refresh,access_expiry) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET access=excluded.access,refresh=excluded.refresh,access_expiry=excluded.access_expiry`, v.Access, v.Refresh, expiry)
	return err
}

func (s Store) Load() (Session, error) {
	if _, err := os.Stat(s.Path); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return Session{}, ErrNotFound
		}
		return Session{}, err
	}
	db, err := sql.Open("sqlite", s.Path)
	if err != nil {
		return Session{}, err
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name='session'`).Scan(&name); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return Session{}, ErrNotFound
		}
		return Session{}, fmt.Errorf("read session store: %w", err)
	}
	var v Session
	var expiry int64
	err = db.QueryRow(`SELECT access,refresh,COALESCE(access_expiry,0) FROM session WHERE id=1`).Scan(&v.Access, &v.Refresh, &expiry)
	if errors.Is(err, sql.ErrNoRows) {
		return Session{}, ErrNotFound
	}
	// A damaged store is an error, not "not logged in".
	if err != nil {
		return Session{}, fmt.Errorf("read session: %w", err)
	}
	if expiry > 0 {
		v.AccessExpiry = time.Unix(expiry, 0)
	}
	return v, nil
}

// Clear removes the stored session. A missing store is already cleared.
func (s Store) Clear() error {
	if err := os.Remove(s.Path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

// SaveUserKey caches the person's private key beside the session, readable only by this user.
// Logout clears the file, so the key goes with the session.
func (s Store) SaveUserKey(key []byte) error {
	if len(key) != 32 {
		return errors.New("private key must be 32 bytes")
	}
	if err := os.MkdirAll(filepath.Dir(s.Path), 0700); err != nil {
		return err
	}
	f, err := os.OpenFile(s.Path, os.O_CREATE|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if err = f.Close(); err != nil {
		return err
	}
	if err = os.Chmod(s.Path, 0600); err != nil {
		return err
	}
	db, err := sql.Open("sqlite", s.Path)
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err = db.Exec(`CREATE TABLE IF NOT EXISTS user_key (id INTEGER PRIMARY KEY CHECK(id=1), private_key BLOB NOT NULL)`); err != nil {
		return err
	}
	_, err = db.Exec(`INSERT INTO user_key(id,private_key) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET private_key=excluded.private_key`, key)
	return err
}

// LoadUserKey returns the cached private key, or ErrNoUserKey when there is none.
func (s Store) LoadUserKey() ([]byte, error) {
	if _, err := os.Stat(s.Path); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, ErrNoUserKey
		}
		return nil, err
	}
	db, err := sql.Open("sqlite", s.Path)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	var name string
	if err = db.QueryRow(`SELECT name FROM sqlite_master WHERE type='table' AND name='user_key'`).Scan(&name); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNoUserKey
		}
		return nil, fmt.Errorf("read key store: %w", err)
	}
	var key []byte
	err = db.QueryRow(`SELECT private_key FROM user_key WHERE id=1`).Scan(&key)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNoUserKey
	}
	if err != nil {
		return nil, fmt.Errorf("read private key: %w", err)
	}
	return key, nil
}

// ClearUserKey removes the cached private key, leaving the session itself. A missing store,
// table or key is already cleared.
func (s Store) ClearUserKey() error {
	if _, err := os.Stat(s.Path); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	db, err := sql.Open("sqlite", s.Path)
	if err != nil {
		return err
	}
	defer db.Close()
	if _, err = db.Exec(`DELETE FROM user_key WHERE id=1`); err != nil {
		if strings.Contains(err.Error(), "no such table") {
			return nil
		}
		return err
	}
	return nil
}

func isDuplicateColumn(err error) bool {
	return err != nil && strings.Contains(err.Error(), "duplicate column name")
}
