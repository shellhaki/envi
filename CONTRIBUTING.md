# Contributing to Envi

Read [the development guide](docs/GUIDELINES.md) for the project layout, local services and change checklist. Use the versions in the project manifests and install Bun dependencies with `bun install --frozen-lockfile` in each app you work on.

Use a disposable local PostgreSQL instance for API tests. Set `TEST_ADMIN_DATABASE_URL` to its admin database. The suite drops and recreates `envi_bun_test`. Never use live credentials or customer data.

Run the relevant Make targets before opening a pull request. Run `make test` for the full suite, including the native desktop app on macOS. For web changes also run `bun run build` in web/.

Describe the behavior before and after, include regression coverage and list the checks you ran. Update the CLI docs and changelog for user-visible changes. Follow the [code of conduct](CODE_OF_CONDUCT.md) and report [security issues privately](SECURITY.md).
