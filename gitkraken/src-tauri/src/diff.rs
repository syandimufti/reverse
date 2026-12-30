use serde::Serialize;

use crate::git;

const MAX_LINES: usize = 5000;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LineKind {
    Context,
    Added,
    Removed,
    Note,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub kind: LineKind,
    pub old: Option<u32>,
    pub new: Option<u32>,
    pub text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hunk {
    pub header: String,
    pub old_start: u32,
    pub new_start: u32,
    pub lines: Vec<Line>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diff {
    pub binary: bool,
    pub truncated: bool,
    /// Identifies the exact patch, to detect that the file changed later.
    pub fingerprint: String,
    pub hunks: Vec<Hunk>,
}

fn hunk_start(header: &str) -> Option<(u32, u32)> {
    let mut ranges = header.strip_prefix("@@ -")?.split(" +");
    let old = ranges.next()?.split(',').next()?.parse().ok()?;
    let new = ranges.next()?.split([',', ' ']).next()?.parse().ok()?;
    Some((old, new))
}

pub fn parse(patch: &str) -> Diff {
    let mut diff = Diff {
        fingerprint: git::fingerprint(patch.as_bytes()),
        ..Diff::default()
    };
    let (mut old, mut new) = (0, 0);
    let mut in_hunk = false;
    let mut count = 0;

    for raw in patch.split_terminator('\n') {
        if let Some(start) = hunk_start(raw) {
            (old, new) = start;
            in_hunk = true;
            diff.hunks.push(Hunk {
                header: raw.to_string(),
                old_start: old,
                new_start: new,
                lines: Vec::new(),
            });
            continue;
        }
        if !in_hunk {
            diff.binary |= raw.starts_with("Binary files ");
            continue;
        }
        let (kind, old_number, new_number) = match raw.as_bytes().first() {
            Some(b' ') => (LineKind::Context, Some(old), Some(new)),
            Some(b'-') => (LineKind::Removed, Some(old), None),
            Some(b'+') => (LineKind::Added, None, Some(new)),
            Some(b'\\') => (LineKind::Note, None, None),
            _ => {
                in_hunk = false;
                continue;
            }
        };
        if count == MAX_LINES {
            diff.truncated = true;
            break;
        }
        count += 1;
        old += u32::from(old_number.is_some());
        new += u32::from(new_number.is_some());
        let hunk = diff.hunks.last_mut().expect("a hunk header came first");
        hunk.lines.push(Line {
            kind,
            old: old_number,
            new: new_number,
            text: raw[1..].to_string(),
        });
    }
    diff
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_lines_and_keeps_content_that_looks_like_headers() {
        let diff = parse(
            "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -3,3 +3,3 @@ fn x()\n keep\n--- old\n+++ new\n end\n\\ No newline at end of file\n",
        );
        let lines = &diff.hunks[0].lines;
        assert_eq!((lines[1].old, lines[1].new), (Some(4), None));
        assert_eq!(lines[1].text, "-- old");
        assert_eq!((lines[2].old, lines[2].new), (None, Some(4)));
        assert_eq!((lines[3].old, lines[3].new), (Some(5), Some(5)));
        assert_eq!(lines[4].kind, LineKind::Note);
    }

    #[test]
    fn truncates_huge_diffs() {
        let patch = format!("@@ -0,0 +1,6000 @@\n{}", "+x\n".repeat(6000));
        let diff = parse(&patch);
        assert!(diff.truncated);
        assert_eq!(diff.hunks[0].lines.len(), MAX_LINES);
    }
}
