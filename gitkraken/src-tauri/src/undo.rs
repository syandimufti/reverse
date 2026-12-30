use std::path::Path;

use serde::Deserialize;

use crate::{git, repo};

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum UndoKind {
    /// Keeps the commit's changes staged.
    Commit,
    /// Moves the branch back after a merge, pull or rebase.
    Move,
    Switch,
    CreateBranch,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Position {
    pub branch: Option<String>,
    pub head: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UndoStep {
    pub kind: UndoKind,
    pub before: Position,
    pub after: Position,
}

fn switch_back(repo: &Path, before: &Position) -> Result<(), String> {
    match (&before.branch, &before.head) {
        (Some(branch), _) => repo::switch_branch(repo, branch),
        (None, Some(head)) => git::run(repo, &["switch", "--detach", head]).map(drop),
        (None, None) => Err("There is no earlier position to go back to.".to_string()),
    }
}

pub fn undo(repo: &Path, step: &UndoStep) -> Result<(), String> {
    for hash in [&step.before.head, &step.after.head].into_iter().flatten() {
        git::reject_option(hash)?;
    }
    if repo::position(repo) != step.after {
        return Err("The repository changed since that action, so it can't be undone.".to_string());
    }
    match (step.kind, &step.before.head, &step.after.head) {
        (UndoKind::Commit, before, Some(after)) => {
            let remote_refs = git::run(
                repo,
                &[
                    "for-each-ref",
                    "--count=1",
                    "--contains",
                    after,
                    "refs/remotes",
                ],
            )?;
            if !remote_refs.is_empty() {
                return Err(
                    "This commit is already on a remote, so it can't be undone.".to_string()
                );
            }
            match before {
                Some(before) => git::run(repo, &["reset", "--soft", before])?,
                None => git::run(repo, &["update-ref", "-d", "HEAD", after])?,
            };
        }
        (UndoKind::Move, Some(before), _) => {
            git::run(repo, &["reset", "--keep", before])?;
        }
        (UndoKind::Switch, ..) => switch_back(repo, &step.before)?,
        (UndoKind::CreateBranch, ..) => {
            let created = step.after.branch.as_ref().ok_or("No branch was created.")?;
            switch_back(repo, &step.before)?;
            git::run(repo, &["branch", "-D", "--", created])?;
        }
        _ => return Err("There is no earlier position to go back to.".to_string()),
    }
    Ok(())
}
