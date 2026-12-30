// Every command is `async` so that a slow git process never blocks the window's main thread.
use std::path::PathBuf;

use crate::diff::Diff;
use crate::repo::{self, CommitDetails, DiffSource, Repo};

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
