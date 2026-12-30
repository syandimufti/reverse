# Cosmo

A desktop Git client built with Tauri: a Rust backend that runs your installed `git`, and a React interface. It is built for macOS.

## Features

- **Graph.** Browse commits with their branches and tags. Pointing at a label fades the commits it does not contain. Branches can be shown alone (solo) or pinned to the left.
- **Branches.** Double-click a branch to switch to it. Drag a branch or commit onto a branch to merge, rebase, cherry-pick or push.
- **Commits.** Stage whole files or single lines, then commit. Right-click a commit to cherry-pick, revert, reset, tag it or save it as a patch.
- **Rebase.** Edit the list of commits before an interactive rebase starts.
- **Conflicts.** Compare both sides, choose what to keep and edit the result.
- **Files.** View, edit and blame a file, or see its history.
- **Stashes and worktrees.** Create, open and remove them from the app.
- **Repositories.** Open several in tabs, clone or create new ones, and search all the repositories in a default folder.
- **Undo and redo.** Covers commits, merges, pulls, rebases, soft and mixed resets, branch switches and new branches.

Hard resets and discarded changes can't be undone from the app. Links to branches, commits and new pull requests work for GitHub and Bitbucket.

## Shortcuts

| Keys | Action |
| --- | --- |
| `⌘T` | New tab |
| `⌘1` to `⌘9` | Go to a tab |
| `⌃Tab`, `⌃⇧Tab` | Next or previous tab |
| `⌘⌥F` | Filter branches, or search repositories on the start page |
| `⌘+`, `⌘-`, `⌘0` | Zoom in, out or back to 100% |
| `↑`, `↓` | Move through the commits when the graph has focus |
| `Esc` | Close the open file |

## Run

Needs Rust, Node.js 22.12 or newer, and Git 2.31 or newer.

```sh
npm install
npm run tauri dev
```

Build the macOS app with `npm run tauri build`. It lands in `src-tauri/target/release/bundle/macos/`.

## Version

The number at the bottom right of the window comes from `version` in `src-tauri/tauri.conf.json`. Change it there, and keep `package.json` and `src-tauri/Cargo.toml` the same. Then build the app again.

## Test

```sh
cd src-tauri && cargo test
```

The tests create temporary repositories and never touch your own.

## Layout

[WIKI.md](WIKI.md) explains how the parts work together.

- `src-tauri/src/git.rs` runs git.
- `src-tauri/src/repo.rs` loads a repository and holds the basic operations.
- `src-tauri/src/create.rs` clones and creates repositories.
- `src-tauri/src/status.rs` and `src-tauri/src/diff.rs` parse git's status and diff output.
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
- `src-tauri/src/commands.rs` exposes the backend to the interface.
- `src/App.tsx` manages the tabs, and `src/RepoView.tsx` is one open repository.
- `src/commitMenu.ts` defines the right-click menu, and `src/dropMenu.ts` the menu after a drag.
- `src/api.ts` mirrors the Rust types, so change both together.
