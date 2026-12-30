use cosmo_lib::create;

mod support;
use support::{Sandbox, git};

#[test]
fn clones_with_progress_and_leaves_nothing_behind_on_failure() {
    let source = Sandbox::new();
    source.commit("a.txt", "a\n");
    let folder = tempfile::tempdir().unwrap();
    let url = format!("file://{}", source.root.display());

    let mut lines = Vec::new();
    let clone = create::clone(&url, folder.path(), "copy", |line| {
        lines.push(line.to_string())
    })
    .unwrap();
    assert_eq!(clone, folder.path().join("copy"));
    assert_eq!(git(&clone, &["remote", "get-url", "origin"]), url);
    assert_eq!(
        Some(git(&clone, &["rev-parse", "HEAD"])),
        source.load().head
    );
    assert!(lines.iter().any(|line| line.contains("100%")), "{lines:?}");

    let missing = format!("{url}-missing");
    let error = create::clone(&missing, folder.path(), "broken", |_| {}).unwrap_err();
    assert!(error.contains("fatal:"), "{error}");
    assert!(!folder.path().join("broken").exists());
}

#[test]
fn creates_only_new_folders_inside_the_chosen_one() {
    let folder = tempfile::tempdir().unwrap();
    let created = create::init(folder.path(), "my app").unwrap();
    assert!(created.join(".git").is_dir());

    for name in ["my app", "", ".", "..", "../out", "a/b", "/tmp/out", "a/"] {
        create::init(folder.path(), name).unwrap_err();
    }
}
