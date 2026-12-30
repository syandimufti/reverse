use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::git;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlannedCommit {
    pub hash: String,
    pub author: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RebasePlan {
    /// Oldest first, the order in which git applies them.
    pub commits: Vec<PlannedCommit>,
    pub published: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum RebaseRange {
    /// The commits from `hash` up to HEAD.
    From { hash: String },
    /// The commits that `name` does not have.
    Onto { name: String },
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Pick,
    Squash,
    Fixup,
    Drop,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RebaseStep {
    pub hash: String,
    pub action: Action,
    pub message: String,
}

fn parent_of(repo: &Path, hash: &str) -> Option<String> {
    let parent = format!("{hash}^");
    git::run(repo, &["rev-parse", "--verify", "--quiet", &parent])
        .ok()
        .map(|_| parent)
}

impl RebaseRange {
    fn base(&self, repo: &Path) -> Result<Option<String>, String> {
        match self {
            RebaseRange::From { hash } => {
                git::reject_option(hash)?;
                if git::run(repo, &["merge-base", "--is-ancestor", hash, "HEAD"]).is_err() {
                    return Err("This commit is not part of the current branch.".to_string());
                }
                Ok(parent_of(repo, hash))
            }
            RebaseRange::Onto { name } => {
                git::reject_option(name)?;
                Ok(Some(name.clone()))
            }
        }
    }
}

pub fn plan(repo: &Path, range: &RebaseRange) -> Result<RebasePlan, String> {
    let range = match range.base(repo)? {
        Some(base) => format!("{base}..HEAD"),
        None => "HEAD".to_string(),
    };
    let log = git::run(
        repo,
        &[
            "log",
            "-z",
            "--reverse",
            "--topo-order",
            "--no-show-signature",
            "--format=%H%x1f%P%x1f%an%x1f%B",
            &range,
            "--",
        ],
    )?;
    let mut commits = Vec::new();
    for record in log.split_terminator('\0') {
        let fields: Vec<&str> = record.splitn(4, '\x1f').collect();
        let [hash, parents, author, message] = fields[..] else {
            return Err(format!("unexpected log record from git: {record}"));
        };
        if parents.contains(' ') {
            return Err(
                "There is a merge commit in this range. Pick a commit after the merge.".to_string(),
            );
        }
        commits.push(PlannedCommit {
            hash: hash.to_string(),
            author: author.to_string(),
            message: message.trim_end().to_string(),
        });
    }
    let Some(oldest) = commits.first() else {
        return Err("There are no commits to rebase.".to_string());
    };
    let remote_refs = git::run(
        repo,
        &[
            "for-each-ref",
            "--count=1",
            "--contains",
            &oldest.hash,
            "refs/remotes",
        ],
    )?;
    Ok(RebasePlan {
        commits,
        published: !remote_refs.is_empty(),
    })
}

fn quote(path: &Path) -> String {
    format!("'{}'", path.display().to_string().replace('\'', r"'\''"))
}

struct Todo<'a> {
    folder: &'a Path,
    lines: Vec<String>,
    message: String,
    message_changed: bool,
}

impl Todo<'_> {
    // The message is set by an amend, because git's own reword and squash open an editor.
    fn finish_group(&mut self) -> Result<(), String> {
        if !std::mem::take(&mut self.message_changed) {
            return Ok(());
        }
        let file = self.folder.join(format!("message-{}", self.lines.len()));
        std::fs::write(&file, &self.message).map_err(|e| e.to_string())?;
        self.lines.push(format!(
            "exec git commit --amend --allow-empty --quiet -F {}",
            quote(&file)
        ));
        Ok(())
    }
}

pub fn start(repo: &Path, range: &RebaseRange, steps: &[RebaseStep]) -> Result<(), String> {
    let planned = plan(repo, range)?.commits;
    let mut expected: Vec<&str> = planned.iter().map(|c| c.hash.as_str()).collect();
    let mut given: Vec<&str> = steps.iter().map(|s| s.hash.as_str()).collect();
    expected.sort();
    given.sort();
    if expected != given {
        return Err("The branch changed since you opened the rebase. Start again.".to_string());
    }
    match steps.iter().find(|s| s.action != Action::Drop) {
        None => return Err("At least one commit has to stay.".to_string()),
        Some(first) if first.action != Action::Pick => {
            return Err("The first commit has nothing before it to be combined with.".to_string());
        }
        Some(_) => {}
    }

    let git_dir = git::run(repo, &["rev-parse", "--absolute-git-dir"])?;
    let folder = Path::new(git_dir.trim_end()).join("gitgraph-rebase");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;

    let mut todo = Todo {
        folder: &folder,
        lines: Vec::new(),
        message: String::new(),
        message_changed: false,
    };
    for step in steps {
        match step.action {
            Action::Pick => {
                todo.finish_group()?;
                todo.lines.push(format!("pick {}", step.hash));
                todo.message = step.message.clone();
                todo.message_changed = planned
                    .iter()
                    .any(|c| c.hash == step.hash && c.message != step.message);
            }
            Action::Squash => {
                todo.lines.push(format!("fixup {}", step.hash));
                todo.message.push_str("\n\n");
                todo.message.push_str(&step.message);
                todo.message_changed = true;
            }
            Action::Fixup => todo.lines.push(format!("fixup {}", step.hash)),
            Action::Drop => todo.lines.push(format!("drop {}", step.hash)),
        }
    }
    todo.finish_group()?;

    let file = folder.join("todo");
    std::fs::write(&file, todo.lines.join("\n") + "\n").map_err(|e| e.to_string())?;
    let editor = format!("sequence.editor=cp {}", quote(&file));
    let base = range.base(repo)?.unwrap_or("--root".to_string());
    git::run(repo, &["-c", &editor, "rebase", "--interactive", &base])?;
    Ok(())
}

pub fn onto(repo: &Path, name: &str) -> Result<(), String> {
    git::reject_option(name)?;
    git::run(repo, &["rebase", name])?;
    Ok(())
}
