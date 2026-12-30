use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{git, repo};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    /// Absent when the worktree is not on a branch.
    pub branch: Option<String>,
    pub is_missing: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum WorktreeSource {
    Branch { name: String },
    RemoteBranch { name: String },
    Commit { hash: String },
}

pub fn list(repo: &Path) -> Result<Vec<Worktree>, String> {
    let output = git::run(repo, &["worktree", "list", "--porcelain"])?;
    let mut worktrees: Vec<Worktree> = Vec::new();
    for line in output.lines() {
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key == "worktree" {
            worktrees.push(Worktree {
                path: value.to_string(),
                branch: None,
                is_missing: false,
            });
        } else if let Some(worktree) = worktrees.last_mut() {
            match key {
                "branch" => {
                    worktree.branch = value.strip_prefix("refs/heads/").map(str::to_string);
                }
                "prunable" => worktree.is_missing = true,
                _ => {}
            }
        }
    }
    Ok(worktrees)
}

pub fn create(repo: &Path, path: &str, source: &WorktreeSource) -> Result<(), String> {
    git::reject_option(path)?;
    match source {
        WorktreeSource::Branch { name } => {
            git::reject_option(name)?;
            git::run(repo, &["worktree", "add", path, name])?;
        }
        WorktreeSource::RemoteBranch { name } => {
            let (_, local) = repo::split_remote_branch(repo, name)?;
            git::reject_option(&local)?;
            git::run(
                repo,
                &["worktree", "add", "--track", "-b", &local, path, name],
            )?;
        }
        WorktreeSource::Commit { hash } => {
            git::reject_option(hash)?;
            git::run(repo, &["worktree", "add", "--detach", path, hash])?;
        }
    }
    Ok(())
}

/// git refuses when the worktree has uncommitted changes.
pub fn remove(repo: &Path, path: &str) -> Result<(), String> {
    git::run(repo, &["worktree", "remove", "--", path])?;
    Ok(())
}
