use std::path::{Path, PathBuf};

const MAX_DEPTH: usize = 5;

/// Lists the repositories below `folder`. It does not look inside a repository for more of them.
pub fn find_repos(folder: &Path) -> Result<Vec<String>, String> {
    std::fs::read_dir(folder).map_err(|e| format!("Can't read {}: {e}", folder.display()))?;
    let mut repos = Vec::new();
    let mut pending: Vec<(PathBuf, usize)> = vec![(folder.to_path_buf(), 0)];
    while let Some((path, depth)) = pending.pop() {
        if path.join(".git").exists() {
            repos.push(path.to_string_lossy().into_owned());
            continue;
        }
        // Folders the user has no permission to read are left out of the search.
        let Ok(entries) = std::fs::read_dir(&path) else {
            continue;
        };
        if depth == MAX_DEPTH {
            continue;
        }
        for entry in entries.flatten() {
            let name = entry.file_name();
            let is_folder = entry.file_type().is_ok_and(|kind| kind.is_dir());
            if is_folder && name != "node_modules" && !name.to_string_lossy().starts_with('.') {
                pending.push((entry.path(), depth + 1));
            }
        }
    }
    repos.sort_by_key(|path| path.to_lowercase());
    Ok(repos)
}
