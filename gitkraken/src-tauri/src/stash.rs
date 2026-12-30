use std::path::Path;

use crate::{git, repo};

pub fn save(repo: &Path, message: &str, include_untracked: bool) -> Result<(), String> {
    let count = repo::load_stashes(repo)?.len();
    // With literal pathspecs, git saves the untracked files but fails to remove them from the folder.
    let mut args = vec!["--no-literal-pathspecs", "stash", "push", "--quiet"];
    if include_untracked {
        args.push("--include-untracked");
    }
    if !message.is_empty() {
        args.extend(["--message", message]);
    }
    git::run(repo, &args)?;
    // git reports success even when it found nothing to stash.
    if repo::load_stashes(repo)?.len() == count {
        return Err("There was nothing to stash.".to_string());
    }
    Ok(())
}

// Positions shift whenever a stash is added or removed, so the hash decides which one is meant.
fn run_on(repo: &Path, action: &str, hash: &str) -> Result<(), String> {
    let index = repo::load_stashes(repo)?
        .iter()
        .position(|stash| stash.hash == hash)
        .ok_or("This stash no longer exists.")?;
    git::run(repo, &["stash", action, &format!("stash@{{{index}}}")])?;
    Ok(())
}

pub fn apply(repo: &Path, hash: &str) -> Result<(), String> {
    run_on(repo, "apply", hash)
}

/// git keeps the stash when applying it causes a conflict.
pub fn pop(repo: &Path, hash: &str) -> Result<(), String> {
    run_on(repo, "pop", hash)
}

pub fn delete(repo: &Path, hash: &str) -> Result<(), String> {
    run_on(repo, "drop", hash)
}
