# Before you say it's done

## Any change
- [ ] Read the code you changed and its callers. Ran the tests for every area touched.
- [ ] Proved the main test can fail (break the code, see red, restore, see green).
- [ ] Didn't touch unrelated code.
- [ ] Users would notice it? Entry at the top of `web/lib/changelog.ts` with today's date.
- [ ] Docs for the changed behaviour updated (`web/app/docs/...`), with examples copied from real output.

## server/
- [ ] `bun test` and `bun run typecheck` pass.
- [ ] Endpoint added, removed or changed: `docs/ENDPOINTS.md` row and `make diagram`; reported in the
      hand-over with method, path, middleware, input.
- [ ] Schema changed: numbered migration (safe to run twice), `schema.sql`, `make diagram`; SQL in the
      hand-over.
- [ ] New service file starts with a one-sentence `//` comment.
- [ ] Permission checks in the service; ids validated; rate limits on anything that emails people.

## cli/
- [ ] `gofmt -l internal/` prints nothing; `go vet ./...` and `go test ./...` pass.
- [ ] Every new error message ends with the fix.
- [ ] Help text (`help()` in `app.go`) and `web/app/docs/cli/page.mdx` match the commands.
- [ ] Tried the real binary against a scratch `ENVI_CONFIG_DIR` for anything interactive.

## web/
- [ ] `npx tsc --noEmit`, `bun run lint` and `bun test` pass.
- [ ] Looked at the page (desktop and phone width) when the change is visible; otherwise said it wasn't seen.
- [ ] `docs/DESIGN.md` updated when a token or shared component changed.

## desktop/
- [ ] `make test-desktop` passes.

## install/ and selfhost/
- [ ] `bun test` in `install/`; `shellcheck` on changed scripts (or `sh -n`/`bash -n`, and say so).
- [ ] Ran the script into scratch folders (`ENVI_INSTALL_DIR`, `ENVI_CONFIG_DIR`), with an explicit version.
- [ ] `web/app/docs/self-hosting` kept in step.
