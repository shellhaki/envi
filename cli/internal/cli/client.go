package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
)

type APIError struct {
	Status        int
	Code, Message string
}

func (e *APIError) Error() string {
	if e.Status == 403 && (e.Code == "" || e.Code == "forbidden") {
		return "you don't have access to this. In a project's folder, run envi to ask its owners for access"
	}
	if e.Code == "key_required" {
		// The values exist but this session holds no key that opens them (see the server's KeyMissing).
		if strings.HasPrefix(e.Message, "sign in with your password") {
			return e.Message + ". Run: envi auth"
		}
		return e.Message
	}
	if e.Code == "" {
		return e.Message
	}
	return e.Code + ": " + e.Message
}

type Client struct {
	BaseURL, Token string
	HTTP           *http.Client
	// Refresh, when set, is called once after an unauthorized response to obtain a fresh access token.
	Refresh func() (string, error)
	// UserKey, when set, decrypts secrets locally instead of the server doing it.
	UserKey []byte
	// SaveUserKey, when set, stores a newer key than UserKey, once the server has handed one over.
	SaveUserKey func([]byte) error
}

func (c Client) Do(ctx context.Context, method, path string, in, out any) error {
	err := c.do(ctx, method, path, in, out)
	if c.Refresh == nil {
		return err
	}
	var api *APIError
	if !errors.As(err, &api) || api.Status != http.StatusUnauthorized {
		return err
	}
	token, refreshErr := c.Refresh()
	if refreshErr != nil {
		return refreshErr
	}
	c.Token = token
	c.Refresh = nil // One attempt only; a second 401 is a genuine failure.
	return c.do(ctx, method, path, in, out)
}

func (c Client) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		b, e := json.Marshal(in)
		if e != nil {
			return e
		}
		body = bytes.NewReader(b)
	}
	req, e := http.NewRequestWithContext(ctx, method, strings.TrimRight(c.BaseURL, "/")+path, body)
	if e != nil {
		return e
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-Envi-Crypto", "2") // This CLI opens post-quantum boxes.
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	h := c.HTTP
	if h == nil {
		h = http.DefaultClient
	}
	res, e := h.Do(req)
	if e != nil {
		return fmt.Errorf("API unavailable: %w", e)
	}
	defer res.Body.Close()
	if res.StatusCode >= 400 {
		var v struct{ Code, Error string }
		_ = json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&v)
		if v.Error == "" {
			v.Error = http.StatusText(res.StatusCode)
		}
		return &APIError{res.StatusCode, v.Code, v.Error}
	}
	if out == nil || res.StatusCode == 204 {
		return nil
	}
	if e = json.NewDecoder(io.LimitReader(res.Body, 64<<20)).Decode(out); e != nil {
		return errors.New("invalid API response")
	}
	return nil
}
