use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::{git, repo};

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Section {
    Text {
        text: String,
    },
    Conflict {
        current: String,
        base: Option<String>,
        incoming: String,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkedText {
    pub sections: Vec<Section>,
    pub current_label: String,
    pub incoming_label: String,
    pub fingerprint: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictedFile {
    /// False when that side deleted the file.
    pub in_current: bool,
    pub in_incoming: bool,
    /// Absent when the file cannot be edited as text.
    pub text: Option<MarkedText>,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Side {
    Current,
    Incoming,
}

fn marker<'a>(line: &'a str, symbols: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(symbols)?;
    (rest.is_empty() || rest.starts_with([' ', '\r', '\n'])).then(|| rest.trim())
}

enum Part {
    Outside,
    Current,
    Base,
    Incoming,
}

/// Returns nothing when the markers are nested or unfinished.
fn parse(content: &str) -> Option<MarkedText> {
    let mut parsed = MarkedText {
        sections: Vec::new(),
        current_label: String::new(),
        incoming_label: String::new(),
        fingerprint: git::fingerprint(content.as_bytes()),
    };
    let mut part = Part::Outside;
    let (mut text, mut current, mut base, mut incoming) =
        (String::new(), String::new(), None, String::new());

    for line in content.split_inclusive('\n') {
        match part {
            Part::Outside => {
                if let Some(label) = marker(line, "<<<<<<<") {
                    parsed.current_label = label.to_string();
                    parsed.sections.push(Section::Text {
                        text: std::mem::take(&mut text),
                    });
                    part = Part::Current;
                } else {
                    text.push_str(line);
                }
            }
            _ if marker(line, "<<<<<<<").is_some() => return None,
            Part::Current if marker(line, "|||||||").is_some() => {
                base = Some(String::new());
                part = Part::Base;
            }
            Part::Current | Part::Base if marker(line, "=======") == Some("") => {
                part = Part::Incoming;
            }
            Part::Current => current.push_str(line),
            Part::Base => base.get_or_insert_default().push_str(line),
            Part::Incoming => {
                if let Some(label) = marker(line, ">>>>>>>") {
                    parsed.incoming_label = label.to_string();
                    parsed.sections.push(Section::Conflict {
                        current: std::mem::take(&mut current),
                        base: base.take(),
                        incoming: std::mem::take(&mut incoming),
                    });
                    part = Part::Outside;
                } else {
                    incoming.push_str(line);
                }
            }
        }
    }
    if !matches!(part, Part::Outside) {
        return None;
    }
    parsed.sections.push(Section::Text { text });
    Some(parsed)
}

fn splice(sections: &[Section], resolutions: &[String], crlf: bool) -> Result<String, String> {
    let conflicts = sections
        .iter()
        .filter(|s| matches!(s, Section::Conflict { .. }))
        .count();
    if conflicts != resolutions.len() {
        return Err("Every conflict needs a resolution.".to_string());
    }
    let mut resolutions = resolutions.iter();
    let mut content = String::new();
    for section in sections {
        match section {
            Section::Text { text } => {
                if !text.is_empty() && !content.is_empty() && !content.ends_with('\n') {
                    content.push_str(if crlf { "\r\n" } else { "\n" });
                }
                content.push_str(text);
            }
            Section::Conflict { .. } => {
                let resolution = resolutions.next().expect("counted above");
                let resolution = resolution.replace("\r\n", "\n");
                content.push_str(&if crlf {
                    resolution.replace('\n', "\r\n")
                } else {
                    resolution
                });
            }
        }
    }
    Ok(content)
}

fn read_text(repo: &Path, path: &str) -> Option<String> {
    let content = String::from_utf8(std::fs::read(repo.join(path)).ok()?).ok()?;
    (!content.contains('\0')).then_some(content)
}

pub fn load(repo: &Path, path: &str) -> Result<ConflictedFile, String> {
    let entries = git::run(repo, &["ls-files", "--unmerged", "-z", "--", path])?;
    let mut file = ConflictedFile {
        in_current: false,
        in_incoming: false,
        text: None,
    };
    let mut regular = !entries.is_empty();
    for entry in entries.split_terminator('\0') {
        let fields: Vec<&str> = entry.splitn(3, [' ', '\t']).collect();
        regular &= fields[0].starts_with("100");
        match fields[2].chars().next() {
            Some('2') => file.in_current = true,
            Some('3') => file.in_incoming = true,
            _ => {}
        }
    }
    if entries.is_empty() {
        return Err(format!("{path} has no conflict."));
    }
    if regular && file.in_current && file.in_incoming {
        file.text = read_text(repo, path).and_then(|content| parse(&content));
    }
    Ok(file)
}

pub fn save(
    repo: &Path,
    path: &str,
    fingerprint: &str,
    resolutions: &[String],
) -> Result<(), String> {
    let text = load(repo, path)?
        .text
        .filter(|text| text.fingerprint == fingerprint)
        .ok_or(
            "The file changed since you opened it. Open it again to see the current conflicts.",
        )?;
    let file = repo.join(path);
    let content = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
    let crlf = content
        .split_inclusive('\n')
        .any(|line| marker(line, "<<<<<<<").is_some() && line.ends_with("\r\n"));
    let resolved = splice(&text.sections, resolutions, crlf)?;
    std::fs::write(&file, resolved).map_err(|e| e.to_string())?;
    repo::stage(repo, &[path.to_string()])
}

fn has_markers(repo: &Path, path: &str) -> bool {
    read_text(repo, path).is_some_and(|content| {
        content
            .split_inclusive('\n')
            .any(|line| marker(line, "<<<<<<<").is_some() || marker(line, ">>>>>>>").is_some())
    })
}

/// Stages the files that were fixed in another editor, and names the ones that were not.
pub fn mark_resolved(repo: &Path, paths: &[String]) -> Result<(), String> {
    let (unfinished, fixed): (Vec<String>, Vec<String>) = paths
        .iter()
        .cloned()
        .partition(|path| has_markers(repo, path));
    if !fixed.is_empty() {
        repo::stage(repo, &fixed)?;
    }
    if !unfinished.is_empty() {
        return Err(format!(
            "These files still contain conflict markers. Open them to resolve them first:\n{}",
            unfinished.join("\n")
        ));
    }
    Ok(())
}

pub fn take_side(repo: &Path, path: &str, side: Side) -> Result<(), String> {
    let file = load(repo, path)?;
    let (exists, option) = match side {
        Side::Current => (file.in_current, "--ours"),
        Side::Incoming => (file.in_incoming, "--theirs"),
    };
    if !exists {
        git::run(repo, &["rm", "--quiet", "--", path])?;
        return Ok(());
    }
    git::run(repo, &["checkout", option, "--", path])?;
    repo::stage(repo, &[path.to_string()])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_base_and_keeps_lookalike_lines() {
        let parsed = parse(
            "Title\n=======\n<<<<<<< HEAD\na\n||||||| base\nb\n=======\nc\n>>>>>>> topic\nend",
        )
        .unwrap();
        assert_eq!(
            parsed.sections,
            [
                Section::Text {
                    text: "Title\n=======\n".into()
                },
                Section::Conflict {
                    current: "a\n".into(),
                    base: Some("b\n".into()),
                    incoming: "c\n".into()
                },
                Section::Text { text: "end".into() },
            ]
        );
        assert_eq!(
            (
                parsed.current_label.as_str(),
                parsed.incoming_label.as_str()
            ),
            ("HEAD", "topic")
        );
    }

    #[test]
    fn unfinished_markers_are_not_editable() {
        assert!(parse("<<<<<<< HEAD\na\n=======\nb\n").is_none());
    }

    #[test]
    fn edited_text_without_a_final_newline_does_not_join_the_next_line() {
        let parsed = parse("<<<<<<< a\r\nx\r\n=======\r\ny\r\n>>>>>>> b\r\nend\r\n").unwrap();
        let spliced = splice(&parsed.sections, &["one\ntwo".to_string()], true).unwrap();
        assert_eq!(spliced, "one\r\ntwo\r\nend\r\n");
    }
}
