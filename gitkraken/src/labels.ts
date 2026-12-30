import type { Repo } from "./api";

/** A name shown next to a commit. A branch that matches its upstream shares one label with it. */
export type Label = {
  kind: "branch" | "tag" | "head";
  name: string;
  hash: string;
  local: string | null;
  remote: string | null;
  current: boolean;
};

export function refName({ kind, name, local, remote }: Label) {
  if (kind === "tag") return `refs/tags/${name}`;
  return local ? `refs/heads/${local}` : `refs/remotes/${remote}`;
}

export function labelsOf(repo: Repo): Label[] {
  const remotes = new Map(repo.remoteBranches.map(({ name, hash }) => [name, hash]));
  const labels: Label[] = [];
  if (!repo.branch && repo.head) {
    const head = { name: "HEAD", hash: repo.head, local: null, remote: null };
    labels.push({ ...head, kind: "head", current: true });
  }
  for (const { name, hash, upstream } of repo.branches) {
    const remote = upstream && remotes.get(upstream) === hash ? upstream : null;
    if (remote) remotes.delete(remote);
    labels.push({ kind: "branch", name, hash, local: name, remote, current: name === repo.branch });
  }
  for (const [remote, hash] of remotes) {
    const owner = repo.remotes.find((name) => remote.startsWith(`${name}/`));
    const name = owner ? remote.slice(owner.length + 1) : remote;
    labels.push({ kind: "branch", name, hash, local: null, remote, current: false });
  }
  for (const { name, hash } of repo.tags) {
    labels.push({ kind: "tag", name, hash, local: null, remote: null, current: false });
  }
  return labels.sort((a, b) => Number(b.current) - Number(a.current));
}
