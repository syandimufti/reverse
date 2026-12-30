// Every command is `async` so that a slow git process never blocks the window's main thread.
use std::path::PathBuf;

use crate::conflict::{self, ConflictedFile, Side};
use crate::diff::Diff;
use crate::patch::{self, LineRef};
use crate::pull_request;
use crate::rebase::{self, RebasePlan, RebaseStep};
use crate::repo::{self, CommitDetails, DiffSource, Repo};
use crate::stash;
use crate::undo::{self, UndoStep};

#[tauri::command(async)]
pub fn load_repo(repo: PathBuf, limit: usize) -> Result<Repo, String> {
    repo::load(&repo, limit)
}

#[tauri::command(async)]
pub fn commit_details(repo: PathBuf, hash: String) -> Result<CommitDetails, String> {
    repo::commit_details(&repo, &hash)
}

#[tauri::command(async)]
pub fn file_diff(
    repo: PathBuf,
    source: DiffSource,
    path: String,
    original_path: Option<String>,
) -> Result<Diff, String> {
    repo::file_diff(&repo, &source, &path, original_path.as_deref())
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
pub fn track_branch(repo: PathBuf, name: String) -> Result<(), String> {
    repo::track_branch(&repo, &name)
}

#[tauri::command(async)]
pub fn merge(repo: PathBuf, name: String) -> Result<(), String> {
    repo::merge(&repo, &name)
}

#[tauri::command(async)]
pub fn abort_merge(repo: PathBuf) -> Result<(), String> {
    repo::abort_merge(&repo)
}

#[tauri::command(async)]
pub fn fetch(repo: PathBuf) -> Result<(), String> {
    repo::fetch(&repo)
}

#[tauri::command(async)]
pub fn pull(repo: PathBuf) -> Result<(), String> {
    repo::pull(&repo)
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
pub fn plan_rebase(repo: PathBuf, hash: String) -> Result<RebasePlan, String> {
    rebase::plan(&repo, &hash)
}

#[tauri::command(async)]
pub fn start_rebase(repo: PathBuf, hash: String, steps: Vec<RebaseStep>) -> Result<(), String> {
    rebase::start(&repo, &hash, &steps)
}

#[tauri::command(async)]
pub fn rebase_onto(repo: PathBuf, name: String) -> Result<(), String> {
    rebase::onto(&repo, &name)
}

#[tauri::command(async)]
pub fn continue_rebase(repo: PathBuf) -> Result<(), String> {
    rebase::resume(&repo)
}

#[tauri::command(async)]
pub fn skip_rebase(repo: PathBuf) -> Result<(), String> {
    rebase::skip(&repo)
}

#[tauri::command(async)]
pub fn abort_rebase(repo: PathBuf) -> Result<(), String> {
    rebase::abort(&repo)
}

#[tauri::command(async)]
pub fn undo(repo: PathBuf, step: UndoStep) -> Result<(), String> {
    undo::undo(&repo, &step)
}

#[tauri::command(async)]
pub fn mark_resolved(repo: PathBuf, path: String) -> Result<(), String> {
    conflict::mark_resolved(&repo, &path)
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
pub fn find_root(path: PathBuf) -> Result<String, String> {
    repo::find_root(&path)
}

#[tauri::command(async)]
pub fn open_pull_request(repo: PathBuf) -> Result<(), String> {
    let url = pull_request::url(&repo)?;
    tauri_plugin_opener::open_url(url, None::<&str>).map_err(|e| e.to_string())
}
