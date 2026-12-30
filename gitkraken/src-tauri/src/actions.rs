use std::path::Path;

use serde::Deserialize;

use crate::{git, repo};

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ResetMode {
    Soft,
    Mixed,
    Hard,
}

fn is_merge(repo: &Path, hash: &str) -> bool {
    let second_parent = format!("{hash}^2");
    git::run(repo, &["rev-parse", "--verify", "--quiet", &second_parent]).is_ok()
}

pub fn checkout_commit(repo: &Path, hash: &str) -> Result<(), String> {
    git::reject_option(hash)?;
    git::run(repo, &["switch", "--detach", hash])?;
    Ok(())
}

// For a merge, both actions use its changes relative to the branch it was merged into.
fn replay(repo: &Path, command: &str, hash: &str) -> Result<(), String> {
    git::reject_option(hash)?;
    let mut args = vec![command];
    if command == "revert" {
        args.push("--no-edit");
    }
    if is_merge(repo, hash) {
        args.extend(["--mainline", "1"]);
    }
    args.push(hash);
    git::run(repo, &args)?;
    Ok(())
}

pub fn cherry_pick(repo: &Path, hash: &str) -> Result<(), String> {
    replay(repo, "cherry-pick", hash)
}

pub fn revert(repo: &Path, hash: &str) -> Result<(), String> {
    replay(repo, "revert", hash)
}

pub fn reset(repo: &Path, hash: &str, mode: ResetMode) -> Result<(), String> {
    git::reject_option(hash)?;
    let option = match mode {
        ResetMode::Soft => "--soft",
        ResetMode::Mixed => "--mixed",
        ResetMode::Hard => "--hard",
    };
    git::run(repo, &["reset", "--quiet", option, hash])?;
    Ok(())
}

pub fn delete_branch(repo: &Path, name: &str) -> Result<(), String> {
    git::run(repo, &["branch", "-D", "--", name])?;
    Ok(())
}

pub fn delete_remote_branch(repo: &Path, name: &str) -> Result<(), String> {
    let (remote, branch) = repo::split_remote_branch(repo, name)?;
    git::reject_option(&remote)?;
    let target = format!("refs/heads/{branch}");
    git::run(repo, &["push", &remote, "--delete", &target])?;
    Ok(())
}

/// Pushes a local branch to a remote branch that may have another name. It never forces.
pub fn push_to(repo: &Path, branch: &str, remote_branch: &str) -> Result<(), String> {
    let (remote, target) = repo::split_remote_branch(repo, remote_branch)?;
    git::reject_option(&remote)?;
    let refspec = format!("refs/heads/{branch}:refs/heads/{target}");
    git::run(repo, &["push", &remote, &refspec])?;
    Ok(())
}

pub fn create_tag(
    repo: &Path,
    name: &str,
    hash: &str,
    message: Option<&str>,
) -> Result<(), String> {
    git::reject_option(name)?;
    git::reject_option(hash)?;
    match message {
        Some(message) => git::run(
            repo,
            &["tag", "--annotate", "--message", message, name, hash],
        )?,
        None => git::run(repo, &["tag", "--no-sign", name, hash])?,
    };
    Ok(())
}

pub fn delete_tag(repo: &Path, name: &str) -> Result<(), String> {
    git::run(repo, &["tag", "--delete", "--", name])?;
    Ok(())
}

pub fn create_patch(repo: &Path, hash: &str, destination: &str) -> Result<(), String> {
    git::reject_option(hash)?;
    if is_merge(repo, hash) {
        return Err("A merge commit can't be saved as a patch.".to_string());
    }
    let output = format!("--output={destination}");
    git::run(repo, &["format-patch", "-1", &output, hash])?;
    Ok(())
}
