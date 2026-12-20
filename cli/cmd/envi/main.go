// Command envi is the Envi command-line tool.
package main

import (
	"fmt"
	"os"
	"path/filepath"

	"shellhaki/envi/internal/cli"
)

var version = "dev"

func main() {
	// Only the make dev binary uses this profile. Keep normal releases,
	// go run and their saved server/session untouched.
	if version == "dev-envii" {
		dir, err := os.UserConfigDir()
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		os.Setenv("ENVI_CONFIG_DIR", filepath.Join(dir, "envii"))
		os.Setenv("ENVI_API_URL", cli.DevAPIURL)
		os.Unsetenv("ENVI_TOKEN")
	}
	os.Exit(cli.App{In: os.Stdin, Out: os.Stdout, Err: os.Stderr, Version: version}.Run(os.Args[1:]))
}
