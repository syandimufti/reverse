mod support;

use cosmo_lib::actions::{self, ResetMode};
use cosmo_lib::conflict::{self, Side};
use cosmo_lib::rebase::{self, Action, RebaseRange, RebaseStep};
use cosmo_lib::repo::{self, DiffOptions, DiffSource, Operation};
use cosmo_lib::undo::{self, UndoKind, UndoStep};
use cosmo_lib::worktree::{self, WorktreeSource};
use cosmo_lib::{files, operation, patch, web};
use support::{Sandbox, git};

fn read(sandbox: &Sandbox, name: &str) -> String {
    std::fs::read_to_string(sandbox.root.join(name)).unwrap()
}

fn head(sandbox: &Sandbox) -> String {
    repo::position(&sandbox.root).head.unwrap()
}

fn subjects(repo: &repo::Repo) -> Vec<&str> {
    repo.commits.iter().map(|c| c.subject.as_str()).collect()
}

/// `main` and `topic` both changed `a.txt` after a shared first commit.
fn diverged() -> Sandbox {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "base\n");
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.commit("a.txt", "topic\n");
    repo::switch_branch(&sandbox.root, "main").unwrap();
    sandbox.commit("b.txt", "b\n");
    sandbox.commit("a.txt", "main\n");
    sandbox
}

#[test]
fn solo_and_pin_change_which_commits_show_and_where() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.write("b.txt", "b\n");
    repo::stage(&sandbox.root, &["b.txt".to_string()]).unwrap();
    repo::commit(&sandbox.root, "topic work\n\nfirst line\n  second").unwrap();
    git(&sandbox.root, &["branch", "old", "main"]);

    let loaded = sandbox.load();
    assert_eq!(loaded.commits[0].preview, "first line second");
    let solo = sandbox.load_with(10, &["refs/heads/main", "refs/heads/gone"], None);
    assert_eq!(subjects(&solo), ["add a.txt"]);
    let gone = sandbox.load_with(10, &["refs/heads/gone"], None);
    assert_eq!(gone.commits.len(), 2);
    let pinned = sandbox.load_with(10, &[], Some("refs/heads/main"));
    assert_eq!(
        (pinned.commits[0].graph.lane, pinned.commits[1].graph.lane),
        (1, 0)
    );
}

#[test]
fn cherry_pick_and_revert_handle_merges_and_conflicts() {
    let sandbox = diverged();
    let root = &sandbox.root;
    let topic = git(root, &["rev-parse", "topic"]);
    let before = head(&sandbox);

    actions::cherry_pick(root, &topic).unwrap_err();
    let commit = topic.clone();
    assert_eq!(
        sandbox.load().operation,
        Some(Operation::CherryPick { commit })
    );
    operation::abort(root).unwrap();
    assert_eq!(head(&sandbox), before);

    actions::cherry_pick(root, &topic).unwrap_err();
    conflict::take_side(root, "a.txt", Side::Incoming).unwrap();
    operation::resume(root).unwrap();
    assert_eq!(read(&sandbox, "a.txt"), "topic\n");
    assert!(sandbox.load().operation.is_none());

    actions::revert(root, "HEAD").unwrap();
    assert_eq!(read(&sandbox, "a.txt"), "main\n");
    actions::revert(root, &topic).unwrap_err();
    assert!(matches!(
        sandbox.load().operation,
        Some(Operation::Revert { .. })
    ));
    operation::skip(root).unwrap();
    assert!(sandbox.load().operation.is_none());

    git(root, &["merge", "-q", "--no-edit", "-X", "theirs", "topic"]);
    actions::revert(root, "HEAD").unwrap();
    assert_eq!(read(&sandbox, "a.txt"), "main\n");
}

#[test]
fn every_reset_can_be_undone_and_redone() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "one\n");
    sandbox.commit("a.txt", "two\n");
    sandbox.write("new.txt", "untracked\n");
    let root = &sandbox.root;
    let state = || {
        [
            format!("{:?}", repo::position(root)),
            git(root, &["write-tree"]),
            git(root, &["status", "--porcelain"]),
            read(&sandbox, "a.txt"),
        ]
    };
    for (mode, kind) in [
        (ResetMode::Soft, UndoKind::SoftReset),
        (ResetMode::Mixed, UndoKind::MixedReset),
        (ResetMode::Hard, UndoKind::Move),
    ] {
        let start = state();
        let before = repo::position(root);
        actions::reset(root, "HEAD^", mode).unwrap();
        let end = state();
        let step = UndoStep {
            kind,
            before,
            after: repo::position(root),
        };
        undo::redo(root, &step).unwrap_err();
        undo::undo(root, &step).unwrap();
        assert_eq!(state(), start, "{mode:?}");
        undo::redo(root, &step).unwrap();
        assert_eq!(state(), end, "{mode:?}");
        undo::undo(root, &step).unwrap();
    }
}

#[test]
fn redo_repeats_commits_and_new_branches() {
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    let before = repo::position(root);
    sandbox.commit("a.txt", "a\n");
    let first = UndoStep {
        kind: UndoKind::Commit,
        before,
        after: repo::position(root),
    };
    undo::undo(root, &first).unwrap();
    undo::redo(root, &first).unwrap();
    assert_eq!(repo::position(root), first.after);
    assert!(sandbox.load().status.staged.is_empty());

    repo::create_branch(root, "topic", None).unwrap();
    let branch = UndoStep {
        kind: UndoKind::CreateBranch,
        before: first.after,
        after: repo::position(root),
    };
    undo::undo(root, &branch).unwrap();
    undo::redo(root, &branch).unwrap();
    assert_eq!(repo::position(root), branch.after);
}

#[test]
fn branches_tags_and_patches() {
    let remote = tempfile::tempdir().unwrap();
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    sandbox.commit("a.txt", "a\n");
    git(
        root,
        &[
            "remote",
            "add",
            "up/stream",
            remote.path().to_str().unwrap(),
        ],
    );
    git(
        root,
        &["push", "-q", "up/stream", "main", "main:refs/heads/fix/x"],
    );
    actions::delete_remote_branch(root, "up/stream/fix/x").unwrap();
    assert_eq!(
        git(remote.path(), &["branch", "--format=%(refname:short)"]),
        "main"
    );
    assert_eq!(sandbox.load().remote_branches.len(), 1);

    git(root, &["branch", "old"]);
    actions::delete_branch(root, "old").unwrap();
    actions::delete_branch(root, "main").unwrap_err();

    actions::create_tag(root, "v1", "HEAD", None).unwrap();
    actions::create_tag(root, "v2", "HEAD", Some("Second #2")).unwrap();
    assert_eq!(git(root, &["cat-file", "-t", "v1"]), "commit");
    assert_eq!(git(root, &["cat-file", "-t", "v2"]), "tag");
    actions::delete_tag(root, "v1").unwrap();
    assert_eq!(sandbox.load().tags.len(), 1);

    let file = remote.path().join("one.patch");
    actions::create_patch(root, "HEAD", file.to_str().unwrap()).unwrap();
    assert!(
        std::fs::read_to_string(file)
            .unwrap()
            .contains("Subject: [PATCH] add a.txt")
    );
}

#[test]
fn worktrees_are_created_listed_and_removed() {
    let folder = tempfile::tempdir().unwrap();
    let base = folder.path().canonicalize().unwrap();
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    sandbox.commit("a.txt", "a\n");
    git(root, &["branch", "topic"]);
    let sources = [
        (
            "by branch",
            WorktreeSource::Branch {
                name: "topic".into(),
            },
        ),
        (
            "by commit",
            WorktreeSource::Commit {
                hash: head(&sandbox),
            },
        ),
    ];
    for (name, source) in &sources {
        worktree::create(root, base.join(name).to_str().unwrap(), source).unwrap();
    }
    let listed = worktree::list(root).unwrap();
    let branches: Vec<_> = listed.iter().map(|w| w.branch.as_deref()).collect();
    assert_eq!(branches, [Some("main"), Some("topic"), None]);
    assert!(listed[1].path.ends_with("by branch"));

    std::fs::write(base.join("by branch/a.txt"), "edited\n").unwrap();
    let branch = listed[1].branch.as_ref().unwrap();
    repo::switch_branch(root, branch).unwrap_err();
    repo::share_branch(root, branch).unwrap();
    assert_eq!(sandbox.load().branch.as_ref(), Some(branch));
    repo::switch_branch(root, "main").unwrap();

    worktree::remove(root, &listed[1].path).unwrap_err();
    worktree::remove(root, &listed[2].path).unwrap();
    assert_eq!(worktree::list(root).unwrap().len(), 2);
}

#[test]
fn saving_a_file_keeps_line_endings_and_refuses_unsafe_paths() {
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    git(root, &["config", "core.autocrlf", "false"]);
    sandbox.commit("a.txt", "one\r\ntwo\r\n");
    let opened = files::read(root, &DiffSource::Unstaged, "a.txt").unwrap();
    files::save(root, "a.txt", &opened.fingerprint, "one\n2\n").unwrap();
    assert_eq!(read(&sandbox, "a.txt"), "one\r\n2\r\n");
    files::save(root, "a.txt", &opened.fingerprint, "late\n").unwrap_err();
    assert_eq!(read(&sandbox, "a.txt"), "one\r\n2\r\n");

    let outside = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(outside.path(), "secret").unwrap();
    std::os::unix::fs::symlink(outside.path(), root.join("link")).unwrap();
    for path in [
        "link",
        ".git/config",
        "../a.txt",
        outside.path().to_str().unwrap(),
    ] {
        files::read(root, &DiffSource::Unstaged, path).unwrap_err();
        files::save(root, path, "", "x").unwrap_err();
    }
    assert_eq!(std::fs::read_to_string(outside.path()).unwrap(), "secret");
}

#[test]
fn blame_and_history_follow_a_renamed_file() {
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    sandbox.commit("old.txt", "1\n2\n3\n4\n");
    let first = head(&sandbox);
    git(root, &["mv", "old.txt", "new.txt"]);
    repo::commit(root, "rename").unwrap();
    sandbox.commit("new.txt", "1\n2\n3\nfour\n");

    let versions = files::history(root, None, "new.txt").unwrap();
    let paths: Vec<&str> = versions.iter().map(|v| v.file.path.as_str()).collect();
    assert_eq!(paths, ["new.txt", "new.txt", "old.txt"]);
    assert_eq!(versions[1].file.original_path.as_deref(), Some("old.txt"));

    let lines = files::blame(root, Some("HEAD"), "new.txt").unwrap();
    assert_eq!(lines.len(), 4);
    assert_eq!(
        (lines[0].hash.as_str(), lines[0].subject.as_str()),
        (first.as_str(), "add old.txt")
    );
    assert_eq!(
        (lines[3].text.as_str(), lines[3].subject.as_str()),
        ("four", "add new.txt")
    );
    assert_eq!(files::list(root, "HEAD").unwrap(), ["new.txt"]);
    let old = files::read(root, &DiffSource::Commit { hash: first }, "old.txt").unwrap();
    assert_eq!(old.text.as_deref(), Some("1\n2\n3\n4\n"));
}

#[test]
fn one_hunk_of_a_commit_can_be_reverted() {
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    let base: String = (1..=30).map(|n| format!("{n}\n")).collect();
    sandbox.commit("a b.txt", &base);
    let edited = base
        .replacen("2\n", "two\n", 1)
        .replace("29\n", "29\nextra\n");
    sandbox.commit("a b.txt", &edited);
    let hash = head(&sandbox);
    sandbox.write("a b.txt", &format!("later\n{edited}"));

    let source = DiffSource::Commit { hash: hash.clone() };
    let diff = repo::file_diff(root, &source, "a b.txt", None, &DiffOptions::default()).unwrap();
    patch::revert_hunk(root, &hash, "a b.txt", &diff.fingerprint, 1).unwrap();
    assert_eq!(
        read(&sandbox, "a b.txt"),
        format!("later\n{}", edited.replace("extra\n", ""))
    );
    patch::revert_hunk(root, &hash, "a b.txt", &diff.fingerprint, 1).unwrap_err();
}

#[test]
fn diff_options_show_the_whole_file_or_skip_whitespace() {
    let sandbox = Sandbox::new();
    let base: String = (1..=30).map(|n| format!("{n}\n")).collect();
    sandbox.commit("a.txt", &base);
    sandbox.write("a.txt", &base.replace("15\n", "  15\n"));
    let diff = |ignore_whitespace, whole_file| {
        let options = DiffOptions {
            ignore_whitespace,
            whole_file,
        };
        repo::file_diff(
            &sandbox.root,
            &DiffSource::Unstaged,
            "a.txt",
            None,
            &options,
        )
        .unwrap()
    };
    assert_eq!(diff(false, false).hunks[0].lines.len(), 8);
    assert_eq!(diff(false, true).hunks[0].lines.len(), 31);
    assert!(diff(true, false).hunks.is_empty());
}

#[test]
fn interactive_rebase_onto_another_branch() {
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    sandbox.commit("a.txt", "a\n");
    git(root, &["branch", "topic"]);
    sandbox.commit("b.txt", "b\n");
    sandbox.commit("c.txt", "c\n");
    repo::switch_branch(root, "topic").unwrap();
    sandbox.commit("d.txt", "d\n");
    repo::switch_branch(root, "main").unwrap();

    let range = RebaseRange::Onto {
        name: "topic".into(),
    };
    let mut steps: Vec<RebaseStep> = rebase::plan(root, &range)
        .unwrap()
        .commits
        .into_iter()
        .map(|c| RebaseStep {
            hash: c.hash,
            action: Action::Pick,
            message: c.message,
        })
        .collect();
    assert_eq!(steps.len(), 2);
    steps[1].action = Action::Fixup;
    rebase::start(root, &range, &steps).unwrap();
    assert_eq!(
        subjects(&sandbox.load()),
        ["add b.txt", "add d.txt", "add a.txt"]
    );
}

#[test]
fn links_point_to_the_remote_site() {
    let sandbox = Sandbox::new();
    let root = &sandbox.root;
    git(
        root,
        &["remote", "add", "origin", "git@github.com:team/app.git"],
    );
    assert_eq!(
        web::branch_url(root, "origin/fix/x").unwrap(),
        "https://github.com/team/app/tree/fix/x"
    );
    assert_eq!(
        web::commit_url(root, "origin", "abc").unwrap(),
        "https://github.com/team/app/commit/abc"
    );
}

#[test]
fn pushing_to_another_branch_never_overwrites_it() {
    let remote = tempfile::tempdir().unwrap();
    git(remote.path(), &["init", "-q", "--bare", "-b", "main"]);
    let sandbox = diverged();
    let root = &sandbox.root;
    let address = remote.path().to_str().unwrap();
    git(root, &["remote", "add", "origin", address]);
    git(root, &["push", "-q", "origin", "main~2:refs/heads/main"]);

    actions::push_to(root, "main", "origin/main").unwrap();
    let pushed = git(remote.path(), &["rev-parse", "main"]);
    assert_eq!(pushed, head(&sandbox));
    actions::push_to(root, "topic", "origin/main").unwrap_err();
    assert_eq!(git(remote.path(), &["rev-parse", "main"]), pushed);
}
