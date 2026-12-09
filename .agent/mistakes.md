# Mistakes made in this repo, and what to do instead

Each of these happened. They are cheap to avoid once you know them.

## Shipping

- **A release tag on the wrong commit.** The maintainer was given a block of commands: merge, then tag
  `v1.9.0`. The merge stopped (git couldn't open an editor), the chain went on, and the tag landed on the old
  `main`. The release built old code and had to be cancelled, deleted and re-tagged.
  Do instead: `git merge --no-edit` (never rely on an editor), and tag an explicit commit
  (`git tag v1.9.0 <sha>`). After tagging, check `git rev-list -n1 <tag>` is the commit you meant.
- **Comment lines in commands for the maintainer's shell.** Their zsh doesn't accept `#` comments typed
  at the prompt (`zsh: command not found: #`), and a comment with parentheses failed with `no matches
  found`. Do instead: give command blocks with no comment lines, or tell them to run
  `setopt interactivecomments` first. Put explanations outside the code block.
- **Re-running every migration on production.** `make db-migrate` replays all numbered files. Do instead:
  give the single new file: `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/0NN_x.sql`.
- **Deploying from a half-finished merge.** The working tree held merged-but-uncommitted files when
  `make deploy-api` ran. It happened to be the right code. Do instead: commit first, deploy from a clean tree.

## Editing files

- **Scripted edits that silently did nothing.** A Python `str.replace` that doesn't match changes nothing
  and reports nothing. Do instead: `assert old in s` before every replace, or use an edit tool that fails on
  no match.
- **zsh doesn't split words in `$var`.** A loop `for c in "pull --env x"; do envi $c; done` passed the whole
  string as one argument. Do instead: run such loops under `bash -c`, or use arrays.
- **Turbopack missed file writes made by scripts.** The dev server kept serving old code after `sed` or
  Python wrote a file. Do instead: restart `next dev` after scripted edits before judging the result.
- **Unused import left behind** after removing a function (Go won't build). Run `go vet` after removals.

## Tests

- **A test edit matched the wrong line.** The editor error message quoted the bad line back into the header
  of the reopened file, so `strings.Replace(text, "bad line\n", "", 1)` removed it from the header, not
  the body. Do instead: match with surrounding context (`"\nbad line\n"`), and remember error messages
  can echo input.
- **Changing an error message broke a test that compared the whole string.** Do instead: tests check the
  part that matters (`strings.Contains(err.Error(), "denied")`), and when you change a message, grep the
  tests for it first.
- **Browser detection tested with a fake user agent.** Playwright's fake UA left `navigator.userAgentData`
  inconsistent, so detection looked broken when it wasn't. Do instead: override the specific property with
  an init script, and detect from the most reliable source first.

## Design and behaviour

- **An environment variable that decides the server also blocked saving it.** The installer ran
  `envi set-url "$ENVI_API_URL"` with `ENVI_API_URL` still exported; the CLI reads that variable first, so
  it would have thought nothing changed and skipped signing out. Caught on reading `apiURLSource`. Do
  instead: when a value can come from several places, read the precedence code before wiring a new source.
- **Docs examples that didn't match the program.** A sample `envi` output was written from memory. Do
  instead: run the command, or read the exact `Print` calls, and copy the real format.
- **A flag name already taken.** Adding `--env` to `envi workers` panicked, because Wrangler's environment
  already used it. Grep the command's flag set first.
- **A phase planned without checking it was needed.** See "Check the premise" in `how-to-think.md`.

- **Stopping at the diagnosis.** Asked to fix premature logouts, an agent found the cause and both fixes,
  then asked which to do without recommending one, and never did the risk-free half. See "Fix X means fix
  it" in `how-to-think.md`.

## Tools

- **GitHub API rate limits** made `install.sh` fail to find the latest release in a test run. Pass an
  explicit version when testing (`sh install/install.sh v1.8.0`).
- **Testing against real accounts.** Never run the CLI with the maintainer's real config. Use
  `ENVI_CONFIG_DIR=<scratch dir>` and `ENVI_INSTALL_DIR=<scratch dir>`.
