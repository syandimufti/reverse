use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub path: String,
    pub original_path: Option<String>,
    pub status: char,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub staged: Vec<FileChange>,
    pub unstaged: Vec<FileChange>,
    pub conflicted: Vec<FileChange>,
}

impl Status {
    fn add(&mut self, xy: &str, path: &str, original_path: Option<&str>) {
        let mut states = xy.chars();
        for list in [&mut self.staged, &mut self.unstaged] {
            match states.next() {
                None | Some('.') => {}
                Some(status) => list.push(FileChange {
                    path: path.to_string(),
                    original_path: original_path
                        .filter(|_| matches!(status, 'R' | 'C'))
                        .map(str::to_string),
                    status,
                }),
            }
        }
    }
}

/// Parses `git status --porcelain=v2 -z`.
pub fn parse_status(porcelain: &str) -> Status {
    let mut status = Status::default();
    let mut entries = porcelain.split_terminator('\0');
    while let Some(entry) = entries.next() {
        let Some((kind, rest)) = entry.split_once(' ') else {
            continue;
        };
        match kind {
            "1" => {
                let fields: Vec<&str> = rest.splitn(8, ' ').collect();
                status.add(fields[0], fields[7], None);
            }
            "2" => {
                let fields: Vec<&str> = rest.splitn(9, ' ').collect();
                status.add(fields[0], fields[8], entries.next());
            }
            "u" => status
                .conflicted
                .extend(rest.splitn(10, ' ').nth(9).map(|path| FileChange {
                    path: path.to_string(),
                    original_path: None,
                    status: 'U',
                })),
            "?" => status.unstaged.push(FileChange {
                path: rest.to_string(),
                original_path: None,
                status: '?',
            }),
            _ => {}
        }
    }
    status
}

/// Parses `--name-status -z` output.
pub fn parse_name_status(output: &str) -> Vec<FileChange> {
    let mut files = Vec::new();
    let mut fields = output.split_terminator('\0');
    while let Some(status) = fields.next().and_then(|field| field.trim().chars().next()) {
        let original_path = match status {
            'R' | 'C' => fields.next().map(str::to_string),
            _ => None,
        };
        files.extend(fields.next().map(|path| FileChange {
            path: path.to_string(),
            original_path,
            status,
        }));
    }
    files
}
