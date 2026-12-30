# reverse

A collection of apps and reverse engineering projects. Each one has its own folder, with its own README and build setup.

| Folder | Project |
| --- | --- |
| [`gitkraken/`](gitkraken/README.md) | Cosmo, a desktop Git client built with Tauri, Rust and React |

## Cosmo

Cosmo is a Git client for macOS that runs your installed `git`. With it you can:

- browse the commit graph, and switch branches with a double-click
- drag a branch or commit onto a branch to merge, rebase, cherry-pick or push
- stage single lines, edit a rebase before it starts, and resolve conflicts in the app
- work with stashes, worktrees and several repositories in tabs
- undo and redo common actions, such as commits, merges and branch switches

The [Cosmo README](gitkraken/README.md) has the full feature list, keyboard shortcuts, tests and code layout. The [wiki](gitkraken/WIKI.md) explains how it works inside.

### Run it

You need Rust, Node.js 22.12 or newer, and Git 2.31 or newer.

```sh
cd gitkraken
npm install
npm run tauri dev
```

To build the app, run `npm run tauri build` in the same folder. `Cosmo.app` lands in `gitkraken/src-tauri/target/release/bundle/macos/`.

## Add a project

Give each new project its own top-level folder with its own README, and add a row to the table above.
