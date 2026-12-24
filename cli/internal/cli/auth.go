package cli

import (
	"bufio"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"shellhaki/envi/internal/cli/session"
	"strings"
	"time"

	"golang.org/x/term"
)

type Tokens struct {
	Access, Refresh string
	AccessExpiry    time.Time
}
type TokenStore interface {
	Save(Tokens) error
	Load() (Tokens, error)
	Clear() error
}
type sqliteStore struct{ store session.Store }

// UserKeyStore caches the person's private key for local decryption. The sqlite store implements it;
// a store that doesn't simply means reads stay server-side.
type UserKeyStore interface {
	SaveUserKey([]byte) error
	LoadUserKey() ([]byte, error)
	ClearUserKey() error
}

func (s sqliteStore) Save(t Tokens) error {
	return s.store.Save(session.Session{Access: t.Access, Refresh: t.Refresh, AccessExpiry: t.AccessExpiry})
}

func (s sqliteStore) SaveUserKey(key []byte) error { return s.store.SaveUserKey(key) }
func (s sqliteStore) LoadUserKey() ([]byte, error) { return s.store.LoadUserKey() }
func (s sqliteStore) ClearUserKey() error          { return s.store.ClearUserKey() }

// clearStaleUserKey drops a cached private key from a previous sign-in. Flows that install no
// fresh key (email code, password, API key, device grant without a usable box) must not leave
// the old account's key behind for authorize to load.
func clearStaleUserKey(store TokenStore, out io.Writer) {
	ks, ok := store.(UserKeyStore)
	if !ok {
		return
	}
	if err := ks.ClearUserKey(); err != nil && out != nil {
		fmt.Fprintln(out, "Signed in, but the previous encryption key could not be cleared; if reads fail, run envi auth again.")
	}
}
func (s sqliteStore) Load() (Tokens, error) {
	v, err := s.store.Load()
	return Tokens{Access: v.Access, Refresh: v.Refresh, AccessExpiry: v.AccessExpiry}, err
}
func (s sqliteStore) Clear() error { return s.store.Clear() }

func defaultTokenStore() (TokenStore, error) {
	dir, err := ConfigDir()
	if err != nil {
		return nil, err
	}
	return sqliteStore{session.Store{Path: filepath.Join(dir, "session.db")}}, nil
}

type sessionResponse struct {
	Access        string `json:"access_token"`
	Refresh       string `json:"refresh_token"`
	ExpiresIn     int    `json:"expires_in"`
	UserID        string `json:"user_id"`
	UserKeySealed string `json:"user_key_sealed"`
}

// deviceGrant is a finished device login: tokens, plus the sealed private-key box when the approver
// held a key and the server spoke the new handoff.
type deviceGrant struct {
	Tokens
	UserID        string
	UserKeySealed []byte
}

func (r sessionResponse) tokens() Tokens {
	t := Tokens{Access: r.Access, Refresh: r.Refresh}
	if r.ExpiresIn > 0 {
		t.AccessExpiry = time.Now().Add(time.Duration(r.ExpiresIn) * time.Second)
	}
	return t
}

func Authenticate(ctx context.Context, c Client, store TokenStore, in io.Reader, out io.Writer, email string) error {
	r := bufio.NewReader(in)
	if email == "" {
		fmt.Fprint(out, "Email: ")
		v, e := r.ReadString('\n')
		if e != nil && !errors.Is(e, io.EOF) {
			return e
		}
		email = strings.TrimSpace(v)
	}
	if email == "" {
		return errors.New("give your email. Run: envi auth --email you@example.com")
	}
	// A server with passwords answers prelogin; one without (or a self-hosted instance) says 404.
	var pre struct {
		Salt string      `json:"salt"`
		KDF  kdfSettings `json:"kdf"`
	}
	if c.Do(ctx, "POST", "/auth/prelogin", map[string]string{"email": email}, &pre) == nil {
		password, e := readHidden(in, r, out, "Password (press Enter if you haven't set one; forgot it? reset it on the website): ")
		if e != nil {
			return e
		}
		if password != "" {
			return passwordSignIn(ctx, c, store, r, out, email, password, pre.Salt, pre.KDF)
		}
	}
	if e := c.Do(ctx, "POST", "/auth/request-otp", map[string]string{"email": email}, nil); e != nil {
		return e
	}
	fmt.Fprint(out, "Code: ")
	code, e := r.ReadString('\n')
	if e != nil && !errors.Is(e, io.EOF) {
		return e
	}
	code = strings.TrimSpace(code)
	if code == "" {
		return errors.New("enter the code from the email. Run envi auth --email again for a new one")
	}
	var t signInStep
	otp := map[string]string{"email": email, "code": code}
	if device := readDeviceToken(); device != "" {
		otp["device_token"] = device
	}
	if e = c.Do(ctx, "POST", "/auth/verify-otp", otp, &t); e != nil {
		var api *APIError
		if errors.As(e, &api) && api.Code == "password_required" {
			return fmt.Errorf("this account has a password. Run envi auth --email %s and enter it", email)
		}
		return e
	}
	if t.Next == "totp" {
		fmt.Fprint(out, "Code from your authenticator app (or your recovery key): ")
		totp, err := r.ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		challenge := t.Challenge
		t = signInStep{}
		if err := c.Do(ctx, "POST", "/auth/verify-totp", map[string]any{"challenge": challenge, "code": strings.TrimSpace(totp), "remember_device": true}, &t); err != nil {
			return fmt.Errorf("that authenticator code didn't work. Run envi auth --email %s to start again", email)
		}
		if t.DeviceToken != "" {
			saveDeviceToken(t.DeviceToken)
		}
		if t.UsedRecoveryCode {
			fmt.Fprintln(out, "That used your recovery key, so two-step sign-in is off. Set it up again in Settings on the website.")
		}
	}
	if t.Access == "" || t.Refresh == "" {
		return errors.New("invalid authentication response")
	}
	if e = store.Save(t.tokens()); e != nil {
		return fmt.Errorf("store credentials: %w", e)
	}
	clearStaleUserKey(store, out)
	fmt.Fprintln(out, "Authenticated")
	return nil
}

type deviceCodeResponse struct {
	DeviceCode              string `json:"device_code"`
	UserCode                string `json:"user_code"`
	VerificationURI         string `json:"verification_uri"`
	VerificationURIComplete string `json:"verification_uri_complete"`
	ExpiresIn               int    `json:"expires_in"`
	Interval                int    `json:"interval"`
}

// AuthenticateDevice signs in through the browser: show a code, then poll until it is approved.
func AuthenticateDevice(ctx context.Context, c Client, store TokenStore, out io.Writer, openBrowser bool) error {
	var d deviceCodeResponse
	if e := c.Do(ctx, "POST", "/auth/device/code", nil, &d); e != nil {
		return e
	}
	if d.DeviceCode == "" || d.UserCode == "" {
		return errors.New("invalid device authorization response")
	}
	target := d.VerificationURIComplete
	if target == "" {
		target = d.VerificationURI
	}
	fmt.Fprintf(out, "Your one-time code: %s\n", d.UserCode)
	fmt.Fprintln(out, "Check the same code shows in your browser before approving. If it differs, deny it.")
	if openBrowser {
		fmt.Fprintf(out, "Opening %s in your browser to approve it.\n", d.VerificationURI)
		if e := openURL(target); e != nil {
			fmt.Fprintf(out, "Couldn't open a browser. Visit %s and enter the code.\n", target)
		}
	} else {
		fmt.Fprintf(out, "Visit %s and enter the code.\n", target)
	}
	fmt.Fprintln(out, "Waiting for approval...")

	interval := time.Duration(d.Interval) * time.Second
	if interval <= 0 {
		interval = 5 * time.Second
	}
	ttl := time.Duration(d.ExpiresIn) * time.Second
	if ttl <= 0 {
		ttl = 10 * time.Minute
	}
	g, e := pollForToken(ctx, c, d.DeviceCode, interval, time.Now().Add(ttl), time.After)
	if e != nil {
		return e
	}
	if e = store.Save(g.Tokens); e != nil {
		return fmt.Errorf("store credentials: %w", e)
	}
	installed := false
	if len(g.UserKeySealed) > 0 {
		key, err := openDeviceBox(d.DeviceCode, g.UserID, g.UserKeySealed)
		if err != nil {
			fmt.Fprintln(out, "Signed in, but the encryption key could not be unwrapped; reads stay server-side.")
		} else if ks, ok := store.(UserKeyStore); ok {
			if err := ks.SaveUserKey(key); err != nil {
				fmt.Fprintln(out, "Signed in, but the encryption key could not be cached; reads stay server-side.")
			} else {
				installed = true
			}
		} else {
			fmt.Fprintln(out, "Signed in, but this credential store cannot cache the encryption key; reads stay server-side.")
		}
	}
	if !installed {
		clearStaleUserKey(store, out)
	}
	fmt.Fprintln(out, "Authenticated")
	return nil
}

// openDeviceBox unwraps the private key the browser sealed for this device grant, using the device
// code only this CLI holds. The server never sees the code, so the box is opaque to it.
func openDeviceBox(deviceCode, userID string, sealed []byte) ([]byte, error) {
	key, err := deviceKey(deviceCode)
	if err != nil {
		return nil, err
	}
	return sealedOpen(key, sealed, []byte("device|"+userID))
}

// pollForToken waits for the browser to approve. wait is passed in so tests don't sleep.
func pollForToken(ctx context.Context, c Client, deviceCode string, interval time.Duration, deadline time.Time, wait func(time.Duration) <-chan time.Time) (deviceGrant, error) {
	for {
		select {
		case <-ctx.Done():
			return deviceGrant{}, ctx.Err()
		case <-wait(interval):
		}
		if time.Now().After(deadline) {
			return deviceGrant{}, errors.New("the code expired; run envi auth again")
		}
		var t sessionResponse
		// client_crypto asks for the sealed key box. Servers from before the handoff ignore unknown
		// fields and answer the old shape, which decodes with an empty box.
		e := c.Do(ctx, "POST", "/auth/device/token", map[string]any{"device_code": deviceCode, "client_crypto": true}, &t)
		if e == nil {
			if t.Access == "" || t.Refresh == "" {
				return deviceGrant{}, errors.New("invalid authentication response")
			}
			g := deviceGrant{Tokens: t.tokens(), UserID: t.UserID}
			if t.UserKeySealed != "" {
				sealed, err := base64.StdEncoding.DecodeString(t.UserKeySealed)
				if err != nil {
					return deviceGrant{}, errors.New("the server sent a key box envi can't read; refusing")
				}
				g.UserKeySealed = sealed
			}
			return g, nil
		}
		var api *APIError
		if !errors.As(e, &api) {
			return deviceGrant{}, e
		}
		switch api.Code {
		case "authorization_pending":
			// Not approved yet; keep polling.
		case "slow_down":
			interval += 5 * time.Second
		case "access_denied":
			return deviceGrant{}, errors.New("sign-in denied in the browser. Run envi to try again")
		case "expired_token":
			return deviceGrant{}, errors.New("the code expired; run envi auth again")
		default:
			return deviceGrant{}, e
		}
	}
}

// Logout revokes the stored session upstream and clears it locally.
func Logout(ctx context.Context, c Client, store TokenStore, out io.Writer) error {
	t, err := store.Load()
	if err != nil || t.Refresh == "" {
		if e := store.Clear(); e != nil {
			return e
		}
		fmt.Fprintln(out, "Signed out")
		return nil
	}
	upstream := c.Do(ctx, "POST", "/auth/logout", map[string]string{"refresh_token": t.Refresh}, nil)
	if e := store.Clear(); e != nil {
		return e
	}
	if upstream != nil {
		fmt.Fprintln(out, "Signed out locally; the server rejected the session token")
		return nil
	}
	fmt.Fprintln(out, "Signed out")
	return nil
}

// authorize returns a Client that carries the stored access token and can rotate it.
// signInNeeded means there is no usable session. Commands sign in by themselves when a person is at the
// terminal; otherwise the message says how.
type signInNeeded struct{ reason string }

func (e signInNeeded) Error() string { return e.reason + ". Run: envi auth" }

func authorize(c Client, store TokenStore) (Client, error) {
	if v := LoadConfig().Token; v != "" {
		c.Token = v
		return c, nil
	}
	t, err := store.Load()
	if err != nil {
		if errors.Is(err, session.ErrNotFound) {
			return c, signInNeeded{"You're not signed in"}
		}
		return c, err
	}
	// A cached private key turns on local decryption for this client. Its absence is normal —
	// password sign-ins never receive the key — and leaves reads server-side.
	if ks, ok := store.(UserKeyStore); ok {
		if key, err := ks.LoadUserKey(); err == nil {
			c.UserKey, c.SaveUserKey = key, ks.SaveUserKey
		} else if !errors.Is(err, session.ErrNoUserKey) {
			return c, err
		}
	}
	if t.Access == "" {
		return c, signInNeeded{"You're not signed in"}
	}
	c.Token = t.Access
	if t.Refresh == "" {
		return c, nil
	}
	// Refresh now if the access token has already expired, saving a round trip.
	if !t.AccessExpiry.IsZero() && time.Now().After(t.AccessExpiry) {
		access, err := refresh(c, store, t.Refresh)
		if err != nil {
			return c, err
		}
		c.Token = access
		return c, nil
	}
	refreshToken := t.Refresh
	c.Refresh = func() (string, error) { return refresh(c, store, refreshToken) }
	return c, nil
}

// savedBySomeoneElse returns the stored access token when the store holds a newer pair than the one being spent.
func savedBySomeoneElse(store TokenStore, used string) (string, bool) {
	t, err := store.Load()
	if err != nil || t.Access == "" || t.Refresh == "" || t.Refresh == used {
		return "", false
	}
	return t.Access, true
}

// refresh exchanges a refresh token for a new pair and persists it. The Mac app and other envi processes
// share the store, so a pair one of them already rotated to is used instead of failing.
func refresh(c Client, store TokenStore, refreshToken string) (string, error) {
	if access, ok := savedBySomeoneElse(store, refreshToken); ok {
		return access, nil
	}
	var t sessionResponse
	bare := Client{BaseURL: c.BaseURL, HTTP: c.HTTP}
	if err := bare.Do(context.Background(), "POST", "/auth/refresh", map[string]string{"refresh_token": refreshToken}, &t); err != nil {
		if access, ok := savedBySomeoneElse(store, refreshToken); ok {
			return access, nil
		}
		return "", signInNeeded{"Your session expired"}
	}
	if t.Access == "" || t.Refresh == "" {
		return "", signInNeeded{"Your session expired"}
	}
	if err := store.Save(t.tokens()); err != nil {
		return "", fmt.Errorf("store credentials: %w", err)
	}
	return t.Access, nil
}

// signInStep is a reply from the sign-in steps: tokens, or the next step to take.
type signInStep struct {
	sessionResponse
	Challenge        string `json:"challenge"`
	Next             string `json:"next"`
	DeviceToken      string `json:"device_token"`
	UsedRecoveryCode bool   `json:"used_recovery_code"`
}

// A remembered device skips the authenticator code for 30 days, when the person allows it in Settings.
// Its token lives next to the session, readable only by this user.
func deviceTokenPath() string {
	dir, err := ConfigDir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "device_token")
}

func readDeviceToken() string {
	path := deviceTokenPath()
	if path == "" {
		return ""
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func saveDeviceToken(token string) {
	path := deviceTokenPath()
	if path == "" {
		return
	}
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	_ = os.WriteFile(path, []byte(token+"\n"), 0o600)
}

// passwordSignIn derives the auth key and KEK on this device, then finishes with the emailed code and,
// when two-step sign-in is on, the authenticator code. The KEK lets the server open this person's key
// for the new session; the password itself never leaves the device.
func passwordSignIn(ctx context.Context, c Client, store TokenStore, r *bufio.Reader, out io.Writer, email, password, salt string, kdf kdfSettings) error {
	saltBytes, err := base64.RawURLEncoding.DecodeString(salt)
	if err != nil {
		return errors.New("the server sent a salt envi can't read; refusing")
	}
	fmt.Fprintln(out, "Checking your password...")
	keys, err := derivePasswordKeys(password, saltBytes, kdf)
	if err != nil {
		return err
	}
	var started struct{ Challenge string }
	if err := c.Do(ctx, "POST", "/auth/sign-in", map[string]string{"email": email, "auth_key": b64(keys.AuthKey)}, &started); err != nil {
		var api *APIError
		if errors.As(err, &api) && api.Status == 401 {
			return fmt.Errorf("wrong email or password. Run envi auth --email %s to try again", email)
		}
		return err
	}
	fmt.Fprintf(out, "We emailed a code to %s.\nCode: ", email)
	code, err := r.ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	var t signInStep
	verify := map[string]string{"challenge": started.Challenge, "code": strings.TrimSpace(code), "kek": b64(keys.KEK), "device_token": readDeviceToken()}
	if err := c.Do(ctx, "POST", "/auth/sign-in/verify", verify, &t); err != nil {
		return fmt.Errorf("that code didn't work. Run envi auth --email %s to start again", email)
	}
	if t.Next == "totp" {
		fmt.Fprint(out, "Code from your authenticator app (or your recovery key): ")
		code, err := r.ReadString('\n')
		if err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		// remember_device is honoured only when the person turned remembered devices on in Settings.
		body := map[string]any{"challenge": started.Challenge, "code": strings.TrimSpace(code), "kek": b64(keys.KEK), "remember_device": true}
		t = signInStep{}
		if err := c.Do(ctx, "POST", "/auth/sign-in/totp", body, &t); err != nil {
			return fmt.Errorf("that authenticator code didn't work. Run envi auth --email %s to start again", email)
		}
		if t.DeviceToken != "" {
			saveDeviceToken(t.DeviceToken)
		}
		if t.UsedRecoveryCode {
			fmt.Fprintln(out, "That used your recovery key, so two-step sign-in is off. Set it up again in Settings on the website.")
		}
	}
	if t.Access == "" || t.Refresh == "" {
		return errors.New("invalid authentication response")
	}
	if err := store.Save(t.tokens()); err != nil {
		return fmt.Errorf("store credentials: %w", err)
	}
	clearStaleUserKey(store, out)
	fmt.Fprintln(out, "Authenticated")
	return nil
}

// readHidden asks for a line without echoing it at a terminal; piped input is read as a plain line.
func readHidden(in io.Reader, r *bufio.Reader, out io.Writer, prompt string) (string, error) {
	fmt.Fprint(out, prompt)
	if f, ok := in.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		b, err := term.ReadPassword(int(f.Fd()))
		fmt.Fprintln(out)
		return string(b), err
	}
	line, err := r.ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	return strings.TrimRight(line, "\r\n"), nil
}
