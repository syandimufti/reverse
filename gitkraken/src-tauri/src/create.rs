use std::path::{Component, Path, PathBuf};

use crate::git::{self, Stopper};

fn new_folder(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let mut parts = Path::new(name).components();
    let is_single_name = matches!(
        (parts.next(), parts.next()),
        (Some(Component::Normal(part)), None) if part == name
    );
    if !is_single_name {
        return Err(format!("'{name}' is not a valid folder name"));
    }
    let folder = parent.join(name);
    if folder.exists() {
        return Err(format!("{} already exists", folder.display()));
    }
    Ok(folder)
}

/// Returns the folder of the new repository. `on_progress` receives every line that git reports.
pub fn clone(
    url: &str,
    parent: &Path,
    name: &str,
    stopper: &Stopper,
    on_progress: impl FnMut(&str),
) -> Result<PathBuf, String> {
    let folder = new_folder(parent, name)?;
    let args = ["clone", "--progress", "--", url, name];
    git::run_with_progress(parent, &args, stopper, on_progress)?;
    Ok(folder)
}

pub fn init(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let folder = new_folder(parent, name)?;
    git::run(parent, &["init", "--quiet", "--", name])?;
    Ok(folder)
}
