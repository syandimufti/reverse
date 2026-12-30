use std::path::Path;

use serde::Deserialize;

use crate::diff::{self, Diff, LineKind};
use crate::git;
use crate::repo::{self, DiffOptions, DiffSource};

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct LineRef {
    pub hunk: usize,
    pub line: usize,
}

struct PatchLine<'a> {
    sign: char,
    text: &'a str,
    ends_file: bool,
}

// A line can only lack its newline while nothing follows it in the patched file.
fn settle_missing_newlines(lines: Vec<PatchLine>) -> Vec<PatchLine> {
    let last_kept = lines.iter().rposition(|l| l.sign != '-');
    let mut settled = Vec::new();
    for (index, line) in lines.into_iter().enumerate() {
        let followed = last_kept.is_some_and(|last| index < last);
        match line {
            PatchLine {
                sign: ' ',
                text,
                ends_file: true,
            } if followed => {
                settled.push(PatchLine {
                    sign: '-',
                    text,
                    ends_file: true,
                });
                settled.push(PatchLine {
                    sign: '+',
                    text,
                    ends_file: false,
                });
            }
            PatchLine {
                sign: '+',
                text,
                ends_file: true,
            } if followed => settled.push(PatchLine {
                sign: '+',
                text,
                ends_file: false,
            }),
            line => settled.push(line),
        }
    }
    settled
}

fn count(lines: &[PatchLine], skipped: char) -> usize {
    lines.iter().filter(|l| l.sign != skipped).count()
}

/// Builds the hunks that apply only the selected lines to the index.
/// With `undo`, the diff's new side is the index, and the selected lines are taken back out of it.
fn partial_hunks(diff: &Diff, selection: &[LineRef], undo: bool) -> String {
    let (index_only, other_only) = if undo {
        (LineKind::Added, LineKind::Removed)
    } else {
        (LineKind::Removed, LineKind::Added)
    };
    let mut patch = String::new();
    let mut shift = 0;
    for (hunk_index, hunk) in diff.hunks.iter().enumerate() {
        let mut lines: Vec<PatchLine> = Vec::new();
        let mut changed = false;
        let mut previous_kept = false;
        for (line_index, line) in hunk.lines.iter().enumerate() {
            let selected = selection.contains(&LineRef {
                hunk: hunk_index,
                line: line_index,
            });
            if line.kind == LineKind::Note {
                if previous_kept && let Some(previous) = lines.last_mut() {
                    previous.ends_file = true;
                }
                continue;
            }
            previous_kept = line.kind != other_only || selected;
            if !previous_kept {
                continue;
            }
            let sign = match selected {
                true if line.kind == index_only => '-',
                true if line.kind == other_only => '+',
                _ => ' ',
            };
            changed |= sign != ' ';
            lines.push(PatchLine {
                sign,
                text: &line.text,
                ends_file: false,
            });
        }
        if !changed {
            continue;
        }
        let lines = settle_missing_newlines(lines);
        let (before, after) = (count(&lines, '+'), count(&lines, '-'));
        let start = if undo { hunk.new_start } else { hunk.old_start } as isize;
        let first = if before == 0 { start + 1 } else { start };
        let after_start = first + shift - isize::from(after == 0);
        patch.push_str(&format!("@@ -{start},{before} +{after_start},{after} @@\n"));
        for line in &lines {
            patch.push(line.sign);
            patch.push_str(line.text);
            patch.push('\n');
            if line.ends_file {
                patch.push_str("\\ No newline at end of file\n");
            }
        }
        shift += after as isize - before as isize;
    }
    patch
}

pub fn apply_lines(
    repo: &Path,
    source: &DiffSource,
    path: &str,
    fingerprint: &str,
    selection: &[LineRef],
) -> Result<(), String> {
    let undo = match source {
        DiffSource::Staged => true,
        DiffSource::Unstaged | DiffSource::Untracked => false,
        DiffSource::Commit { .. } => return Err("A commit's lines cannot be staged.".to_string()),
    };
    let raw = repo::raw_diff(repo, source, path, None, &DiffOptions::default())?;
    let diff = diff::parse(&raw);
    if diff.fingerprint != fingerprint {
        return Err("The file changed since you opened it. Select the lines again.".to_string());
    }
    let header: Vec<&str> = raw.lines().take_while(|l| !l.starts_with("@@ ")).collect();
    let new_name = header.iter().find(|l| l.starts_with("+++ "));
    let (Some(new_name), false) = (new_name, diff.truncated || raw.contains('\u{FFFD}')) else {
        return Err("This file can only be staged as a whole.".to_string());
    };
    if new_name.ends_with("/dev/null") {
        return Err("A deleted file can only be staged as a whole.".to_string());
    }

    let is_new = header.contains(&"--- /dev/null");
    let changes = diff
        .hunks
        .iter()
        .flat_map(|h| &h.lines)
        .filter(|l| matches!(l.kind, LineKind::Added | LineKind::Removed))
        .count();
    if undo && is_new && selection.len() == changes {
        return repo::unstage(repo, &[path.to_string()]);
    }

    let mut patch = if is_new && !undo {
        header.join("\n")
    } else {
        let old_name = new_name.replacen("+++ ", "--- ", 1).replacen("b/", "a/", 1);
        format!("{}\n{old_name}\n{new_name}", header[0])
    };
    patch.push('\n');
    patch.push_str(&partial_hunks(&diff, selection, undo));
    git::run_with_input(
        repo,
        &["apply", "--cached", "--whitespace=nowarn", "-"],
        patch.as_bytes(),
    )?;
    Ok(())
}

/// Takes one hunk of a commit back out of the file in the working folder.
pub fn revert_hunk(
    repo: &Path,
    hash: &str,
    path: &str,
    fingerprint: &str,
    hunk: usize,
) -> Result<(), String> {
    let source = DiffSource::Commit {
        hash: hash.to_string(),
    };
    let raw = repo::raw_diff(repo, &source, path, None, &DiffOptions::default())?;
    let diff = diff::parse(&raw);
    if diff.fingerprint != fingerprint || diff.truncated || raw.contains('\u{FFFD}') {
        return Err("This hunk can't be reverted on its own.".to_string());
    }
    let header: Vec<&str> = raw.lines().take_while(|l| !l.starts_with("@@ ")).collect();
    if !header
        .iter()
        .any(|l| l.starts_with("--- a/") || l.starts_with("--- \"a/"))
        || header.contains(&"+++ /dev/null")
    {
        return Err("Only changes to an existing file can be reverted by hunk.".to_string());
    }
    let lines = diff.hunks.get(hunk).map_or(0, |h| h.lines.len());
    let selection: Vec<LineRef> = (0..lines).map(|line| LineRef { hunk, line }).collect();
    let names: Vec<&str> = header
        .into_iter()
        .filter(|l| {
            ["diff ", "--- ", "+++ "]
                .iter()
                .any(|start| l.starts_with(start))
        })
        .collect();
    let patch = format!(
        "{}\n{}",
        names.join("\n"),
        partial_hunks(&diff, &selection, true)
    );
    git::run_with_input(
        repo,
        &["apply", "--whitespace=nowarn", "-"],
        patch.as_bytes(),
    )?;
    Ok(())
}
