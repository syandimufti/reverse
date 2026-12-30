use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::diff::{self, Diff};
use crate::git;
use crate::graph::{Layout, Row};
use crate::status::{self, FileChange, Status};
use crate::undo::Position;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub timestamp: i64,
    pub subject: String,
    pub graph: Row,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub name: String,
    pub hash: String,
    pub upstream: Option<String>,
    pub track: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ref {
    pub name: String,
    pub hash: String,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Operation {
    Merge { message: String },
    Rebase { branch: String },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repo {
    pub path: String,
    /// Absent when HEAD is detached.
    pub branch: Option<String>,
    /// Absent before the first commit.
    pub head: Option<String>,
    pub commits: Vec<Commit>,
    pub has_more: bool,
    pub branches: Vec<Branch>,
    pub remotes: Vec<String>,
    pub remote_branches: Vec<Ref>,
    pub tags: Vec<Ref>,
    pub stashes: Vec<Ref>,
    pub status: Status,
    /// Present while a merge or rebase waits to be finished.
    pub operation: Option<Operation>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitDetails {
    pub hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub message: String,
    pub files: Vec<FileChange>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum DiffSource {
    Commit { hash: String },
    Staged,
    Unstaged,
    Untracked,
}

fn split_hashes(field: &str) -> Vec<String> {
    field.split_whitespace().map(str::to_string).collect()
}

fn parse_timestamp(field: &str) -> Result<i64, String> {
    field
        .parse()
        .map_err(|_| format!("unexpected commit date from git: {field}"))
}

fn load_commits(repo: &Path, has_head: bool, limit: usize) -> Result<Vec<Commit>, String> {
    let count = format!("--max-count={limit}");
    let mut args = vec![
        "log",
        "-z",
        "--date-order",
        "--no-show-signature",
        "--format=%H%x1f%P%x1f%an%x1f%at%x1f%s",
        &count,
        "--branches",
        "--remotes",
        "--tags",
    ];
    if has_head {
        args.push("HEAD");
    }
    args.push("--");

    let mut layout = Layout::default();
    git::run(repo, &args)?
        .split_terminator('\0')
        .map(|record| {
            let fields: Vec<&str> = record.splitn(5, '\x1f').collect();
            let [hash, parents, author, timestamp, subject] = fields[..] else {
                return Err(format!("unexpected log record from git: {record}"));
            };
            let parents = split_hashes(parents);
            Ok(Commit {
                graph: layout.place(hash, &parents),
                hash: hash.to_string(),
                parents,
                author: author.to_string(),
                timestamp: parse_timestamp(timestamp)?,
                subject: subject.to_string(),
            })
        })
        .collect()
}

fn load_refs(repo: &Path, loaded: &mut Repo) -> Result<(), String> {
    let output = git::run(
        repo,
        &[
            "for-each-ref",
            "--format=%(refname)%1f%(objectname)%1f%(*objectname)%1f%(upstream:short)%1f%(upstream:track,nobracket)%1f%(symref)",
            "refs/heads",
            "refs/remotes",
            "refs/tags",
        ],
    )?;
    for line in output.lines() {
        let fields: Vec<&str> = line.split('\x1f').collect();
        let [refname, object, peeled, upstream, track, symref] = fields[..] else {
            return Err(format!("unexpected ref from git: {line}"));
        };
        if let Some(name) = refname.strip_prefix("refs/heads/") {
            loaded.branches.push(Branch {
                name: name.to_string(),
                hash: object.to_string(),
                upstream: (!upstream.is_empty()).then(|| upstream.to_string()),
                track: track.to_string(),
            });
        } else if let Some(name) = refname.strip_prefix("refs/tags/") {
            let hash = if peeled.is_empty() { object } else { peeled };
            loaded.tags.push(Ref {
                name: name.to_string(),
                hash: hash.to_string(),
            });
        } else if let Some(name) = refname.strip_prefix("refs/remotes/")
            && symref.is_empty()
        {
            loaded.remote_branches.push(Ref {
                name: name.to_string(),
                hash: object.to_string(),
            });
        }
    }
    Ok(())
}

pub fn load_stashes(repo: &Path) -> Result<Vec<Ref>, String> {
    let output = git::run(
        repo,
        &[
            "stash",
            "list",
            "-z",
            "--no-show-signature",
            "--format=%H%x1f%gs",
        ],
    )?;
    Ok(output
        .split_terminator('\0')
        .filter_map(|record| record.split_once('\x1f'))
        .map(|(hash, name)| Ref {
            name: name.to_string(),
            hash: hash.to_string(),
        })
        .collect())
}

fn load_operation(repo: &Path) -> Result<Option<Operation>, String> {
    for state in ["rebase-merge", "rebase-apply"] {
        let folder = git::run(repo, &["rev-parse", "--git-path", state])?;
        let head_name = repo.join(folder.trim_end()).join("head-name");
        if let Ok(name) = std::fs::read_to_string(head_name) {
            return Ok(Some(Operation::Rebase {
                branch: name.trim().trim_start_matches("refs/heads/").to_string(),
            }));
        }
    }
    if git::run(repo, &["rev-parse", "--verify", "--quiet", "MERGE_HEAD"]).is_err() {
        return Ok(None);
    }
    let file = git::run(repo, &["rev-parse", "--git-path", "MERGE_MSG"])?;
    let message = std::fs::read_to_string(repo.join(file.trim_end())).map_err(|e| e.to_string())?;
    let lines: Vec<&str> = message.lines().filter(|l| !l.starts_with('#')).collect();
    Ok(Some(Operation::Merge {
        message: lines.join("\n").trim().to_string(),
    }))
}

pub fn position(repo: &Path) -> Position {
    Position {
        branch: git::run(repo, &["symbolic-ref", "--quiet", "HEAD"])
            .ok()
            .map(|name| name.trim().trim_start_matches("refs/heads/").to_string()),
        head: git::run(repo, &["rev-parse", "--verify", "--quiet", "HEAD"])
            .ok()
            .map(|hash| hash.trim().to_string()),
    }
}

/// Finds the top folder of the repository that contains `path`.
pub fn find_root(path: &Path) -> Result<String, String> {
    let root = git::run(path, &["rev-parse", "--show-toplevel"])?;
    Ok(root.trim_end_matches(['\r', '\n']).to_string())
}

pub fn load(path: &Path, limit: usize) -> Result<Repo, String> {
    let root = find_root(path)?;
    let repo = Path::new(&root);

    let Position { branch, head } = position(repo);
    let mut commits = load_commits(repo, head.is_some(), limit + 1)?;
    let has_more = commits.len() > limit;
    commits.truncate(limit);

    let mut loaded = Repo {
        path: root.clone(),
        branch,
        head,
        commits,
        has_more,
        branches: Vec::new(),
        remotes: git::run(repo, &["remote"])?
            .lines()
            .map(str::to_string)
            .collect(),
        remote_branches: Vec::new(),
        tags: Vec::new(),
        stashes: load_stashes(repo)?,
        status: status::parse_status(&git::run(
            repo,
            &["status", "--porcelain=v2", "-z", "--untracked-files=all"],
        )?),
        operation: load_operation(repo)?,
    };
    load_refs(repo, &mut loaded)?;
    Ok(loaded)
}

pub fn commit_details(repo: &Path, hash: &str) -> Result<CommitDetails, String> {
    git::reject_option(hash)?;
    let info = git::run(
        repo,
        &[
            "show",
            "-s",
            "--no-show-signature",
            "--format=%P%x1f%an%x1f%ae%x1f%at%x1f%B",
            hash,
            "--",
        ],
    )?;
    let fields: Vec<&str> = info.splitn(5, '\x1f').collect();
    let [parents, author, email, timestamp, message] = fields[..] else {
        return Err(format!("unexpected commit from git: {info}"));
    };
    let files = git::run(
        repo,
        &[
            "show",
            "--format=",
            "--no-show-signature",
            "--diff-merges=first-parent",
            "--name-status",
            "-M",
            "-z",
            hash,
            "--",
        ],
    )?;
    Ok(CommitDetails {
        hash: hash.to_string(),
        parents: split_hashes(parents),
        author: author.to_string(),
        email: email.to_string(),
        timestamp: parse_timestamp(timestamp)?,
        message: message.trim_end().to_string(),
        files: status::parse_name_status(&files),
    })
}

pub fn raw_diff(
    repo: &Path,
    source: &DiffSource,
    path: &str,
    original_path: Option<&str>,
) -> Result<String, String> {
    let format = [
        "--patch",
        "--unified=3",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "-M",
    ];
    let mut args = match source {
        DiffSource::Commit { hash } => {
            git::reject_option(hash)?;
            vec![
                "show",
                "--format=",
                "--no-show-signature",
                "--diff-merges=first-parent",
                hash,
            ]
        }
        DiffSource::Staged => vec!["diff", "--cached"],
        DiffSource::Unstaged => vec!["diff"],
        DiffSource::Untracked => vec!["diff", "--no-index"],
    };
    args.extend(format);
    args.push("--");
    if let DiffSource::Untracked = source {
        args.extend(["/dev/null", path]);
        return git::run_no_index_diff(repo, &args);
    }
    args.extend(original_path);
    args.push(path);
    git::run(repo, &args)
}

pub fn file_diff(
    repo: &Path,
    source: &DiffSource,
    path: &str,
    original_path: Option<&str>,
) -> Result<Diff, String> {
    raw_diff(repo, source, path, original_path).map(|patch| diff::parse(&patch))
}

pub fn stage(repo: &Path, paths: &[String]) -> Result<(), String> {
    git::run_with_input(
        repo,
        &["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"],
        paths.join("\0").as_bytes(),
    )?;
    Ok(())
}

pub fn unstage(repo: &Path, paths: &[String]) -> Result<(), String> {
    git::run_with_input(
        repo,
        &[
            "reset",
            "-q",
            "--pathspec-from-file=-",
            "--pathspec-file-nul",
        ],
        paths.join("\0").as_bytes(),
    )?;
    Ok(())
}

pub fn commit(repo: &Path, message: &str) -> Result<(), String> {
    git::run_with_input(repo, &["commit", "-F", "-"], message.as_bytes())?;
    Ok(())
}

pub fn create_branch(repo: &Path, name: &str, start: Option<&str>) -> Result<(), String> {
    git::reject_option(name)?;
    let mut args = vec!["switch", "--no-track", "-c", name];
    if let Some(start) = start {
        git::reject_option(start)?;
        args.push(start);
    }
    git::run(repo, &args)?;
    Ok(())
}

pub fn switch_branch(repo: &Path, name: &str) -> Result<(), String> {
    git::reject_option(name)?;
    git::run(repo, &["switch", "--no-guess", name])?;
    Ok(())
}

pub fn track_branch(repo: &Path, remote_branch: &str) -> Result<(), String> {
    git::reject_option(remote_branch)?;
    git::run(repo, &["switch", "--track", remote_branch])?;
    Ok(())
}

pub fn merge(repo: &Path, name: &str) -> Result<(), String> {
    git::reject_option(name)?;
    git::run(repo, &["merge", "--no-edit", name])?;
    Ok(())
}

pub fn abort_merge(repo: &Path) -> Result<(), String> {
    git::run(repo, &["merge", "--abort"])?;
    Ok(())
}

pub fn fetch(repo: &Path) -> Result<(), String> {
    git::run(repo, &["fetch", "--all"])?;
    Ok(())
}

pub fn pull(repo: &Path) -> Result<(), String> {
    git::run(repo, &["pull", "--no-edit"])?;
    Ok(())
}

pub fn push(repo: &Path) -> Result<(), String> {
    if git::run(repo, &["rev-parse", "--verify", "--quiet", "@{upstream}"]).is_ok() {
        git::run(repo, &["push"])?;
        return Ok(());
    }
    let remotes = git::run(repo, &["remote"])?;
    let remotes: Vec<&str> = remotes.lines().collect();
    let remote = match remotes[..] {
        [] => return Err("This repository has no remote to push to.".to_string()),
        [only] => only,
        _ if remotes.contains(&"origin") => "origin",
        _ => {
            return Err(
                "Several remotes exist and none is 'origin'. Set an upstream with `git push -u` first."
                    .to_string(),
            );
        }
    };
    git::run(repo, &["push", "--set-upstream", remote, "HEAD"])?;
    Ok(())
}
