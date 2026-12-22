package cli

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
)

// taskFingerprint hashes what a task will run: its argv, the package.json
// script definition when argv names one, and the working tree (tracked and
// untracked files, excluding ignored ones). The wrapper computes it from the
// files on disk; the agent never reports a hash of its own. Ignored files
// (node_modules and friends), files outside the tree, and changes made while
// the task runs are outside the fingerprint.
func taskFingerprint(dir string, argv []string) (string, []string, error) {
	if len(argv) == 0 {
		return "", nil, errors.New("task has no command")
	}
	files, changed, err := treeFiles(dir)
	if err != nil {
		return "", nil, err
	}
	if len(files) > 20000 {
		return "", nil, errors.New("working tree is too large to fingerprint; run the task from a smaller directory")
	}
	h := sha256.New()
	for _, arg := range argv {
		fmt.Fprintf(h, "argv\x00%s\x00", arg)
	}
	if script := scriptDefinition(dir, argv); script != "" {
		fmt.Fprintf(h, "script\x00%s\x00", script)
	}
	var total int64
	for _, name := range files {
		path := filepath.Join(dir, name)
		info, err := os.Lstat(path)
		if err != nil {
			// A tracked file deleted from disk is part of the tree's state.
			fmt.Fprintf(h, "missing\x00%s\x00", name)
			continue
		}
		if info.Mode()&os.ModeSymlink != 0 {
			target, err := os.Readlink(path)
			if err != nil {
				return "", nil, err
			}
			fmt.Fprintf(h, "link\x00%s\x00%s\x00", name, target)
			continue
		}
		if !info.Mode().IsRegular() {
			continue
		}
		total += info.Size()
		if total > 256<<20 {
			return "", nil, errors.New("working tree is too large to fingerprint; run the task from a smaller directory")
		}
		file, err := os.Open(path)
		if err != nil {
			return "", nil, err
		}
		fmt.Fprintf(h, "file\x00%s\x00%d\x00", name, info.Size())
		_, copyErr := io.Copy(h, file)
		closeErr := file.Close()
		if copyErr != nil {
			return "", nil, copyErr
		}
		if closeErr != nil {
			return "", nil, closeErr
		}
	}
	return hex.EncodeToString(h.Sum(nil)), changed, nil
}

// treeFiles lists the files the fingerprint covers and the ones git reports
// as changed, which the approval card shows as "what changed".
func treeFiles(dir string) ([]string, []string, error) {
	if out, err := exec.Command("git", "-C", dir, "rev-parse", "--show-toplevel").Output(); err == nil {
		root := strings.TrimSpace(string(out))
		listed, err := exec.Command("git", "-C", root, "ls-files", "-co", "--exclude-standard", "-z").Output()
		if err != nil {
			return nil, nil, errors.New("could not list the working tree with git")
		}
		var files []string
		for _, name := range strings.Split(string(listed), "\x00") {
			if name != "" {
				files = append(files, name)
			}
		}
		sort.Strings(files)
		changed := []string{}
		if status, err := exec.Command("git", "-C", root, "status", "--porcelain", "--untracked-files=all", "-z").Output(); err == nil {
			for _, entry := range strings.Split(string(status), "\x00") {
				if len(entry) > 3 {
					changed = append(changed, entry[3:])
				}
			}
		}
		if len(changed) > 100 {
			changed = changed[:100]
		}
		// Files are relative to the repository root; hash from there.
		if root != dir {
			for i, name := range files {
				files[i] = filepath.Join(relTo(dir, root), name)
			}
		}
		return files, changed, nil
	}
	// No git: walk the tree, skipping the usual generated directories.
	skip := map[string]bool{".git": true, "node_modules": true, ".next": true, "dist": true, "build": true, "vendor": true, ".venv": true}
	var files []string
	err := filepath.WalkDir(dir, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() && skip[entry.Name()] && path != dir {
			return filepath.SkipDir
		}
		if !entry.IsDir() {
			rel, err := filepath.Rel(dir, path)
			if err != nil {
				return err
			}
			files = append(files, rel)
		}
		return nil
	})
	if err != nil {
		return nil, nil, err
	}
	sort.Strings(files)
	return files, []string{}, nil
}

func relTo(dir, root string) string {
	rel, err := filepath.Rel(dir, root)
	if err != nil {
		return root
	}
	return rel
}

// scriptDefinition returns the package.json script argv invokes, if any, so
// the approval names the resolved command as well as the tree.
func scriptDefinition(dir string, argv []string) string {
	if len(argv) < 3 || argv[1] != "run" {
		return ""
	}
	switch filepath.Base(argv[0]) {
	case "npm", "yarn", "pnpm", "bun":
	default:
		return ""
	}
	raw, err := os.ReadFile(filepath.Join(dir, "package.json"))
	if err != nil {
		return ""
	}
	var pkg struct {
		Scripts map[string]string `json:"scripts"`
	}
	if json.Unmarshal(raw, &pkg) != nil {
		return ""
	}
	return pkg.Scripts[argv[2]]
}
