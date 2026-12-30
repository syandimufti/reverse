use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::Write;
use std::path::Path;
use std::process::{Command, Output, Stdio};
use std::sync::LazyLock;

// Apps opened from Finder get a minimal PATH, which hides Homebrew tools that git hooks and LFS need.
static LOGIN_PATH: LazyLock<Option<String>> = LazyLock::new(|| {
    let shell = std::env::var("SHELL").ok()?;
    let output = Command::new(shell)
        .args(["-lc", "printf '\\n%s' \"$PATH\""])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    let stdout = String::from_utf8(output.stdout).ok()?;
    let path = stdout.lines().last()?;
    path.contains('/').then(|| path.to_string())
});

pub fn fingerprint(content: &[u8]) -> String {
    let mut hasher = DefaultHasher::new();
    content.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

pub fn reject_option(name: &str) -> Result<(), String> {
    if name.starts_with('-') {
        return Err(format!("'{name}' is not a valid name"));
    }
    Ok(())
}

fn execute(repo: &Path, args: &[&str], input: &[u8]) -> Result<Output, String> {
    let mut command = Command::new("git");
    command
        .args(["--no-pager", "--literal-pathspecs"])
        .args(["-c", "diff.suppressBlankEmpty=false", "-C"])
        .arg(repo)
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_EDITOR", "true")
        .env_remove("GIT_SEQUENCE_EDITOR")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(path) = LOGIN_PATH.as_ref() {
        command.env("PATH", path);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("could not start git: {e}"))?;
    let mut stdin = child.stdin.take().expect("stdin is piped");
    // git may exit before reading its input; its exit status carries the real error.
    let _ = stdin.write_all(input);
    drop(stdin);
    child.wait_with_output().map_err(|e| e.to_string())
}

fn failure(output: &Output) -> String {
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&output.stdout).trim(),
        String::from_utf8_lossy(&output.stderr).trim()
    );
    match text.trim() {
        "" => format!("git failed with {}", output.status),
        message => message.to_string(),
    }
}

/// For file content, which may not be valid UTF-8.
pub fn run_bytes(repo: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = execute(repo, args, &[])?;
    if !output.status.success() {
        return Err(failure(&output));
    }
    Ok(output.stdout)
}

pub fn run_with_input(repo: &Path, args: &[&str], input: &[u8]) -> Result<String, String> {
    let output = execute(repo, args, input)?;
    if !output.status.success() {
        return Err(failure(&output));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

pub fn run(repo: &Path, args: &[&str]) -> Result<String, String> {
    run_with_input(repo, args, &[])
}

// `git diff --no-index` exits with 1 when the files differ.
pub fn run_no_index_diff(repo: &Path, args: &[&str]) -> Result<String, String> {
    let output = execute(repo, args, &[])?;
    if !matches!(output.status.code(), Some(0 | 1)) {
        return Err(failure(&output));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}
