use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;

use crate::git;
use crate::repo::DiffSource;
use crate::status;

const MAX_TEXT_SIZE: usize = 2 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileText {
    /// Absent when the file is binary, not UTF-8 or very large.
    pub text: Option<String>,
    pub fingerprint: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub hash: String,
    pub author: String,
    pub timestamp: i64,
    pub subject: String,
    pub text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileVersion {
    pub hash: String,
    pub author: String,
    pub email: String,
    pub timestamp: i64,
    pub subject: String,
    pub file: status::FileChange,
}

// Only a regular file that git lists for this repository may be opened or written.
fn working_file(repo: &Path, path: &str) -> Result<PathBuf, String> {
    let listed = git::run(
        repo,
        &["ls-files", "--cached", "--others", "-z", "--", path],
    )?;
    let file = repo.join(path);
    let is_regular = std::fs::symlink_metadata(&file).is_ok_and(|m| m.is_file());
    let is_inside = match (file.canonicalize(), repo.canonicalize()) {
        (Ok(file), Ok(repo)) => file.starts_with(repo),
        _ => false,
    };
    if !listed.split('\0').any(|name| name == path) || !is_regular || !is_inside {
        return Err(format!("{path} is not a file in the working folder."));
    }
    Ok(file)
}

pub fn read(repo: &Path, source: &DiffSource, path: &str) -> Result<FileText, String> {
    let content = match source {
        DiffSource::Commit { hash } => {
            git::reject_option(hash)?;
            git::run_bytes(repo, &["cat-file", "blob", &format!("{hash}:{path}")])?
        }
        DiffSource::Staged => git::run_bytes(repo, &["cat-file", "blob", &format!(":{path}")])?,
        DiffSource::Unstaged | DiffSource::Untracked => {
            std::fs::read(working_file(repo, path)?).map_err(|e| e.to_string())?
        }
    };
    let fingerprint = git::fingerprint(&content);
    let text = String::from_utf8(content)
        .ok()
        .filter(|text| text.len() <= MAX_TEXT_SIZE && !text.contains('\0'));
    Ok(FileText { text, fingerprint })
}

pub fn save(repo: &Path, path: &str, fingerprint: &str, text: &str) -> Result<(), String> {
    let file = working_file(repo, path)?;
    let current = std::fs::read(&file).map_err(|e| e.to_string())?;
    if git::fingerprint(&current) != fingerprint {
        return Err(
            "The file changed on disk since you opened it, so it was not saved.".to_string(),
        );
    }
    let current = String::from_utf8(current).map_err(|_| "This file is not UTF-8 text.")?;
    let line_count = current.matches('\n').count();
    let crlf_count = current.matches("\r\n").count();
    let text = text.replace("\r\n", "\n");
    let text = match crlf_count {
        0 => text,
        count if count == line_count => text.replace('\n', "\r\n"),
        _ => return Err("This file mixes line endings. Edit it in another editor.".to_string()),
    };
    std::fs::write(file, text).map_err(|e| e.to_string())
}

pub fn blame(repo: &Path, hash: Option<&str>, path: &str) -> Result<Vec<BlameLine>, String> {
    let mut args = vec!["blame", "--porcelain"];
    if let Some(hash) = hash {
        git::reject_option(hash)?;
        args.push(hash);
    }
    args.extend(["--", path]);
    let output = git::run(repo, &args)?;
    let mut commits: HashMap<&str, BlameLine> = HashMap::new();
    let mut lines = Vec::new();
    let mut hash = "";
    for line in output.split_terminator('\n') {
        if let Some(text) = line.strip_prefix('\t') {
            let mut blamed = commits[hash].clone();
            blamed.text = text.to_string();
            lines.push(blamed);
            continue;
        }
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key.len() >= 40 && key.bytes().all(|b| b.is_ascii_hexdigit()) {
            hash = key;
            commits.entry(hash).or_insert_with(|| BlameLine {
                hash: hash.to_string(),
                author: String::new(),
                timestamp: 0,
                subject: String::new(),
                text: String::new(),
            });
            continue;
        }
        let Some(commit) = commits.get_mut(hash) else {
            continue;
        };
        match key {
            "author" => commit.author = value.to_string(),
            "author-time" => commit.timestamp = value.parse().map_err(|_| line.to_string())?,
            "summary" => commit.subject = value.to_string(),
            _ => {}
        }
    }
    Ok(lines)
}

pub fn history(repo: &Path, hash: Option<&str>, path: &str) -> Result<Vec<FileVersion>, String> {
    let start = hash.unwrap_or("HEAD");
    git::reject_option(start)?;
    let output = git::run(
        repo,
        &[
            "log",
            "--follow",
            "--no-show-signature",
            "--name-status",
            "-M",
            "-z",
            "--format=%x1e%H%x1f%an%x1f%ae%x1f%at%x1f%s%x1f",
            start,
            "--",
            path,
        ],
    )?;
    let mut versions = Vec::new();
    for record in output.split('\x1e').skip(1) {
        let fields: Vec<&str> = record.splitn(6, '\x1f').collect();
        let [hash, author, email, timestamp, subject, files] = fields[..] else {
            return Err(format!("unexpected log record from git: {record}"));
        };
        let changes = status::parse_name_status(files.trim_start_matches(['\0', '\n']));
        for file in changes.into_iter().take(1) {
            versions.push(FileVersion {
                hash: hash.to_string(),
                author: author.to_string(),
                email: email.to_string(),
                timestamp: timestamp.parse().map_err(|_| record.to_string())?,
                subject: subject.to_string(),
                file,
            });
        }
    }
    Ok(versions)
}

/// Lists every file that exists in the commit, changed or not.
pub fn list(repo: &Path, hash: &str) -> Result<Vec<String>, String> {
    git::reject_option(hash)?;
    let output = git::run(repo, &["ls-tree", "-r", "--name-only", "-z", hash])?;
    Ok(output.split_terminator('\0').map(str::to_string).collect())
}
