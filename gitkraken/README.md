# gitgraph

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
- `src-tauri/src/repo.rs` holds every read and write operation.
- `src-tauri/src/graph.rs` assigns commits to graph lanes.
- `src/api.ts` mirrors the Rust types, so change both together.
