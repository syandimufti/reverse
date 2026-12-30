use std::path::{Path, PathBuf};
use std::process::Command;

use gitgraph_lib::repo::{self, LoadOptions};
use tempfile::TempDir;

pub struct Sandbox {
    _dir: TempDir,
    pub root: PathBuf,
}

pub fn git(repo: &Path, args: &[&str]) -> String {
    let output = Command::new("git")
        .arg("-C")
        .arg(repo)
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap().trim().to_string()
}

pub fn configure(repo: &Path) {
    for (key, value) in [
        ("user.name", "Test"),
        ("user.email", "test@example.com"),
        ("commit.gpgsign", "false"),
        ("core.hooksPath", "/dev/null"),
        ("pull.rebase", "false"),
    ] {
        git(repo, &["config", key, value]);
    }
}

impl Sandbox {
    pub fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        git(&root, &["init", "-q", "-b", "main"]);
        configure(&root);
        Sandbox { _dir: dir, root }
    }

    pub fn write(&self, name: &str, content: &str) {
        std::fs::write(self.root.join(name), content).unwrap();
    }

    pub fn commit(&self, name: &str, content: &str) {
        self.write(name, content);
        repo::stage(&self.root, &[name.to_string()]).unwrap();
        repo::commit(&self.root, &format!("add {name}")).unwrap();
    }

    pub fn load_with(&self, limit: usize, solo: &[&str], pinned: Option<&str>) -> repo::Repo {
        let options = LoadOptions {
            limit,
            solo: solo.iter().map(|name| name.to_string()).collect(),
            pinned: pinned.map(str::to_string),
        };
        repo::load(&self.root, &options).unwrap()
    }

    pub fn load(&self) -> repo::Repo {
        self.load_with(100, &[], None)
    }
}
