package cli

import (
	"fmt"
	"os/exec"
	"runtime"
)

// DesktopDownloadURL is where the Mac app is downloaded from.
const DesktopDownloadURL = "https://envisecrets.com/download"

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
		fmt.Fprintf(a.Err, "The Envi desktop app is only for macOS for now.\nOn a Mac, download it from %s\n", DesktopDownloadURL)
		return ExitConfig
	}
	// open -b fails when no app with this identifier is installed.
	if e := launchDesktop(); e != nil {
		fmt.Fprintf(a.Err, "The Envi desktop app isn't installed on this Mac.\nDownload it from %s\n", DesktopDownloadURL)
		return ExitConfig
	}
	fmt.Fprintln(a.Out, "Opened Envi.")
	return ExitOK
}
