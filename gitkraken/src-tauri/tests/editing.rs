mod support;

use cosmo_lib::conflict::{self, Section, Side};
use cosmo_lib::diff::LineKind;
use cosmo_lib::operation;
use cosmo_lib::patch::{self, LineRef};
use cosmo_lib::rebase::{self, Action, RebaseRange, RebaseStep};
use cosmo_lib::repo::{self, DiffOptions, DiffSource, Operation};
use cosmo_lib::undo::{self, UndoKind, UndoStep};
use support::{Sandbox, git};

fn read(sandbox: &Sandbox, name: &str) -> String {
    std::fs::read_to_string(sandbox.root.join(name)).unwrap()
}

fn index(sandbox: &Sandbox, name: &str) -> String {
    let output = std::process::Command::new("git")
        .arg("-C")
        .arg(&sandbox.root)
        .args(["cat-file", "blob", &format!(":{name}")])
        .output()
        .unwrap();
    String::from_utf8(output.stdout).unwrap()
}

fn diverge(name: &str, base: &str, current: &str, incoming: &str) -> Sandbox {
    let sandbox = Sandbox::new();
    git(&sandbox.root, &["config", "core.autocrlf", "false"]);
    sandbox.commit(name, base);
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.commit(name, incoming);
    repo::switch_branch(&sandbox.root, "main").unwrap();
    sandbox.commit(name, current);
    sandbox
}

const BASE: &str = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";
const CURRENT: &str = "1\nours\n3\n4\n5\n6\n7\nours too\n9\n";
const INCOMING: &str = "1\ntheirs\n3\n4\n5\n6\n7\ntheirs too\n9\n";

#[test]
fn taking_one_side_everywhere_matches_git() {
    for crlf in [false, true] {
        for (side, option) in [(Side::Current, "ours"), (Side::Incoming, "theirs")] {
            let [base, current, incoming] = [BASE, CURRENT, INCOMING].map(|text| {
                if crlf {
                    text.replace('\n', "\r\n")
                } else {
                    text.to_string()
                }
            });
            let twin = diverge("a b.txt", &base, &current, &incoming);
            git(&twin.root, &["merge", "--no-edit", "-X", option, "topic"]);

            let sandbox = diverge("a b.txt", &base, &current, &incoming);
            repo::merge(&sandbox.root, "topic").unwrap_err();
            let text = conflict::load(&sandbox.root, "a b.txt")
                .unwrap()
                .text
                .unwrap();
            let resolutions: Vec<String> = text
                .sections
                .iter()
                .filter_map(|section| match section {
                    Section::Text { .. } => None,
                    Section::Conflict {
                        current, incoming, ..
                    } => Some(
                        if side == Side::Current {
                            current
                        } else {
                            incoming
                        }
                        .clone(),
                    ),
                })
                .collect();
            assert_eq!(resolutions.len(), 2);
            conflict::save(&sandbox.root, "a b.txt", &text.fingerprint, &resolutions).unwrap();
            assert_eq!(read(&sandbox, "a b.txt"), read(&twin, "a b.txt"));
            assert!(sandbox.load().status.conflicted.is_empty());
        }
    }
}

#[test]
fn saving_refuses_files_that_changed_or_have_no_conflict() {
    let sandbox = diverge("a.txt", BASE, CURRENT, INCOMING);
    repo::merge(&sandbox.root, "topic").unwrap_err();
    let text = conflict::load(&sandbox.root, "a.txt")
        .unwrap()
        .text
        .unwrap();
    let edited = format!("edited elsewhere\n{}", read(&sandbox, "a.txt"));
    sandbox.write("a.txt", &edited);
    let resolutions = ["x\n".to_string(), "y\n".to_string()];
    conflict::save(&sandbox.root, "a.txt", &text.fingerprint, &resolutions).unwrap_err();
    assert_eq!(read(&sandbox, "a.txt"), edited);
    sandbox.write("other.txt", "untouched\n");
    conflict::save(&sandbox.root, "other.txt", &text.fingerprint, &resolutions).unwrap_err();
    assert_eq!(read(&sandbox, "other.txt"), "untouched\n");
}

#[test]
fn deleted_and_binary_conflicts_resolve_as_whole_files() {
    for (side, exists) in [(Side::Current, true), (Side::Incoming, false)] {
        let sandbox = Sandbox::new();
        sandbox.commit("a.txt", "base\n");
        repo::create_branch(&sandbox.root, "topic", None).unwrap();
        git(&sandbox.root, &["rm", "-q", "a.txt"]);
        repo::commit(&sandbox.root, "delete").unwrap();
        repo::switch_branch(&sandbox.root, "main").unwrap();
        sandbox.commit("a.txt", "changed\n");
        repo::merge(&sandbox.root, "topic").unwrap_err();
        let file = conflict::load(&sandbox.root, "a.txt").unwrap();
        assert!(file.in_current && !file.in_incoming && file.text.is_none());
        conflict::take_side(&sandbox.root, "a.txt", side).unwrap();
        assert_eq!(sandbox.root.join("a.txt").exists(), exists);
        assert!(sandbox.load().status.conflicted.is_empty());
    }

    let sandbox = diverge("raw.bin", "\0base", "\0current", "\0incoming");
    repo::merge(&sandbox.root, "topic").unwrap_err();
    assert!(
        conflict::load(&sandbox.root, "raw.bin")
            .unwrap()
            .text
            .is_none()
    );
    conflict::take_side(&sandbox.root, "raw.bin", Side::Incoming).unwrap();
    assert_eq!(read(&sandbox, "raw.bin"), "\0incoming");
}

fn apply(sandbox: &Sandbox, source: DiffSource, name: &str, texts: &[&str]) {
    let diff =
        repo::file_diff(&sandbox.root, &source, name, None, &DiffOptions::default()).unwrap();
    let selection: Vec<LineRef> = diff
        .hunks
        .iter()
        .enumerate()
        .flat_map(|(hunk, h)| {
            h.lines
                .iter()
                .enumerate()
                .filter(|(_, l)| {
                    let sign = match l.kind {
                        LineKind::Added => "+",
                        LineKind::Removed => "-",
                        _ => return false,
                    };
                    texts.contains(&format!("{sign}{}", l.text).as_str())
                })
                .map(move |(line, _)| LineRef { hunk, line })
        })
        .collect();
    assert_eq!(selection.len(), texts.len());
    patch::apply_lines(&sandbox.root, &source, name, &diff.fingerprint, &selection).unwrap();
}

#[test]
fn stages_and_unstages_single_lines() {
    let sandbox = Sandbox::new();
    let base: String = (1..=30).map(|n| format!("{n}\n")).collect();
    sandbox.commit("a b.txt", &base);
    let edited = base
        .replace("2\n3\n", "two\nthree\n3b\n")
        .replace("29\n", "")
        .replacen("1\n", "0\n1\n", 1);
    sandbox.write("a b.txt", &edited);

    apply(
        &sandbox,
        DiffSource::Unstaged,
        "a b.txt",
        &["+0", "+3b", "-29"],
    );
    let staged = index(&sandbox, "a b.txt");
    assert!(
        staged.starts_with("0\n1\n2\n3\n3b\n4\n") && !staged.contains("29\n"),
        "{staged}"
    );
    assert_eq!(read(&sandbox, "a b.txt"), edited);

    apply(&sandbox, DiffSource::Staged, "a b.txt", &["+0", "-29"]);
    assert_eq!(
        index(&sandbox, "a b.txt"),
        base.replacen("3\n", "3\n3b\n", 1)
    );
    apply(&sandbox, DiffSource::Staged, "a b.txt", &["+3b"]);
    assert_eq!(index(&sandbox, "a b.txt"), base);
    assert_eq!(read(&sandbox, "a b.txt"), edited);
}

#[test]
fn line_staging_handles_missing_final_newlines() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "one\nlast");
    sandbox.write("a.txt", "one\nlast\nmore");
    apply(&sandbox, DiffSource::Unstaged, "a.txt", &["+more"]);
    assert_eq!(index(&sandbox, "a.txt"), "one\nlast\nmore");
    apply(
        &sandbox,
        DiffSource::Staged,
        "a.txt",
        &["+more", "+last", "-last"],
    );
    assert_eq!(index(&sandbox, "a.txt"), "one\nlast");
}

#[test]
fn new_files_can_be_staged_in_part_and_fully_taken_back() {
    let sandbox = Sandbox::new();
    sandbox.commit("base", "x\n");
    sandbox.write("é new.txt", "a\nb\nc\n");
    apply(&sandbox, DiffSource::Untracked, "é new.txt", &["+a", "+c"]);
    assert_eq!(index(&sandbox, "é new.txt"), "a\nc\n");
    apply(&sandbox, DiffSource::Staged, "é new.txt", &["+a"]);
    assert_eq!(index(&sandbox, "é new.txt"), "c\n");
    apply(&sandbox, DiffSource::Staged, "é new.txt", &["+c"]);
    assert_eq!(sandbox.load().status.unstaged[0].status, '?');
}

#[test]
fn line_staging_refuses_a_stale_diff() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    sandbox.write("a.txt", "b\n");
    let diff = repo::file_diff(
        &sandbox.root,
        &DiffSource::Unstaged,
        "a.txt",
        None,
        &DiffOptions::default(),
    )
    .unwrap();
    sandbox.write("a.txt", "c\n");
    let lines = [LineRef { hunk: 0, line: 1 }];
    patch::apply_lines(
        &sandbox.root,
        &DiffSource::Unstaged,
        "a.txt",
        &diff.fingerprint,
        &lines,
    )
    .unwrap_err();
    assert!(sandbox.load().status.staged.is_empty());
}

fn from(hash: &str) -> RebaseRange {
    RebaseRange::From {
        hash: hash.to_string(),
    }
}

fn steps(sandbox: &Sandbox, hash: &str) -> Vec<RebaseStep> {
    rebase::plan(&sandbox.root, &from(hash))
        .unwrap()
        .commits
        .into_iter()
        .map(|c| RebaseStep {
            hash: c.hash,
            action: Action::Pick,
            message: c.message,
        })
        .collect()
}

fn subjects(sandbox: &Sandbox) -> Vec<String> {
    sandbox
        .load()
        .commits
        .into_iter()
        .map(|c| c.subject)
        .collect()
}

#[test]
fn rebase_reorders_rewords_squashes_and_drops() {
    let sandbox = Sandbox::new();
    for name in ["a", "b", "c", "d", "e"] {
        sandbox.commit(name, name);
    }
    let tree = git(&sandbox.root, &["rev-parse", "HEAD^{tree}"]);
    let second = sandbox.load().commits[3].hash.clone();
    let mut plan = steps(&sandbox, &second);
    plan.swap(0, 1);
    plan[0].message = "it's #1\n\n#12 stays".to_string();
    plan[1].action = Action::Squash;
    plan[2].action = Action::Fixup;
    rebase::start(&sandbox.root, &from(&second), &plan).unwrap();
    assert_eq!(subjects(&sandbox), ["add e", "it's #1", "add a"]);
    let middle = git(&sandbox.root, &["log", "-1", "--format=%B", "HEAD^"]);
    assert_eq!(middle, "it's #1\n\n#12 stays\n\nadd b");
    assert_eq!(git(&sandbox.root, &["rev-parse", "HEAD^{tree}"]), tree);

    let root = sandbox.load().commits[2].hash.clone();
    let mut plan = steps(&sandbox, &root);
    plan[0].action = Action::Drop;
    rebase::start(&sandbox.root, &from(&root), &plan).unwrap();
    assert_eq!(subjects(&sandbox), ["add e", "it's #1"]);
    assert!(!sandbox.root.join("a").exists());
}

#[test]
fn rebase_refuses_merges_and_impossible_plans() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    git(&sandbox.root, &["branch", "topic"]);
    sandbox.commit("b.txt", "b\n");
    let head = sandbox.load().head.unwrap();
    let mut plan = steps(&sandbox, &head);
    plan[0].action = Action::Squash;
    rebase::start(&sandbox.root, &from(&head), &plan).unwrap_err();
    plan[0].action = Action::Drop;
    rebase::start(&sandbox.root, &from(&head), &plan).unwrap_err();
    rebase::start(&sandbox.root, &from(&head), &[]).unwrap_err();
    assert_eq!(sandbox.load().head, Some(head.clone()));

    git(&sandbox.root, &["switch", "-q", "topic"]);
    sandbox.commit("c.txt", "c\n");
    git(&sandbox.root, &["merge", "-q", "--no-edit", "main"]);
    assert!(
        rebase::plan(&sandbox.root, &from(&head))
            .unwrap_err()
            .contains("merge")
    );
}

#[test]
fn stopped_rebase_can_continue_skip_or_abort() {
    let sandbox = diverge("a.txt", BASE, CURRENT, INCOMING);
    let head = sandbox.load().head;
    let onto = git(&sandbox.root, &["rev-parse", "topic"])
        .trim()
        .to_string();
    rebase::onto(&sandbox.root, "topic").unwrap_err();
    assert_eq!(
        sandbox.load().operation,
        Some(Operation::Rebase {
            branch: "main".to_string(),
            onto,
            commit: head.clone()
        })
    );
    operation::abort(&sandbox.root).unwrap();
    assert_eq!(sandbox.load().head, head);

    rebase::onto(&sandbox.root, "topic").unwrap_err();
    conflict::take_side(&sandbox.root, "a.txt", Side::Incoming).unwrap();
    operation::resume(&sandbox.root).unwrap();
    assert_eq!(read(&sandbox, "a.txt"), CURRENT);
    assert_eq!(sandbox.load().commits.len(), 3);

    git(
        &sandbox.root,
        &["reset", "-q", "--hard", head.as_ref().unwrap()],
    );
    rebase::onto(&sandbox.root, "topic").unwrap_err();
    operation::skip(&sandbox.root).unwrap();
    assert_eq!(read(&sandbox, "a.txt"), INCOMING);
    assert!(sandbox.load().operation.is_none());
}

type Act = fn(&Sandbox);

fn snapshot(sandbox: &Sandbox) -> [String; 4] {
    [
        format!("{:?}", repo::position(&sandbox.root)),
        git(&sandbox.root, &["write-tree"]),
        git(&sandbox.root, &["status", "--porcelain"]),
        git(&sandbox.root, &["branch", "--list"]),
    ]
}

#[test]
fn undo_restores_the_position_and_local_changes() {
    let sandbox = Sandbox::new();
    sandbox.commit("a.txt", "a\n");
    sandbox.commit("dirty.txt", "clean\n");
    repo::create_branch(&sandbox.root, "topic", None).unwrap();
    sandbox.commit("b.txt", "b\n");
    repo::switch_branch(&sandbox.root, "main").unwrap();
    sandbox.commit("c.txt", "c\n");
    sandbox.write("dirty.txt", "local edit\n");

    let actions: [(UndoKind, Act); 4] = [
        (UndoKind::Move, |s| repo::merge(&s.root, "topic").unwrap()),
        (UndoKind::Switch, |s| {
            repo::switch_branch(&s.root, "topic").unwrap()
        }),
        (UndoKind::CreateBranch, |s| {
            repo::create_branch(&s.root, "new", Some("topic")).unwrap()
        }),
        (UndoKind::Commit, |s| {
            repo::commit(&s.root, "staged").unwrap()
        }),
    ];
    for (kind, action) in actions {
        if kind == UndoKind::Commit {
            repo::stage(&sandbox.root, &["dirty.txt".to_string()]).unwrap();
        }
        let expected = snapshot(&sandbox);
        let before = repo::position(&sandbox.root);
        action(&sandbox);
        let after = repo::position(&sandbox.root);
        assert_ne!(before, after);
        undo::undo(
            &sandbox.root,
            &UndoStep {
                kind,
                before,
                after,
            },
        )
        .unwrap();
        assert_eq!(snapshot(&sandbox), expected, "{kind:?}");
        assert_eq!(read(&sandbox, "dirty.txt"), "local edit\n");
    }
}

#[test]
fn undo_handles_the_first_commit_and_refuses_later_changes() {
    let sandbox = Sandbox::new();
    let before = repo::position(&sandbox.root);
    sandbox.commit("a.txt", "a\n");
    let step = UndoStep {
        kind: UndoKind::Commit,
        before,
        after: repo::position(&sandbox.root),
    };
    sandbox.commit("b.txt", "b\n");
    undo::undo(&sandbox.root, &step).unwrap_err();
    git(&sandbox.root, &["reset", "-q", "--hard", "HEAD^"]);
    undo::undo(&sandbox.root, &step).unwrap();
    let loaded = sandbox.load();
    assert!(loaded.head.is_none());
    assert_eq!(loaded.status.staged[0].path, "a.txt");
}
