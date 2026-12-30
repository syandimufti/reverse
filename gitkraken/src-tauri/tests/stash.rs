mod support;

use cosmo_lib::repo::{self, DiffOptions, DiffSource};
use cosmo_lib::{conflict, stash};
use support::Sandbox;

fn dirty_sandbox() -> Sandbox {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "base\n");
    sandbox.write("a.txt", "edited\n");
    sandbox.write("new [1].txt", "untracked\n");
    sandbox
}

fn exists(sandbox: &Sandbox, name: &str) -> bool {
    sandbox.root.join(name).exists()
}

#[test]
fn stash_with_untracked_files_round_trips() {
    let sandbox = dirty_sandbox();
    stash::save(&sandbox.root, "-later", true).unwrap();
    let loaded = sandbox.load();
    assert!(loaded.status.unstaged.is_empty() && !exists(&sandbox, "new [1].txt"));
    assert_eq!(loaded.stashes[0].name, "On main: -later");
    assert_eq!(loaded.commits.len(), 2);
    assert!(loaded.commits[0].is_stash && loaded.commits[0].parents.len() == 1);

    let details = repo::commit_details(&sandbox.root, &loaded.stashes[0].hash).unwrap();
    assert_eq!(details.files[0].path, "a.txt");
    let untracked = repo::commit_details(&sandbox.root, &details.parents[2]).unwrap();
    assert_eq!(untracked.files[0].path, "new [1].txt");
    let source = DiffSource::Commit {
        hash: untracked.hash,
    };
    let diff = repo::file_diff(
        &sandbox.root,
        &source,
        "new [1].txt",
        None,
        &DiffOptions::default(),
    )
    .unwrap();
    assert_eq!(diff.hunks[0].lines[0].text, "untracked");

    stash::pop(&sandbox.root, &loaded.stashes[0].hash).unwrap();
    let loaded = sandbox.load();
    assert!(loaded.stashes.is_empty() && exists(&sandbox, "new [1].txt"));
    assert_eq!(loaded.status.unstaged.len(), 2);
}

#[test]
fn stash_can_leave_untracked_files_and_reports_when_nothing_was_stashed() {
    let sandbox = dirty_sandbox();
    stash::save(&sandbox.root, "", false).unwrap();
    assert!(exists(&sandbox, "new [1].txt"));
    stash::save(&sandbox.root, "", false).unwrap_err();
    assert_eq!(sandbox.load().stashes.len(), 1);
}

#[test]
fn actions_follow_the_hash_when_positions_shift() {
    let sandbox = dirty_sandbox();
    stash::save(&sandbox.root, "first", true).unwrap();
    let first = sandbox.load().stashes[0].hash.clone();
    sandbox.write("a.txt", "second edit\n");
    stash::save(&sandbox.root, "second", true).unwrap();

    stash::apply(&sandbox.root, &first).unwrap();
    assert!(exists(&sandbox, "new [1].txt"));
    assert_eq!(sandbox.load().stashes.len(), 2);

    stash::delete(&sandbox.root, &first).unwrap();
    let left = sandbox.load().stashes;
    assert_eq!(left.len(), 1);
    assert_eq!(left[0].name, "On main: second");
    stash::delete(&sandbox.root, &first).unwrap_err();
    assert_eq!(sandbox.load().stashes.len(), 1);
}

#[test]
fn conflicting_pop_keeps_the_stash_and_needs_real_resolution() {
    let sandbox = dirty_sandbox();
    stash::save(&sandbox.root, "later", false).unwrap();
    sandbox.commit("a.txt", "committed\n");
    let hash = sandbox.load().stashes[0].hash.clone();
    stash::pop(&sandbox.root, &hash).unwrap_err();

    let loaded = sandbox.load();
    assert_eq!(loaded.stashes.len(), 1);
    assert_eq!(loaded.status.conflicted[0].path, "a.txt");
    assert!(loaded.operation.is_none());

    sandbox.write("new.txt", "fixed\n");
    let paths = ["a.txt".to_string(), "new.txt".to_string()];
    let error = conflict::mark_resolved(&sandbox.root, &paths).unwrap_err();
    assert!(error.ends_with("a.txt"), "{error}");
    let status = sandbox.load().status;
    assert_eq!(status.conflicted.len(), 1);
    assert_eq!(status.staged[0].path, "new.txt");
    sandbox.write("a.txt", "both\n=======\n");
    conflict::mark_resolved(&sandbox.root, &["a.txt".to_string()]).unwrap();
    assert!(sandbox.load().status.conflicted.is_empty());
}
