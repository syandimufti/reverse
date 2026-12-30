# Cosmo

A desktop Git client built with Tauri: a Rust backend that runs your installed `git`, and a React interface.

## Run

Needs Rust, Node.js 22.12 or newer, and Git 2.31 or newer.

```sh
npm install
npm run tauri dev
```

Build the macOS app with `npm run tauri build`. It lands in `src-tauri/target/release/bundle/macos/`.

## Test

```sh
cd src-tauri && cargo test
```

The tests create temporary repositories and never touch your own.

## Layout

- `src-tauri/src/git.rs` runs git.
- `src-tauri/src/repo.rs` loads a repository and holds the basic operations.
- `src-tauri/src/graph.rs` assigns commits to graph lanes.
- `src-tauri/src/conflict.rs` reads conflict markers and writes the resolved file.
- `src-tauri/src/patch.rs` stages and unstages single lines, and reverts hunks.
- `src-tauri/src/rebase.rs` plans and runs rebases.
- `src-tauri/src/stash.rs` creates, applies and deletes stashes.
- `src-tauri/src/actions.rs` holds the right-click commit actions: cherry-pick, revert, reset, tags and patches.
- `src-tauri/src/operation.rs` continues, skips or aborts whatever stopped on a conflict.
- `src-tauri/src/worktree.rs` lists, creates and removes worktrees.
- `src-tauri/src/files.rs` reads, saves, blames and lists files.
- `src-tauri/src/discover.rs` finds the repositories in your default folder.
- `src-tauri/src/web.rs` builds GitHub and Bitbucket page addresses.
- `src-tauri/src/undo.rs` reverses the last action and repeats it.
- `src/App.tsx` manages the tabs, and `src/RepoView.tsx` is one open repository.
- `src/commitMenu.ts` defines the right-click menu, and `src/dropMenu.ts` the menu after a drag.
- `src/api.ts` mirrors the Rust types, so change both together.
