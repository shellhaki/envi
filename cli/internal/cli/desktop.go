package cli

import (
	"fmt"
	"os/exec"
	"runtime"
)

// DesktopInstallCommand installs the Mac app from a terminal, which skips macOS's prompt for apps that
// aren't notarized.
const DesktopInstallCommand = "curl -fsSL https://install.envisecrets.com/desktop.sh | sh"

// desktopBundleID is the Mac app's identifier, from desktop/src-tauri/tauri.conf.json.
const desktopBundleID = "com.envisecrets.desktop"

// The system and the launcher are variables so tests can stand in for a Mac with or without the app.
var (
	desktopOS     = runtime.GOOS
	launchDesktop = func() error { return exec.Command("open", "-b", desktopBundleID).Run() }
)

// desktop runs `envi desktop`: opens the Mac app, or says where to get it.
func (a App) desktop() int {
	if desktopOS != "darwin" {
		fmt.Fprintf(a.Err, "The Envi desktop app is only for macOS for now.\nOn a Mac, install it with:\n  %s\n", DesktopInstallCommand)
		return ExitConfig
	}
	// open -b fails when no app with this identifier is installed.
	if e := launchDesktop(); e != nil {
		fmt.Fprintf(a.Err, "The Envi desktop app isn't installed on this Mac. Install it with:\n  %s\n", DesktopInstallCommand)
		return ExitConfig
	}
	fmt.Fprintln(a.Out, "Opened Envi.")
	return ExitOK
}
