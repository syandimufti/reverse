// Every command is `async` so that a slow git process never blocks the window's main thread.
use std::path::PathBuf;

use tauri::State;
use tauri::ipc::Channel;
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::actions::{self, ResetMode};
use crate::conflict::{self, ConflictedFile, Side};
use crate::create;
use crate::diff::Diff;
use crate::discover;
use crate::files::{self, BlameLine, FileText, FileVersion};
use crate::git::Stopper;
use crate::operation;
use crate::patch::{self, LineRef};
use crate::rebase::{self, RebasePlan, RebaseRange, RebaseStep};
use crate::repo::{
    self, CommitDetails, DiffOptions, DiffSource, LoadOptions, PullMode, Repo, SwitchTarget,
};
use crate::stash;
use crate::undo::{self, UndoStep};
use crate::web;
use crate::worktree::{self, WorktreeSource};

#[tauri::command(async)]
pub fn commit_details(repo: PathBuf, hash: String) -> Result<CommitDetails, String> {
    repo::commit_details(&repo, &hash)
}

#[tauri::command(async)]
pub fn stage(repo: PathBuf, paths: Vec<String>) -> Result<(), String> {
    repo::stage(&repo, &paths)
}

#[tauri::command(async)]
pub fn unstage(repo: PathBuf, paths: Vec<String>) -> Result<(), String> {
    repo::unstage(&repo, &paths)
}

#[tauri::command(async)]
pub fn commit(repo: PathBuf, message: String) -> Result<(), String> {
    repo::commit(&repo, &message)
}

#[tauri::command(async)]
pub fn create_branch(repo: PathBuf, name: String, start: Option<String>) -> Result<(), String> {
    repo::create_branch(&repo, &name, start.as_deref())
}

#[tauri::command(async)]
pub fn switch_branch(repo: PathBuf, name: String) -> Result<(), String> {
    repo::switch_branch(&repo, &name)
}

#[tauri::command(async)]
pub fn share_branch(repo: PathBuf, name: String) -> Result<(), String> {
    repo::share_branch(&repo, &name)
}

#[tauri::command(async)]
pub fn force_switch(repo: PathBuf, target: SwitchTarget) -> Result<(), String> {
    repo::force_switch(&repo, &target)
}

#[tauri::command(async)]
pub fn track_branch(repo: PathBuf, name: String) -> Result<(), String> {
    repo::track_branch(&repo, &name)
}

#[tauri::command(async)]
pub fn merge(repo: PathBuf, name: String) -> Result<(), String> {
    repo::merge(&repo, &name)
}

#[tauri::command(async)]
pub fn fetch(repo: PathBuf) -> Result<(), String> {
    repo::fetch(&repo)
}

#[tauri::command(async)]
pub fn push(repo: PathBuf) -> Result<(), String> {
    repo::push(&repo)
}

#[tauri::command(async)]
pub fn load_conflict(repo: PathBuf, path: String) -> Result<ConflictedFile, String> {
    conflict::load(&repo, &path)
}

#[tauri::command(async)]
pub fn save_conflict(
    repo: PathBuf,
    path: String,
    fingerprint: String,
    resolutions: Vec<String>,
) -> Result<(), String> {
    conflict::save(&repo, &path, &fingerprint, &resolutions)
}

#[tauri::command(async)]
pub fn take_side(repo: PathBuf, path: String, side: Side) -> Result<(), String> {
    conflict::take_side(&repo, &path, side)
}

#[tauri::command(async)]
pub fn apply_lines(
    repo: PathBuf,
    source: DiffSource,
    path: String,
    fingerprint: String,
    selection: Vec<LineRef>,
) -> Result<(), String> {
    patch::apply_lines(&repo, &source, &path, &fingerprint, &selection)
}

#[tauri::command(async)]
pub fn rebase_onto(repo: PathBuf, name: String) -> Result<(), String> {
    rebase::onto(&repo, &name)
}

#[tauri::command(async)]
pub fn undo(repo: PathBuf, step: UndoStep) -> Result<(), String> {
    undo::undo(&repo, &step)
}

#[tauri::command(async)]
pub fn mark_resolved(repo: PathBuf, paths: Vec<String>) -> Result<(), String> {
    conflict::mark_resolved(&repo, &paths)
}

#[tauri::command(async)]
pub fn save_stash(repo: PathBuf, message: String, include_untracked: bool) -> Result<(), String> {
    stash::save(&repo, &message, include_untracked)
}

#[tauri::command(async)]
pub fn apply_stash(repo: PathBuf, hash: String) -> Result<(), String> {
    stash::apply(&repo, &hash)
}

#[tauri::command(async)]
pub fn pop_stash(repo: PathBuf, hash: String) -> Result<(), String> {
    stash::pop(&repo, &hash)
}

#[tauri::command(async)]
pub fn delete_stash(repo: PathBuf, hash: String) -> Result<(), String> {
    stash::delete(&repo, &hash)
}

#[tauri::command(async)]
pub fn find_repos(folder: PathBuf) -> Result<Vec<String>, String> {
    discover::find_repos(&folder)
}

#[tauri::command(async)]
pub fn clone_repo(
    url: String,
    parent: PathBuf,
    name: String,
    on_progress: Channel<String>,
    stopper: State<Stopper>,
) -> Result<PathBuf, String> {
    create::clone(&url, &parent, &name, &stopper, |line| {
        // The clone goes on when the window that shows its progress is gone.
        let _ = on_progress.send(line.to_string());
    })
}

#[tauri::command(async)]
pub fn stop_clone(stopper: State<Stopper>) -> Result<(), String> {
    stopper.stop()
}

#[tauri::command(async)]
pub fn create_repo(parent: PathBuf, name: String) -> Result<PathBuf, String> {
    create::init(&parent, &name)
}

#[tauri::command(async)]
pub fn fast_forward(repo: PathBuf, name: String) -> Result<(), String> {
    repo::fast_forward(&repo, &name)
}

#[tauri::command(async)]
pub fn find_root(path: PathBuf) -> Result<String, String> {
    repo::find_root(&path)
}

#[tauri::command(async)]
pub fn load_repo(repo: PathBuf, options: LoadOptions) -> Result<Repo, String> {
    repo::load(&repo, &options)
}

#[tauri::command(async)]
pub fn file_diff(
    repo: PathBuf,
    source: DiffSource,
    path: String,
    original_path: Option<String>,
    options: DiffOptions,
) -> Result<Diff, String> {
    repo::file_diff(&repo, &source, &path, original_path.as_deref(), &options)
}

#[tauri::command(async)]
pub fn pull(repo: PathBuf, mode: PullMode) -> Result<(), String> {
    repo::pull(&repo, mode)
}

#[tauri::command(async)]
pub fn plan_rebase(repo: PathBuf, range: RebaseRange) -> Result<RebasePlan, String> {
    rebase::plan(&repo, &range)
}

#[tauri::command(async)]
pub fn start_rebase(
    repo: PathBuf,
    range: RebaseRange,
    steps: Vec<RebaseStep>,
) -> Result<(), String> {
    rebase::start(&repo, &range, &steps)
}

#[tauri::command(async)]
pub fn continue_operation(repo: PathBuf) -> Result<(), String> {
    operation::resume(&repo)
}

#[tauri::command(async)]
pub fn skip_operation(repo: PathBuf) -> Result<(), String> {
    operation::skip(&repo)
}

#[tauri::command(async)]
pub fn abort_operation(repo: PathBuf) -> Result<(), String> {
    operation::abort(&repo)
}

#[tauri::command(async)]
pub fn redo(repo: PathBuf, step: UndoStep) -> Result<(), String> {
    undo::redo(&repo, &step)
}

#[tauri::command(async)]
pub fn revert_hunk(
    repo: PathBuf,
    hash: String,
    path: String,
    fingerprint: String,
    hunk: usize,
) -> Result<(), String> {
    patch::revert_hunk(&repo, &hash, &path, &fingerprint, hunk)
}

#[tauri::command(async)]
pub fn checkout_commit(repo: PathBuf, hash: String) -> Result<(), String> {
    actions::checkout_commit(&repo, &hash)
}

#[tauri::command(async)]
pub fn cherry_pick(repo: PathBuf, hash: String) -> Result<(), String> {
    actions::cherry_pick(&repo, &hash)
}

#[tauri::command(async)]
pub fn revert_commit(repo: PathBuf, hash: String) -> Result<(), String> {
    actions::revert(&repo, &hash)
}

#[tauri::command(async)]
pub fn reset_branch(repo: PathBuf, hash: String, mode: ResetMode) -> Result<(), String> {
    actions::reset(&repo, &hash, mode)
}

#[tauri::command(async)]
pub fn delete_branch(repo: PathBuf, name: String) -> Result<(), String> {
    actions::delete_branch(&repo, &name)
}

#[tauri::command(async)]
pub fn delete_remote_branch(repo: PathBuf, name: String) -> Result<(), String> {
    actions::delete_remote_branch(&repo, &name)
}

#[tauri::command(async)]
pub fn push_to(repo: PathBuf, branch: String, remote_branch: String) -> Result<(), String> {
    actions::push_to(&repo, &branch, &remote_branch)
}

#[tauri::command(async)]
pub fn create_tag(
    repo: PathBuf,
    name: String,
    hash: String,
    message: Option<String>,
) -> Result<(), String> {
    actions::create_tag(&repo, &name, &hash, message.as_deref())
}

#[tauri::command(async)]
pub fn delete_tag(repo: PathBuf, name: String) -> Result<(), String> {
    actions::delete_tag(&repo, &name)
}

#[tauri::command(async)]
pub fn create_patch(repo: PathBuf, hash: String, destination: String) -> Result<(), String> {
    actions::create_patch(&repo, &hash, &destination)
}

#[tauri::command(async)]
pub fn create_worktree(repo: PathBuf, path: String, source: WorktreeSource) -> Result<(), String> {
    worktree::create(&repo, &path, &source)
}

#[tauri::command(async)]
pub fn remove_worktree(repo: PathBuf, path: String) -> Result<(), String> {
    worktree::remove(&repo, &path)
}

#[tauri::command(async)]
pub fn read_file(repo: PathBuf, source: DiffSource, path: String) -> Result<FileText, String> {
    files::read(&repo, &source, &path)
}

#[tauri::command(async)]
pub fn save_file(
    repo: PathBuf,
    path: String,
    fingerprint: String,
    text: String,
) -> Result<(), String> {
    files::save(&repo, &path, &fingerprint, &text)
}

#[tauri::command(async)]
pub fn blame_file(
    repo: PathBuf,
    hash: Option<String>,
    path: String,
) -> Result<Vec<BlameLine>, String> {
    files::blame(&repo, hash.as_deref(), &path)
}

#[tauri::command(async)]
pub fn file_history(
    repo: PathBuf,
    hash: Option<String>,
    path: String,
) -> Result<Vec<FileVersion>, String> {
    files::history(&repo, hash.as_deref(), &path)
}

#[tauri::command(async)]
pub fn list_files(repo: PathBuf, hash: String) -> Result<Vec<String>, String> {
    files::list(&repo, &hash)
}

#[tauri::command(async)]
pub fn branch_link(repo: PathBuf, name: String) -> Result<String, String> {
    web::branch_url(&repo, &name)
}

#[tauri::command(async)]
pub fn commit_link(repo: PathBuf, remote: String, hash: String) -> Result<String, String> {
    web::commit_url(&repo, &remote, &hash)
}

#[tauri::command(async)]
pub fn open_pull_request(repo: PathBuf) -> Result<(), String> {
    let url = web::new_pull_request_url(&repo)?;
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn open_terminal(repo: PathBuf) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("Opening a terminal only works on macOS for now.".to_string());
    }
    tauri_plugin_opener::open_path(repo, Some("Terminal")).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn copy_text(app: tauri::AppHandle, text: String) -> Result<(), String> {
    app.clipboard().write_text(text).map_err(|e| e.to_string())
}
