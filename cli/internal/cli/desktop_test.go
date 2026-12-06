package cli

import (
	"bytes"
	"errors"
	"strings"
	"testing"
)

// withDesktop stands in for the system and the app launcher during one test.
func withDesktop(t *testing.T, goos string, launch func() error) {
	t.Helper()
	oldOS, oldLaunch := desktopOS, launchDesktop
	desktopOS, launchDesktop = goos, launch
	t.Cleanup(func() { desktopOS, launchDesktop = oldOS, oldLaunch })
}

func TestDesktopOpensTheInstalledApp(t *testing.T) {
	launched := false
	withDesktop(t, "darwin", func() error { launched = true; return nil })
	var out, errOut bytes.Buffer
	code := App{Out: &out, Err: &errOut}.Run([]string{"desktop"})
	if code != ExitOK || !launched || !strings.Contains(out.String(), "Opened Envi") || errOut.Len() != 0 {
		t.Fatalf("code %d, launched %v, out %q, err %q", code, launched, out.String(), errOut.String())
	}
}

func TestDesktopNotInstalledPointsToTheDownload(t *testing.T) {
	withDesktop(t, "darwin", func() error { return errors.New("Unable to find application") })
	var out, errOut bytes.Buffer
	code := App{Out: &out, Err: &errOut}.Run([]string{"desktop"})
	if code != ExitConfig || !strings.Contains(errOut.String(), "isn't installed") || !strings.Contains(errOut.String(), DesktopInstallCommand) {
		t.Fatalf("code %d, err %q", code, errOut.String())
	}
}

func TestDesktopOffMacSaysMacOnly(t *testing.T) {
	launched := false
	withDesktop(t, "linux", func() error { launched = true; return nil })
	var out, errOut bytes.Buffer
	code := App{Out: &out, Err: &errOut}.Run([]string{"desktop"})
	if code != ExitConfig || launched || !strings.Contains(errOut.String(), "only for macOS") {
		t.Fatalf("code %d, launched %v, err %q", code, launched, errOut.String())
	}
}
