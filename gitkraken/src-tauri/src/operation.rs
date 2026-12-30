use std::path::Path;

use crate::git;
use crate::repo::{self, Operation};

fn run(repo: &Path, option: &str) -> Result<(), String> {
    let command = match repo::load_operation(repo)? {
        Some(Operation::Merge { .. }) => "merge",
        Some(Operation::Rebase { .. }) => "rebase",
        Some(Operation::CherryPick { .. }) => "cherry-pick",
        Some(Operation::Revert { .. }) => "revert",
        None => return Err("There is nothing in progress.".to_string()),
    };
    git::run(repo, &[command, option])?;
    Ok(())
}

pub fn resume(repo: &Path) -> Result<(), String> {
    run(repo, "--continue")
}

pub fn skip(repo: &Path) -> Result<(), String> {
    run(repo, "--skip")
}

pub fn abort(repo: &Path) -> Result<(), String> {
    run(repo, "--abort")
}
