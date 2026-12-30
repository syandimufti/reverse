mod support;

use cosmo_lib::diff::LineKind;
use cosmo_lib::operation;
use cosmo_lib::repo::{self, DiffOptions, DiffSource, Operation, PullMode, SwitchTarget};
use cosmo_lib::web;
use support::{Sandbox, configure, git};

#[test]
fn repository_without_commits_can_stage_unstage_and_commit() {
    let sandbox = Sandbox::new();
    sandbox.write("a.txt", "one\n");
    let paths = ["a.txt".to_string()];

    let loaded = sandbox.load();
    assert_eq!(loaded.branch.as_deref(), Some("main"));
    assert!(loaded.head.is_none() && loaded.commits.is_empty());
    assert_eq!(loaded.status.unstaged[0].status, '?');

    repo::stage(&sandbox.root, &paths).unwrap();
    assert_eq!(sandbox.load().status.staged[0].status, 'A');
    repo::unstage(&sandbox.root, &paths).unwrap();
    assert!(sandbox.load().status.staged.is_empty());

    repo::stage(&sandbox.root, &paths).unwrap();
    repo::commit(&sandbox.root, "first\n\n#12 body").unwrap();
    let head = sandbox.load().head.unwrap();
    let details = repo::commit_details(&sandbox.root, &head).unwrap();
    assert_eq!(details.message, "first\n\n#12 body");
    assert_eq!(
        (details.files[0].path.as_str(), details.files[0].status),
        ("a.txt", 'A')
    );
}

#[test]
fn paths_with_spaces_globs_and_unicode_are_taken_literally() {
    let sandbox = Sandbox::new();
    sandbox.commit("base", "x");
    for name in ["a b.txt", "*.txt", "é.txt"] {
        sandbox.write(name, "x\n");
    }
    repo::stage(&sandbox.root, &["*.txt".to_string()]).unwrap();
    let status = sandbox.load().status;
    assert_eq!(status.staged.len(), 1);
    assert_eq!(status.staged[0].path, "*.txt");
    let mut left: Vec<&str> = status.unstaged.iter().map(|f| f.path.as_str()).collect();
    left.sort();
    assert_eq!(left, ["a b.txt", "é.txt"]);
}

#[test]
fn rename_is_one_change_and_unstages_as_a_pair() {
    let sandbox = Sandbox::new();
    sandbox.commit("old name.txt", "1\n2\n3\n4\n5\n");
    std::fs::rename(
        sandbox.root.join("old name.txt"),
        sandbox.root.join("new.txt"),
    )
    .unwrap();
    let paths = ["old name.txt".to_string(), "new.txt".to_string()];
    repo::stage(&sandbox.root, &paths).unwrap();

    let status = sandbox.load().status;
    assert_eq!(status.staged.len(), 1);
    assert_eq!(status.staged[0].path, "new.txt");
    assert_eq!(
        status.staged[0].original_path.as_deref(),
        Some("old name.txt")
    );

    repo::unstage(&sandbox.root, &paths).unwrap();
    assert!(sandbox.load().status.staged.is_empty());

    repo::stage(&sandbox.root, &paths).unwrap();
    repo::commit(&sandbox.root, "rename").unwrap();
    let details = repo::commit_details(&sandbox.root, "HEAD").unwrap();
    assert_eq!(
        details.files[0].original_path.as_deref(),
        Some("old name.txt")
    );
}

#[test]
fn diffs_every_source() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "one\n");
    sandbox.write("a.txt", "two\n");
    repo::stage(&sandbox.root, &["a.txt".to_string()]).unwrap();
    sandbox.write("a.txt", "three\n");
    sandbox.write("new.txt", "fresh\n");
    std::fs::write(sandbox.root.join("raw.bin"), [0u8, 1, 2, 0]).unwrap();

    let hash = sandbox.load().head.unwrap();
    for (source, path, expected) in [
        (DiffSource::Commit { hash }, "a.txt", "one"),
        (DiffSource::Staged, "a.txt", "two"),
        (DiffSource::Unstaged, "a.txt", "three"),
        (DiffSource::Untracked, "new.txt", "fresh"),
    ] {
        let diff =
            repo::file_diff(&sandbox.root, &source, path, None, &DiffOptions::default()).unwrap();
        let added = diff.hunks[0]
            .lines
            .iter()
            .find(|l| l.kind == LineKind::Added)
            .unwrap();
        assert_eq!(added.text, expected);
    }
    let binary = repo::file_diff(
        &sandbox.root,
        &DiffSource::Untracked,
        "raw.bin",
        None,
        &DiffOptions::default(),
    )
    .unwrap();
    assert!(binary.binary);
}

#[test]
fn branches_merge_and_show_two_lanes() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.commit("b.txt", "b\n");
    repo::switch_branch(&sandbox.root, "main").unwrap();
    sandbox.commit("c.txt", "c\n");
    repo::merge(&sandbox.root, "topic").unwrap();

    let loaded = sandbox.load();
    assert_eq!(loaded.commits.len(), 4);
    assert_eq!(loaded.commits[0].parents.len(), 2);
    assert_eq!(loaded.commits[0].graph.edges.len(), 2);
    let details = repo::commit_details(&sandbox.root, loaded.head.as_ref().unwrap()).unwrap();
    assert_eq!(details.files.len(), 1);
    assert_eq!(details.files[0].path, "b.txt");

    let first_page = sandbox.load_with(2, &[], None);
    assert!(first_page.has_more);
    assert_eq!(first_page.commits.len(), 2);
}

#[test]
fn conflicted_merge_is_reported_and_can_be_aborted_or_finished() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "base\n");
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.commit("a.txt", "topic\n");
    let topic = sandbox.load().head.unwrap();
    repo::switch_branch(&sandbox.root, "main").unwrap();
    sandbox.commit("a.txt", "main\n");

    let error = repo::merge(&sandbox.root, "topic").unwrap_err();
    assert!(error.contains("CONFLICT"), "{error}");
    let loaded = sandbox.load();
    assert_eq!(loaded.status.conflicted[0].path, "a.txt");
    assert_eq!(
        loaded.operation,
        Some(Operation::Merge {
            message: "Merge branch 'topic'".to_string(),
            commit: topic
        })
    );

    operation::abort(&sandbox.root).unwrap();
    assert!(sandbox.load().operation.is_none());

    repo::merge(&sandbox.root, "topic").unwrap_err();
    sandbox.commit("a.txt", "both\n");
    assert_eq!(sandbox.load().commits[0].parents.len(), 2);
}

#[test]
fn lists_tags_stashes_and_detached_head() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    git(&sandbox.root, &["tag", "-a", "v1", "-m", "release"]);
    sandbox.write("a.txt", "changed\n");
    git(&sandbox.root, &["stash", "push", "-m", "later"]);
    git(&sandbox.root, &["switch", "-q", "--detach"]);

    let loaded = sandbox.load();
    assert!(loaded.branch.is_none());
    assert_eq!(Some(&loaded.tags[0].hash), loaded.head.as_ref());
    assert_eq!(loaded.stashes[0].name, "On main: later");
    assert_eq!(loaded.commits.len(), 2);
    let stash = repo::commit_details(&sandbox.root, &loaded.stashes[0].hash).unwrap();
    assert_eq!(stash.files[0].path, "a.txt");
}

#[test]
fn push_fetch_and_pull_against_a_local_remote() {
    let remote = tempfile::tempdir().unwrap();
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    let url = remote.path().to_str().unwrap();

    let mine = Sandbox::new();
    mine.commit("a.txt", "a\n");
    assert!(repo::push(&mine.root).unwrap_err().contains("no remote"));
    git(&mine.root, &["remote", "add", "origin", url]);
    repo::push(&mine.root).unwrap();
    assert_eq!(
        mine.load().branches[0].upstream.as_deref(),
        Some("origin/main")
    );

    let parent = tempfile::tempdir().unwrap();
    git(parent.path(), &["clone", "-q", url, "theirs"]);
    let theirs = parent.path().join("theirs");
    configure(&theirs);
    repo::create_branch(&theirs, "topic", None).unwrap();
    repo::push(&theirs).unwrap();
    repo::switch_branch(&theirs, "main").unwrap();
    std::fs::write(theirs.join("b.txt"), "b\n").unwrap();
    repo::stage(&theirs, &["b.txt".to_string()]).unwrap();
    repo::commit(&theirs, "theirs").unwrap();
    repo::push(&theirs).unwrap();

    repo::fetch(&mine.root).unwrap();
    assert_eq!(mine.load().branches[0].track, "behind 1");
    repo::pull(&mine.root, PullMode::Configured).unwrap();
    assert!(mine.root.join("b.txt").exists());

    repo::track_branch(&mine.root, "origin/topic").unwrap();
    let loaded = mine.load();
    assert_eq!(loaded.branch.as_deref(), Some("topic"));
    assert_eq!(loaded.remote_branches.len(), 2);
}

#[test]
fn option_like_names_are_rejected() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    assert!(repo::create_branch(&sandbox.root, "--orphan", None).is_err());
    assert!(repo::switch_branch(&sandbox.root, "-").is_err());
    assert!(repo::merge(&sandbox.root, "--abort").is_err());
}

#[test]
fn pull_request_needs_a_pushed_branch_that_is_not_the_default() {
    let remote = tempfile::tempdir().unwrap();
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    let local = remote.path().to_str().unwrap();
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    sandbox.commit("a.txt", "a\n");
    git(root, &["remote", "add", "origin", local]);
    assert!(
        web::new_pull_request_url(root)
            .unwrap_err()
            .contains("Push")
    );

    repo::push(root).unwrap();
    git(root, &["remote", "set-head", "origin", "main"]);
    assert!(
        web::new_pull_request_url(root)
            .unwrap_err()
            .contains("default branch")
    );

    repo::create_branch(root, "local-name", None).unwrap();
    git(
        root,
        &["push", "-q", "-u", "origin", "local-name:team/pushed-name"],
    );
    assert!(
        web::new_pull_request_url(root)
            .unwrap_err()
            .contains("not a GitHub")
    );

    git(
        root,
        &[
            "remote",
            "set-url",
            "origin",
            "git@bitbucket.org:team/app.git",
        ],
    );
    assert_eq!(
        web::new_pull_request_url(root).unwrap(),
        "https://bitbucket.org/team/app/pull-requests/new?source=team/pushed-name"
    );
}

#[test]
fn fast_forward_never_merges_or_moves_a_diverged_branch() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    repo::create_branch(&sandbox.root, "ahead", None).unwrap();
    sandbox.commit("b.txt", "b\n");
    let ahead = repo::position(&sandbox.root).head;
    repo::switch_branch(&sandbox.root, "main").unwrap();
    repo::fast_forward(&sandbox.root, "ahead").unwrap();
    assert_eq!(repo::position(&sandbox.root).head, ahead);

    sandbox.commit("c.txt", "c\n");
    repo::switch_branch(&sandbox.root, "ahead").unwrap();
    sandbox.commit("d.txt", "d\n");
    let before = repo::position(&sandbox.root);
    repo::fast_forward(&sandbox.root, "main").unwrap_err();
    assert_eq!(repo::position(&sandbox.root), before);
}

#[test]
fn switching_keeps_blocking_changes_unless_they_are_discarded() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "main\n");
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.commit("a.txt", "topic\n");
    sandbox.commit("new.txt", "topic\n");
    repo::switch_branch(&sandbox.root, "main").unwrap();
    for name in ["a.txt", "new.txt", "other.txt"] {
        sandbox.write(name, "mine\n");
    }
    let read = |name| std::fs::read_to_string(sandbox.root.join(name)).unwrap();

    let error = repo::switch_branch(&sandbox.root, "topic").unwrap_err();
    assert!(
        error.contains("would be overwritten by checkout:\n\ta.txt"),
        "{error}"
    );
    assert_eq!(
        (read("a.txt"), read("new.txt")),
        ("mine\n".into(), "mine\n".into())
    );

    let target = SwitchTarget::Branch {
        name: "topic".to_string(),
        shared: false,
    };
    repo::force_switch(&sandbox.root, &target).unwrap();
    assert_eq!(sandbox.load().branch.unwrap(), "topic");
    assert_eq!(
        (read("a.txt"), read("new.txt")),
        ("topic\n".into(), "topic\n".into())
    );
    assert_eq!(read("other.txt"), "mine\n");
}
