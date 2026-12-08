package cli

// Which Envi `envi auth` signs in to: Envi Cloud or your own instance. Asked on every envi auth in a terminal;
// --cloud or --url answer it ahead, and ENVI_API_URL overrides it.

import (
	"bufio"
	"context"
	"errors"
	"io"
	"os"
	"strings"

	"golang.org/x/term"
)

// chooseServer settles the server before signing in, saving the choice the way envi set-url does.
func (a App) chooseServer(store TokenStore, cloud bool, instanceURL string, in io.Reader) error {
	if cloud && instanceURL != "" {
		return errors.New("choose --cloud or --url, not both")
	}
	if os.Getenv("ENVI_API_URL") != "" {
		if cloud || instanceURL != "" {
			return errors.New("ENVI_API_URL is set, and it decides the server; unset it to use --cloud or --url")
		}
		return nil
	}
	saved := savedAPIURL()
	// Without a flag, sign in to the server envi was installed for: Envi Cloud, or the instance whose own
	// install line set it up.
	if !cloud && instanceURL == "" {
		return nil
	}
	o := SetURLOptions{Version: a.Version, SigningIn: true}
	if cloud {
		if saved == "" {
			return nil
		}
		o.Reset = true
	} else {
		next, err := NormalizeAPIURL(instanceURL)
		if err != nil {
			return err
		}
		if next == saved {
			return nil
		}
		o.URL = next
	}
	return SetAPIURL(context.Background(), o, store, a.Out)
}

func readLine(r *bufio.Reader) (string, error) {
	line, err := r.ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return "", err
	}
	return strings.TrimSpace(line), nil
}

func isTerminal(in io.Reader) bool {
	f, ok := in.(*os.File)
	return ok && term.IsTerminal(int(f.Fd()))
}
