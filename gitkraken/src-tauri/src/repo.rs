use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::diff::{self, Diff};
use crate::git;
use crate::graph::{Layout, Row};
use crate::status::{self, FileChange, Status};
use crate::undo::Position;
use crate::worktree::{self, Worktree};

const PREVIEW_LENGTH: usize = 160;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub hash: String,
    pub parents: Vec<String>,
    pub author: String,
    pub timestamp: i64,
    pub email: String,
    pub subject: String,
    /// The start of the message body, on one line.
    pub preview: String,
    pub is_stash: bool,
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

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stash {
    pub name: String,
    pub hash: String,
    pub parents: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadOptions {
    pub limit: usize,
    /// Full names of the only refs to show. Shows everything when none of them exists.
    pub solo: Vec<String>,
    /// Full name of the ref that keeps the leftmost lane.
    pub pinned: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Operation {
    Merge {
        message: String,
        commit: String,
    },
    Rebase {
        branch: String,
        onto: String,
        /// Absent when the rebase did not stop at a commit.
        commit: Option<String>,
    },
    CherryPick {
        commit: String,
    },
    Revert {
        commit: String,
    },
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
    pub stashes: Vec<Stash>,
    pub worktrees: Vec<Worktree>,
    pub status: Status,
    /// Present while a merge, rebase, cherry-pick or revert waits to be finished.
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
    pub committer: String,
    pub committer_email: String,
    pub commit_timestamp: i64,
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

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffOptions {
    pub ignore_whitespace: bool,
    pub whole_file: bool,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PullMode {
    /// Follows the user's git configuration.
    Configured,
    FastForwardOnly,
    Rebase,
}

fn split_hashes(field: &str) -> Vec<String> {
    field.split_whitespace().map(str::to_string).collect()
}

fn parse_timestamp(field: &str) -> Result<i64, String> {
    field
        .parse()
        .map_err(|_| format!("unexpected commit date from git: {field}"))
}

fn preview(body: &str) -> String {
    let words: Vec<&str> = body.split_whitespace().take(PREVIEW_LENGTH).collect();
    words.join(" ").chars().take(PREVIEW_LENGTH).collect()
}

fn load_commits(repo: &Path, loaded: &mut Repo, options: &LoadOptions) -> Result<(), String> {
    let mut tips = HashMap::new();
    for branch in &loaded.branches {
        tips.insert(format!("refs/heads/{}", branch.name), branch.hash.as_str());
    }
    for branch in &loaded.remote_branches {
        tips.insert(
            format!("refs/remotes/{}", branch.name),
            branch.hash.as_str(),
        );
    }
    for tag in &loaded.tags {
        tips.insert(format!("refs/tags/{}", tag.name), tag.hash.as_str());
    }

    let count = format!("--max-count={}", options.limit + 1);
    let mut args = vec![
        "log",
        "-z",
        "--date-order",
        "--no-show-signature",
        "--format=%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%b",
        &count,
    ];
    let solo: Vec<&str> = options
        .solo
        .iter()
        .filter_map(|name| tips.get(name).copied())
        .collect();
    if solo.is_empty() {
        args.extend(["--branches", "--remotes", "--tags"]);
        args.extend(loaded.stashes.iter().map(|stash| stash.hash.as_str()));
        args.extend(loaded.head.as_deref());
    } else {
        args.extend(solo);
    }
    args.push("--");

    let stashes: HashSet<&str> = loaded.stashes.iter().map(|s| s.hash.as_str()).collect();
    // git keeps a stash's index and untracked files in extra parent commits.
    let helpers: HashSet<&str> = loaded
        .stashes
        .iter()
        .flat_map(|stash| stash.parents.iter().skip(1))
        .map(String::as_str)
        .collect();

    let mut layout = Layout::default();
    if let Some(hash) = options.pinned.as_ref().and_then(|name| tips.get(name)) {
        layout.pin(hash);
    }
    let output = git::run(repo, &args)?;
    let mut commits: Vec<Commit> = Vec::new();
    for (index, record) in output.split_terminator('\0').enumerate() {
        if index == options.limit {
            loaded.has_more = true;
            break;
        }
        let fields: Vec<&str> = record.splitn(7, '\x1f').collect();
        let [hash, parents, author, email, timestamp, subject, body] = fields[..] else {
            return Err(format!("unexpected log record from git: {record}"));
        };
        if helpers.contains(hash) {
            continue;
        }
        let is_stash = stashes.contains(hash);
        let mut parents = split_hashes(parents);
        if is_stash {
            parents.truncate(1);
        }
        let previous = commits.last_mut().map(|commit| &mut commit.graph);
        let graph = layout.place(hash, &parents, previous);
        commits.push(Commit {
            graph,
            hash: hash.to_string(),
            parents,
            author: author.to_string(),
            email: email.to_string(),
            timestamp: parse_timestamp(timestamp)?,
            subject: subject.to_string(),
            preview: preview(body),
            is_stash,
        });
    }
    loaded.commits = commits;
    Ok(())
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

pub fn load_stashes(repo: &Path) -> Result<Vec<Stash>, String> {
    let output = git::run(
        repo,
        &[
            "stash",
            "list",
            "-z",
            "--no-show-signature",
            "--format=%H%x1f%P%x1f%gs",
        ],
    )?;
    let mut stashes = Vec::new();
    for record in output.split_terminator('\0') {
        let fields: Vec<&str> = record.splitn(3, '\x1f').collect();
        let [hash, parents, name] = fields[..] else {
            return Err(format!("unexpected stash from git: {record}"));
        };
        stashes.push(Stash {
            name: name.to_string(),
            hash: hash.to_string(),
            parents: split_hashes(parents),
        });
    }
    Ok(stashes)
}

fn resolve(repo: &Path, name: &str) -> Option<String> {
    let hash = git::run(repo, &["rev-parse", "--verify", "--quiet", name]).ok()?;
    Some(hash.trim().to_string())
}

pub fn load_operation(repo: &Path) -> Result<Option<Operation>, String> {
    for state in ["rebase-merge", "rebase-apply"] {
        let folder = git::run(repo, &["rev-parse", "--git-path", state])?;
        let folder = repo.join(folder.trim_end());
        if let Ok(name) = std::fs::read_to_string(folder.join("head-name")) {
            let onto = std::fs::read_to_string(folder.join("onto")).map_err(|e| e.to_string())?;
            return Ok(Some(Operation::Rebase {
                branch: name.trim().trim_start_matches("refs/heads/").to_string(),
                onto: onto.trim().to_string(),
                commit: resolve(repo, "REBASE_HEAD"),
            }));
        }
    }
    if let Some(commit) = resolve(repo, "CHERRY_PICK_HEAD") {
        return Ok(Some(Operation::CherryPick { commit }));
    }
    if let Some(commit) = resolve(repo, "REVERT_HEAD") {
        return Ok(Some(Operation::Revert { commit }));
    }
    let Some(commit) = resolve(repo, "MERGE_HEAD") else {
        return Ok(None);
    };
    let file = git::run(repo, &["rev-parse", "--git-path", "MERGE_MSG"])?;
    let message = std::fs::read_to_string(repo.join(file.trim_end())).map_err(|e| e.to_string())?;
    let lines: Vec<&str> = message.lines().filter(|l| !l.starts_with('#')).collect();
    Ok(Some(Operation::Merge {
        message: lines.join("\n").trim().to_string(),
        commit,
    }))
}

pub fn position(repo: &Path) -> Position {
    Position {
        branch: git::run(repo, &["symbolic-ref", "--quiet", "HEAD"])
            .ok()
            .map(|name| name.trim().trim_start_matches("refs/heads/").to_string()),
        head: resolve(repo, "HEAD"),
    }
}

/// Finds the top folder of the repository that contains `path`.
pub fn find_root(path: &Path) -> Result<String, String> {
    let root = git::run(path, &["rev-parse", "--show-toplevel"])?;
    Ok(root.trim_end_matches(['\r', '\n']).to_string())
}

pub fn load(path: &Path, options: &LoadOptions) -> Result<Repo, String> {
    let root = find_root(path)?;
    let repo = Path::new(&root);
    let Position { branch, head } = position(repo);
    let mut loaded = Repo {
        path: root.clone(),
        branch,
        head,
        commits: Vec::new(),
        has_more: false,
        branches: Vec::new(),
        remotes: git::run(repo, &["remote"])?
            .lines()
            .map(str::to_string)
            .collect(),
        remote_branches: Vec::new(),
        tags: Vec::new(),
        stashes: load_stashes(repo)?,
        worktrees: worktree::list(repo)?,
        status: status::parse_status(&git::run(
            repo,
            &["status", "--porcelain=v2", "-z", "--untracked-files=all"],
        )?),
        operation: load_operation(repo)?,
    };
    load_refs(repo, &mut loaded)?;
    load_commits(repo, &mut loaded, options)?;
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
            "--format=%P%x1f%an%x1f%ae%x1f%at%x1f%cn%x1f%ce%x1f%ct%x1f%B",
            hash,
            "--",
        ],
    )?;
    let fields: Vec<&str> = info.splitn(8, '\x1f').collect();
    let [
        parents,
        author,
        email,
        timestamp,
        committer,
        committer_email,
        commit_timestamp,
        message,
    ] = fields[..]
    else {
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
        committer: committer.to_string(),
        committer_email: committer_email.to_string(),
        commit_timestamp: parse_timestamp(commit_timestamp)?,
        message: message.trim_end().to_string(),
        files: status::parse_name_status(&files),
    })
}

pub fn raw_diff(
    repo: &Path,
    source: &DiffSource,
    path: &str,
    original_path: Option<&str>,
    options: &DiffOptions,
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
    if options.whole_file {
        args.push("--unified=1000000");
    }
    if options.ignore_whitespace {
        args.push("--ignore-all-space");
    }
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
    options: &DiffOptions,
) -> Result<Diff, String> {
    raw_diff(repo, source, path, original_path, options).map(|patch| diff::parse(&patch))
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

/// Switches to a branch even when another worktree has it checked out.
pub fn share_branch(repo: &Path, name: &str) -> Result<(), String> {
    git::reject_option(name)?;
    git::run(
        repo,
        &["switch", "--no-guess", "--ignore-other-worktrees", name],
    )?;
    Ok(())
}

pub fn track_branch(repo: &Path, remote_branch: &str) -> Result<(), String> {
    git::reject_option(remote_branch)?;
    git::run(repo, &["switch", "--track", remote_branch])?;
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum SwitchTarget {
    /// `shared` allows a branch that another worktree has checked out.
    Branch {
        name: String,
        shared: bool,
    },
    RemoteBranch {
        name: String,
    },
    Commit {
        hash: String,
    },
}

/// Throws away uncommitted changes and overwrites the untracked files that are in the way.
pub fn force_switch(repo: &Path, target: &SwitchTarget) -> Result<(), String> {
    let mut args = vec!["switch", "--force"];
    let name = match target {
        SwitchTarget::Branch { name, shared } => {
            args.push("--no-guess");
            if *shared {
                args.push("--ignore-other-worktrees");
            }
            name
        }
        SwitchTarget::RemoteBranch { name } => {
            args.push("--track");
            name
        }
        SwitchTarget::Commit { hash } => {
            args.push("--detach");
            hash
        }
    };
    git::reject_option(name)?;
    args.push(name);
    git::run(repo, &args)?;
    Ok(())
}

pub fn merge(repo: &Path, name: &str) -> Result<(), String> {
    git::reject_option(name)?;
    git::run(repo, &["merge", "--no-edit", name])?;
    Ok(())
}

pub fn fast_forward(repo: &Path, name: &str) -> Result<(), String> {
    git::reject_option(name)?;
    git::run(repo, &["merge", "--ff-only", name])?;
    Ok(())
}

/// Splits `origin/feature/x` into the remote and its branch. Remote names may contain slashes.
pub fn split_remote_branch(repo: &Path, name: &str) -> Result<(String, String), String> {
    git::run(repo, &["remote"])?
        .lines()
        .filter_map(|remote| Some((remote, name.strip_prefix(remote)?.strip_prefix('/')?)))
        .max_by_key(|(remote, _)| remote.len())
        .map(|(remote, branch)| (remote.to_string(), branch.to_string()))
        .ok_or_else(|| format!("{name} does not belong to a remote."))
}

pub fn fetch(repo: &Path) -> Result<(), String> {
    git::run(repo, &["fetch", "--all"])?;
    Ok(())
}

pub fn pull(repo: &Path, mode: PullMode) -> Result<(), String> {
    let option = match mode {
        PullMode::Configured => "--no-edit",
        PullMode::FastForwardOnly => "--ff-only",
        PullMode::Rebase => "--rebase",
    };
    git::run(repo, &["pull", option])?;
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
