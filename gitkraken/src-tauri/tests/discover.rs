use gitgraph_lib::discover::find_repos;

#[test]
fn finds_nested_repositories_and_skips_what_is_inside_them() {
    let folder = tempfile::tempdir().unwrap();
    let root = folder.path();
    for path in [
        "Beta/.git",
        "Beta/vendor/inner/.git",
        "github.com/team/alpha/.git",
        "plain/docs",
        "app/node_modules/package/.git",
        ".cache/hidden/.git",
    ] {
        std::fs::create_dir_all(root.join(path)).unwrap();
    }
    std::fs::create_dir(root.join("worktree")).unwrap();
    std::fs::write(root.join("worktree/.git"), "gitdir: elsewhere").unwrap();
    std::os::unix::fs::symlink(root, root.join("loop")).unwrap();

    let found = find_repos(root).unwrap();
    let expected = ["Beta", "github.com/team/alpha", "worktree"];
    assert_eq!(
        found,
        expected.map(|p| root.join(p).to_str().unwrap().to_string())
    );
    find_repos(&root.join("missing")).unwrap_err();
}
