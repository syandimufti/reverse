# Cosmo wiki

How Cosmo works inside, for anyone who changes its code. [README.md](README.md) covers features, shortcuts and building.

Update this file in the same change as the code, then run `scripts/wiki-check.sh`. See [Keeping this wiki current](#keeping-this-wiki-current).

- [Overview](#overview)
- [Backend modules](#backend-modules)
- [Commands](#commands)
- [Frontend files](#frontend-files)
- [Loading a repository](#loading-a-repository)
- [Running an action](#running-an-action)
- [Switching branches](#switching-branches)
- [Undo and redo](#undo-and-redo)
- [Conflicts](#conflicts)
- [Interactive rebase](#interactive-rebase)
- [Diffs and line staging](#diffs-and-line-staging)
- [Clone and create](#clone-and-create)
- [Saved settings](#saved-settings)
- [Limits](#limits)
- [Safety rules](#safety-rules)
- [Known gaps](#known-gaps)
- [Tests](#tests)
- [Common changes](#common-changes)
- [Keeping this wiki current](#keeping-this-wiki-current)

## Overview

Cosmo is a Tauri 2 app: a Rust backend and a React 19 window. The backend runs the installed `git` and parses its output.

```mermaid
flowchart LR
  View["React view"] --> Api["src/api.ts"]
  Api -- invoke --> Commands["commands.rs"]
  Commands --> Module["domain module"]
  Module --> Git["git.rs"]
  Git --> Cli["git process"]
```

The backend holds no repository state. The only thing it remembers is the process id of a running clone, so that the clone can be stopped.

## Backend modules

All in `src-tauri/src/`.

| File | Job |
| --- | --- |
| `main.rs` | Starts the app |
| `lib.rs` | Sets up Tauri, its plugins and the command list |
| `commands.rs` | One thin wrapper per command |
| `git.rs` | Runs git; `fingerprint()`, `reject_option()` and `Stopper` |
| `repo.rs` | Loads a repository; stage, commit, switch, merge, fetch, pull and push |
| `graph.rs` | Gives each commit a lane, a color and lines to the next row |
| `status.rs` | Parses `git status` and `--name-status` output |
| `diff.rs` | Parses a patch into hunks and lines |
| `patch.rs` | Stages or unstages single lines, and reverts one hunk of a commit |
| `actions.rs` | Checkout of a commit, cherry-pick, revert, reset, tags, patches, branch deletion |
| `rebase.rs` | Plans and starts rebases |
| `conflict.rs` | Reads conflict markers, writes the resolved file |
| `operation.rs` | Continues, skips or aborts a stopped operation |
| `undo.rs` | Undoes and redoes one step |
| `stash.rs` | Saves, applies, pops and deletes stashes |
| `worktree.rs` | Lists, creates and removes worktrees |
| `files.rs` | Reads, saves, blames and lists files, and shows a file's history |
| `create.rs` | Clones and creates repositories |
| `discover.rs` | Finds repositories below the default folder |
| `web.rs` | Builds GitHub and Bitbucket addresses |

Every git process gets these settings from `command()` in `git.rs`:

| Setting | Reason |
| --- | --- |
| `--literal-pathspecs` | A file named `*.txt` means that one file. `stash.rs` turns it off, because git then fails to remove the stashed untracked files |
| `GIT_TERMINAL_PROMPT=0` | git fails instead of waiting for a password nobody can type |
| `GIT_OPTIONAL_LOCKS=0` | Reading the status does not take locks |
| `GIT_EDITOR=true` | No editor opens |
| `PATH` from the login shell | Apps opened from Finder get a short `PATH` without Homebrew tools |

## Commands

The frontend calls these through `src/api.ts`.

| Area | Commands |
| --- | --- |
| Repository | `load_repo`, `find_root`, `find_repos`, `clone_repo`, `stop_clone`, `create_repo` |
| Commits | `commit_details`, `commit`, `stage`, `unstage`, `apply_lines`, `checkout_commit`, `cherry_pick`, `revert_commit`, `revert_hunk`, `reset_branch`, `create_patch` |
| Branches | `create_branch`, `switch_branch`, `share_branch`, `force_switch`, `track_branch`, `fast_forward`, `merge`, `delete_branch`, `delete_remote_branch` |
| Remotes | `fetch`, `pull`, `push`, `push_to` |
| Tags | `create_tag`, `delete_tag` |
| Rebase | `plan_rebase`, `start_rebase`, `rebase_onto` |
| Conflicts | `load_conflict`, `save_conflict`, `take_side`, `mark_resolved`, `continue_operation`, `skip_operation`, `abort_operation` |
| Undo | `undo`, `redo` |
| Stashes | `save_stash`, `apply_stash`, `pop_stash`, `delete_stash` |
| Worktrees | `create_worktree`, `remove_worktree` |
| Files | `file_diff`, `read_file`, `save_file`, `blame_file`, `file_history`, `list_files` |
| System | `branch_link`, `commit_link`, `open_pull_request`, `open_terminal`, `copy_text` |

## Frontend files

All in `src/`.

| File | Job |
| --- | --- |
| `main.tsx` | Mounts the app |
| `App.tsx` | Tabs, shared settings, zoom, tab shortcuts, version box |
| `RepoView.tsx` | One open repository: loading, actions, undo stacks, dialogs, layout |
| `api.ts` | Types and one function per backend command |
| `useStored.ts` | State kept in local storage |
| `styles.css` | All styles |
| `Welcome.tsx` | Start page with recent repositories and search |
| `NewRepoDialog.tsx` | Clone and create |
| `TabBar.tsx`, `Toolbar.tsx`, `Sidebar.tsx` | Tabs, top buttons, branch list |
| `CommitGraph.tsx` | The graph, its columns and hover fading |
| `LabelTag.tsx`, `labels.ts` | Branch and tag labels. A branch that matches its upstream shares one label with it |
| `Avatar.tsx`, `Icon.tsx`, `Code.tsx`, `highlight.ts` | Avatars, icons, highlighted code |
| `ResizeHandle.tsx` | Drag handle for columns and side panels |
| `DragLayer.tsx`, `dropMenu.ts` | Dragging a branch or commit, and the menu after dropping it |
| `commitMenu.ts`, `contextMenu.ts` | The right-click menu, and showing a native menu |
| `WorkingPanel.tsx`, `FileList.tsx`, `FileTree.tsx` | Changed files and the commit form |
| `CommitDetailsPanel.tsx`, `CommitFiles.tsx`, `StashPanel.tsx` | Details of the selected commit or stash |
| `FileView.tsx`, `DiffView.tsx`, `FileText.tsx`, `FileHistory.tsx`, `EditDialog.tsx` | An opened file: diff, text, blame, history, editing |
| `ConflictPanel.tsx`, `ConflictEditor.tsx`, `conflictText.ts` | Resolving conflicts |
| `RebaseEditor.tsx` | Editing a rebase plan |
| `NewBranchDialog.tsx`, `TagDialog.tsx`, `StashDialog.tsx` | Forms for a branch, tag or stash |
| `SharedBranchDialog.tsx`, `DiscardDialog.tsx`, `ConfirmDialog.tsx` | Questions before a switch or a destructive action |
| `Toast.tsx` | Short messages |

## Loading a repository

`load()` in `repo.rs` returns one `Repo` snapshot: refs, stashes, worktrees, status, the operation in progress and the commits with their graph rows.

`RepoView.tsx` reloads it after every action, when the window gets focus and when its tab becomes active. If two loads overlap, only the newest result is used.

- **Order.** Commits come from `git log --date-order`. Children always come before their parents, and the lane layout and hover fading depend on that.
- **Solo.** Loads only the history of the chosen refs.
- **Pin.** Reserves the leftmost lane for one ref. Solo and pin last until the tab is closed.
- **Stashes.** Appear as commits with one parent. The extra commits git creates for the index and untracked files are hidden.
- **Hover fading.** `historyOf()` in `CommitGraph.tsx` collects every loaded commit reachable from the label under the pointer. The rest fade.

## Running an action

Everything that changes a repository goes through `run` in `RepoView.tsx`:

1. Remember the current position (branch and HEAD) and show the busy label.
2. Call the backend.
3. If local changes block a switch, offer to discard them (see below).
4. Reload the repository, even after an error.
5. Record an undo step if an `UndoKind` was given.
6. If new conflicts appeared, show the conflict message in place of git's error.

Errors are plain strings with git's own output.

## Switching branches

`switchTo` in `RepoView.tsx` and `checkOut()` in `commitMenu.ts` decide what happens.

```mermaid
flowchart TD
  Start["Switch to a branch"] --> Held{"Used by another worktree?"}
  Held -- yes --> Ask["SharedBranchDialog: open that worktree, switch anyway, or cancel"]
  Held -- no --> Switch["git switch"]
  Ask -- switch anyway --> Switch
  Switch --> Blocked{"Local changes in the way?"}
  Blocked -- no --> Done["Switched, other changes are kept"]
  Blocked -- yes --> Discard["DiscardDialog: cancel or discard"]
  Discard -- discard --> Force["force_switch"]
```

- **Remote branch.** Checking one out switches to its local branch, or creates one that tracks it. A local branch that is only behind is fast-forwarded, unless another worktree uses it.
- **Blocked switch.** The app recognises git's words `would be overwritten by checkout`.
- **Discarding.** `force_switch()` runs `git switch --force`. It drops changes to tracked files and overwrites the untracked files in the way. Other untracked files stay. `--discard-changes` still refuses those untracked files, so it is not enough.

## Undo and redo

`RepoView.tsx` keeps an undo and a redo stack per tab. A step holds a kind and the positions before and after. `undo.rs` refuses a step if the repository is no longer at the expected position.

| Kind | Used for | Undo runs |
| --- | --- | --- |
| `commit` | Commits | `reset --soft`. Refused once the commit is on a remote |
| `move` | Merge, pull, rebase, cherry-pick, revert, fast-forward, hard reset | `reset --keep` |
| `softReset`, `mixedReset` | Resets | The same kind of reset, back |
| `switch` | Switching | Switch back |
| `createBranch` | New branches | Switch back and delete the branch |

- Pushing clears both stacks.
- An operation that stops on conflicts becomes one step when it finishes.
- Undo can't restore discarded changes, or deleted branches, tags and stashes.

## Conflicts

`load_operation()` in `repo.rs` finds a merge, rebase, cherry-pick or revert in progress from git's own state files. Conflicts without an operation come from applying a stash.

A is `current` (`--ours`) and B is `incoming` (`--theirs`). During a rebase, A is the branch being rebased onto.

1. `ConflictPanel.tsx` lists the conflicted files.
2. `ConflictEditor.tsx` shows both sides and the result. Choices are kept in memory while the app runs, so closing the editor does not lose them.
3. `save()` in `conflict.rs` checks the fingerprint, writes the file with its original line endings and stages it.
4. A merge finishes with a commit. The others finish with Continue or Skip.

Files that are binary, or deleted on one side, are resolved by taking a whole side. `mark_resolved()` refuses files that still contain conflict markers.

## Interactive rebase

`plan()` in `rebase.rs` lists the commits, oldest first, and refuses a range with a merge commit. The plan says whether the oldest commit is already on a remote.

`start()` checks that the branch still has the same commits, then writes a todo file to `cosmo-rebase` in the git folder and passes it to `git rebase --interactive`. No editor opens, so new messages are set with `exec git commit --amend`.

## Diffs and line staging

- **Fingerprint.** Each diff carries a hash of the exact patch. Staging lines or reverting a hunk creates the patch again and refuses if the hash differs.
- **Line staging.** `apply_lines()` builds a smaller patch from the chosen lines and runs `git apply --cached`. Deleted, truncated and non UTF-8 files can only be staged whole.
- **Editing.** `save()` in `files.rs` keeps the file's line endings and refuses files that mix them.

## Clone and create

`run_with_progress()` passes git's progress lines to the window through a Tauri `Channel`. The clone runs in its own process group, and `stop_clone` sends a signal to the whole group, so ssh ends too. git then removes the unfinished folder.

`Stopper` holds one process, so it supports one clone at a time.

## Saved settings

Kept in local storage. macOS ties it to the app identifier `dev.gitgraph.desktop`, so changing the identifier loses these settings.

| Key | Holds |
| --- | --- |
| `openTabs` | Open tabs and the active one |
| `recentRepos` | The last 8 repositories |
| `defaultFolder` | Folder to search for repositories |
| `columns`, `columnWidths` | Extra graph columns and resized widths |
| `panelWidths`, `sidebarOpen` | Side panel widths, and whether the branch list is open |
| `fileView` | File list as paths or a tree |
| `zoom` | Zoom level in percent |

## Limits

| Limit | Value | Constant |
| --- | --- | --- |
| Commits per page | 5000 | `PAGE_SIZE` |
| Lines in one diff | 5000 | `MAX_LINES` |
| Text file size | 2 MiB | `MAX_TEXT_SIZE` |
| Highlighted text | 300,000 characters | `MAX_LENGTH` |
| Folder depth when finding repositories | 5 | `MAX_DEPTH` |

## Safety rules

- Names that start with `-` are refused by `reject_option()` before they reach git as arguments.
- Content the user saw is checked by fingerprint before it is changed.
- `working_file()` in `files.rs` only opens regular files that git lists inside the repository.
- Stashes are found by hash, because their numbers shift.
- `push_to` never forces.
- The content security policy in `src-tauri/tauri.conf.json` blocks outside connections from the window.
- A Tauri or plugin function called from JavaScript needs permission in `src-tauri/capabilities/default.json`.

## Known gaps

- Creating a branch from another commit, merging, pulling and rebasing show git's plain error when local changes block them. Only switches offer to discard.
- The blocked switch check looks for git's English text. A git that answers in another language shows the plain error.
- Pull request, branch and commit links work for GitHub and Bitbucket Cloud only.
- Opening a terminal works on macOS only.
- Clones that need a typed password fail, because no prompt can open.
- The frontend has no automated tests.

## Tests

Run `cargo test` in `src-tauri/`. Unit tests sit in `graph.rs`, `conflict.rs`, `diff.rs` and `web.rs`.

| File in `src-tauri/tests/` | Covers |
| --- | --- |
| `repo.rs` | Loading, staging, diffs, merges, push and pull, switching |
| `actions.rs` | Commit actions, resets, worktrees, files, rebase onto a branch, links |
| `editing.rs` | Conflicts, line staging, interactive rebase, undo |
| `stash.rs` | Stashes |
| `create.rs` | Clone, stop and create |
| `discover.rs` | Finding repositories |
| `support/mod.rs` | `Sandbox`, a temporary repository |

## Common changes

**Add a backend command**

1. Write the function in its module.
2. Add the wrapper in `commands.rs`. Keep it `#[tauri::command(async)]`, or a slow git process blocks the window.
3. Add it to `generate_handler!` in `lib.rs`.
4. Add the function and its types to `src/api.ts`. Rust fields arrive in camelCase.
5. Add it to [Commands](#commands).

**Make an action undoable.** Pass an `UndoKind` to `run`. A new kind needs a case in both `undo()` and `redo()`.

**Change the version.** Set `version` in `src-tauri/tauri.conf.json`, `package.json` and `src-tauri/Cargo.toml`. The version box shows the first one.

## Keeping this wiki current

Every code change updates this file in the same commit. Edit the sections about the behaviour you changed, then run this in `gitkraken/`:

```sh
scripts/wiki-check.sh
```

It fails when:

- a source file or backend command is missing here
- this page names a file or function that no longer exists

It also lists code that changed since `origin/main` when this page did not. That is a reminder to read the page again. The script can't tell whether a description is still true.
