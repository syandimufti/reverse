# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Each project has its own top-level folder. Today there is one: `gitkraken/`, a desktop Git client called Cosmo (Tauri 2, Rust backend, React 19 frontend). Paths and commands below are relative to `gitkraken/`.

## Commands

Needs Rust, Node.js 22.12 or newer, and Git 2.31 or newer.

```sh
npm install
npm run tauri dev      # run the app
npm run tauri build    # macOS app, in src-tauri/target/release/bundle/macos/
npx tsc --noEmit       # type check the frontend (npm run build also does this)

cd src-tauri
cargo test                                             # all tests
cargo test --test repo                                 # one integration file, tests/repo.rs
cargo test --test repo option_like_names_are_rejected  # one test
cargo test --lib graph                                 # unit tests of one module
```

The frontend has no tests, and no linter is configured.

## Keep the wiki current (required)

`WIKI.md` describes how Cosmo works. Every code change must keep it true, in the same change:

1. Read the sections about the behaviour you changed, and update them.
2. Add new files and commands, and remove the ones that are gone.
3. Run `scripts/wiki-check.sh` and fix every error. It checks names only, so step 1 still needs reading.

## Architecture

`README.md` says what each backend module is for. The parts below span several files.

**Adding a backend call** touches four places: the function in its domain module, a thin `#[tauri::command(async)]` wrapper in `commands.rs`, the `generate_handler!` list in `lib.rs`, and the `invoke` wrapper in `src/api.ts`. The types in `api.ts` are written by hand to match the Rust ones (serde `camelCase`, enums tagged with `kind`), so change both together. Keep commands `async`, or a slow git process blocks the window.

**Running git.** The backend shells out to the installed `git`, always through the `run*` functions in `git.rs`. They set the flags and environment the parsers rely on: literal pathspecs, no terminal prompt, no editor, and the login shell's `PATH` (apps opened from Finder get a minimal one). Errors are plain `String`s holding git's own output, shown as is in the UI. `RepoView.tsx` also matches on that text to detect a checkout blocked by local changes.

**Two safety checks** recur in the backend:
- `git::reject_option` refuses names that start with `-` before they reach git as arguments.
- `git::fingerprint` hashes the content the user was shown. Operations that edit a file, diff or conflict take the fingerprint back and refuse if the content has changed since.

**State flow.** The backend keeps no repository state. `repo::load` returns a whole `Repo` snapshot (commits with graph lanes, refs, status, operation in progress), and the frontend reloads it after every action, on window focus and when a tab becomes active. Actions that change a repository go through `run` in `RepoView.tsx`, which sets the busy label, reports errors, reloads and records undo.

**Undo** is split across both sides. `RepoView.tsx` holds the undo and redo stacks as before/after positions (branch and HEAD), and pushing clears them. `undo.rs` performs a step only if the repository is still at the expected position. To make an action undoable, pass an `UndoKind` to `run`. An action that stops on conflicts is recorded once, when the whole operation finishes.

**Tabs.** `App.tsx` owns the tabs and the settings shared between them, saved in local storage (`useStored`). Each visited tab keeps its own mounted `RepoView`, so global listeners there must check `active`.

**Permissions.** A Tauri or plugin API called from JavaScript needs an entry in `src-tauri/capabilities/default.json`. The app's own commands do not.

**Tests** in `src-tauri/tests/` call the public modules of `cosmo_lib` directly, without Tauri. Use `Sandbox` from `tests/support/mod.rs`, which creates a configured temporary repository.
