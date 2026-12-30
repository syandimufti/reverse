use std::path::Path;
use std::process::{Command, Stdio};

use crate::{git, repo};

#[derive(Debug, PartialEq)]
struct Remote<'a> {
    host: &'a str,
    project: &'a str,
}

// Leaves out the user name and password that an address may contain.
fn parse_remote(address: &str) -> Option<Remote<'_>> {
    let (authority, project) = match address.split_once("://") {
        Some((_, rest)) => rest.split_once('/')?,
        None => address.split_once(':')?,
    };
    let host = authority.rsplit('@').next()?;
    let host = host.split(':').next()?;
    let project = project.trim_matches('/');
    let project = project.strip_suffix(".git").unwrap_or(project);
    (project.split('/').count() == 2 && !host.is_empty()).then_some(Remote { host, project })
}

fn encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' | b'/' => {
                char::from(byte).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect()
}

fn page(host: &str, project: &str, branch: &str) -> Option<String> {
    let (project, branch) = (encode(project), encode(branch));
    match host.to_ascii_lowercase().as_str() {
        "github.com" | "ssh.github.com" => Some(format!(
            "https://github.com/{project}/compare/{branch}?expand=1"
        )),
        "bitbucket.org" | "altssh.bitbucket.org" => Some(format!(
            "https://bitbucket.org/{project}/pull-requests/new?source={branch}"
        )),
        _ => None,
    }
}

// People with several accounts use names from their SSH config, such as `github.com-work`.
fn resolve_ssh_alias(host: &str) -> Option<String> {
    git::reject_option(host).ok()?;
    let output = Command::new("ssh")
        .args(["-G", host])
        .stdin(Stdio::null())
        .output()
        .ok()?;
    String::from_utf8(output.stdout)
        .ok()?
        .lines()
        .find_map(|line| line.strip_prefix("hostname "))
        .map(str::to_string)
}

/// Builds the address of the page that creates a pull request for the current branch.
pub fn url(repo: &Path) -> Result<String, String> {
    let branch = repo::position(repo)
        .branch
        .ok_or("Switch to a branch first.")?;
    let upstream = git::run(
        repo,
        &[
            "for-each-ref",
            "--format=%(upstream:remotename)%1f%(upstream:remoteref)",
            &format!("refs/heads/{branch}"),
        ],
    )?;
    let (remote, pushed) = upstream
        .trim_end()
        .split_once('\x1f')
        .and_then(|(remote, name)| Some((remote, name.strip_prefix("refs/heads/")?)))
        .ok_or("Push this branch first.")?;

    let default = format!("refs/remotes/{remote}/HEAD");
    let default = git::run(repo, &["symbolic-ref", "--quiet", &default]);
    if default.is_ok_and(|name| name.trim_end() == format!("refs/remotes/{remote}/{pushed}")) {
        return Err(format!(
            "{branch} is linked to {remote}/{pushed}, the default branch. Create a new branch and push it to open a pull request."
        ));
    }

    let address = git::run(repo, &["remote", "get-url", remote])?;
    let unsupported =
        || format!("The remote {remote} is not a GitHub or Bitbucket Cloud repository.");
    let Remote { host, project } = parse_remote(address.trim_end()).ok_or_else(unsupported)?;
    page(host, project, pushed)
        .or_else(|| page(&resolve_ssh_alias(host)?, project, pushed))
        .ok_or_else(unsupported)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_every_kind_of_remote_address_without_credentials() {
        for address in [
            "git@github.com:team/app.git",
            "github.com:team/app",
            "ssh://git@github.com:22/team/app.git",
            "https://github.com/team/app/",
            "https://user:secret@github.com/team/app.git",
        ] {
            assert_eq!(
                parse_remote(address),
                Some(Remote {
                    host: "github.com",
                    project: "team/app"
                }),
                "{address}"
            );
        }
        for address in ["/srv/git/app.git", "../app", "https://github.com/app"] {
            assert_eq!(parse_remote(address), None, "{address}");
        }
    }

    #[test]
    fn builds_pages_with_encoded_branch_names() {
        assert_eq!(
            page("GitHub.com", "team/app", "fix/a#1&b").unwrap(),
            "https://github.com/team/app/compare/fix/a%231%26b?expand=1"
        );
        assert_eq!(
            page("altssh.bitbucket.org", "team/app", "fix/é+1").unwrap(),
            "https://bitbucket.org/team/app/pull-requests/new?source=fix/%C3%A9%2B1"
        );
        assert_eq!(page("github.com.evil.example", "team/app", "x"), None);
    }
}
