import { save } from "@tauri-apps/plugin-dialog";
import * as api from "./api";
import type { RebaseRange, Repo, ResetMode, UndoKind, WorktreeSource } from "./api";
import type { Confirmation } from "./ConfirmDialog";
import type { MenuItem } from "./contextMenu";
import { refName, type Label } from "./labels";
import type { RunAction, SwitchTo } from "./RepoView";

export type CommitMenuActions = {
  run: RunAction;
  switchTo: SwitchTo;
  confirm: (confirmation: Confirmation) => void;
  newBranch: (hash: string) => void;
  newTag: (hash: string, annotated: boolean) => void;
  rebase: (range: RebaseRange) => void;
  open: (path: string) => void;
  solo: string[];
  onSolo: (solo: string[]) => void;
  pinned: string | null;
  onPin: (pinned: string | null) => void;
};

const separator: MenuItem = { item: "Separator" };

/** Finds the other worktree that has `branch` checked out. */
export const holderOf = (repo: Repo, branch: string) =>
  repo.worktrees.find((worktree) => worktree.branch === branch && worktree.path !== repo.path);

/** Moves to a branch. A remote branch also brings its local branch up to date when that is safe. */
export async function checkOut(
  repo: Repo,
  { name, local, remote }: Label,
  { run, switchTo }: Pick<CommitMenuActions, "run" | "switchTo">,
) {
  const branch = local
    ? repo.branches.find((other) => other.name === local)!
    : (repo.branches.find((other) => other.upstream === remote) ??
      repo.branches.find((other) => other.name === name));
  if (!branch) {
    await run(
      `Checking out ${remote}`,
      () => api.trackBranch(repo.path, remote!),
      "createBranch",
      () => api.forceSwitch(repo.path, { kind: "remoteBranch", name: remote! }),
    );
    return;
  }
  // Moving a branch that another worktree uses would make its files look changed.
  const canUpdate =
    !local &&
    branch.upstream === remote &&
    branch.track.startsWith("behind") &&
    !holderOf(repo, branch.name);
  await onBranch(repo, branch.name, switchTo, async () => {
    if (canUpdate) {
      await run(`Updating ${branch.name}`, () => api.fastForward(repo.path, remote!), "move");
    }
  });
}

/** Switches to `branch` when needed, and runs `action` only if that worked. */
export async function onBranch(
  repo: Repo,
  branch: string,
  switchTo: SwitchTo,
  action: () => unknown,
) {
  if (repo.branch === branch || (await switchTo(branch))) await action();
}

export function resetItem(
  repo: Repo,
  branch: string,
  hash: string,
  text: string,
  { run, switchTo, confirm }: Pick<CommitMenuActions, "run" | "switchTo" | "confirm">,
): MenuItem {
  const enabled = repo.operation === null;
  const reset = (mode: ResetMode, undoKind: UndoKind) =>
    onBranch(repo, branch, switchTo, () =>
      run(`Resetting ${branch}`, () => api.resetBranch(repo.path, hash, mode), undoKind),
    );
  return {
    text,
    items: [
      { text: "Soft - keep all changes", enabled, action: () => reset("soft", "softReset") },
      {
        text: "Mixed - keep working copy but reset index",
        enabled,
        action: () => reset("mixed", "mixedReset"),
      },
      {
        text: "Hard - discard all changes",
        enabled,
        action: () =>
          confirm({
            title: `Reset ${branch} to ${hash.slice(0, 7)} and discard changes?`,
            detail: "Changes you haven't committed to tracked files will be lost. Undo brings back the commits, but not those changes.",
            action: "Discard and reset",
            onConfirm: () => reset("hard", "move"),
          }),
      },
    ],
  };
}

function deleteItems(repo: Repo, labels: Label[], { run, confirm }: CommitMenuActions) {
  const items: MenuItem[] = [];
  for (const { kind, name, local, remote, current } of labels) {
    if (local && !current) {
      items.push({
        text: `Delete ${local}`,
        action: () =>
          confirm({
            title: `Delete the branch ${local}?`,
            detail: "Commits that are only on this branch will disappear from the graph. Undo can't bring the branch back.",
            action: "Delete branch",
            onConfirm: () => run(`Deleting ${local}`, () => api.deleteBranch(repo.path, local)),
          }),
      });
    }
    if (remote) {
      items.push({
        text: `Delete ${remote}`,
        action: () =>
          confirm({
            title: `Delete ${remote} from the remote?`,
            detail: "This removes the branch on the server for everyone who uses it. Undo can't bring it back.",
            action: "Delete remote branch",
            onConfirm: () =>
              run(`Deleting ${remote}`, () => api.deleteRemoteBranch(repo.path, remote)),
          }),
      });
    }
    if (kind === "tag") {
      items.push({
        text: `Delete tag ${name}`,
        action: () =>
          confirm({
            title: `Delete the tag ${name}?`,
            detail: "This deletes the tag in this repository only. A copy on the remote stays there.",
            action: "Delete tag",
            onConfirm: () => run(`Deleting ${name}`, () => api.deleteTag(repo.path, name)),
          }),
      });
    }
  }
  return items;
}

export function commitMenu(
  repo: Repo,
  hash: string,
  labels: Label[],
  actions: CommitMenuActions,
): MenuItem[] {
  const { run, solo, pinned } = actions;
  const { path, branch } = repo;
  const branches = labels.filter((label) => label.kind === "branch");
  const other = branches.find((label) => !label.current);
  const ready = repo.operation === null;
  const short = hash.slice(0, 7);
  const items: MenuItem[] = [];

  if (branch && other) {
    const name = other.local ?? other.remote!;
    items.push(
      {
        text: `Merge ${name} into ${branch}`,
        enabled: ready,
        action: () => run(`Merging ${name}`, () => api.merge(path, name), "move"),
      },
      {
        text: `Rebase ${branch} onto ${name}`,
        enabled: ready,
        action: () => run(`Rebasing onto ${name}`, () => api.rebaseOnto(path, name), "move"),
      },
      {
        text: `Interactive rebase ${branch} onto ${name}`,
        enabled: ready,
        action: () => actions.rebase({ kind: "onto", name }),
      },
      separator,
    );
  }

  const addWorktree = async (name: string, source: WorktreeSource) => {
    const destination = await save({
      title: "Create worktree",
      defaultPath: `${path}-${name.replaceAll("/", "-")}`,
    });
    if (!destination) return;
    const created = await run("Creating worktree", () =>
      api.createWorktree(path, destination, source),
    );
    if (created) actions.open(destination);
  };
  items.push(
    {
      text: "Checkout",
      items: [
        ...branches
          .filter((label) => !label.current)
          .map((label) => ({
            text: label.local ?? label.remote!,
            action: () => checkOut(repo, label, actions),
          })),
        {
          text: "This commit",
          action: () =>
            run(
              `Checking out ${short}`,
              () => api.checkoutCommit(path, hash),
              "switch",
              () => api.forceSwitch(path, { kind: "commit", hash }),
            ),
        },
      ],
    },
    {
      text: "Create worktree from",
      items: [
        ...branches
          .filter((label) => !label.current)
          .map(({ name, local, remote }) => ({
            text: local ?? remote!,
            action: () =>
              addWorktree(
                name,
                local ? { kind: "branch", name: local } : { kind: "remoteBranch", name: remote! },
              ),
          })),
        { text: "This commit", action: () => addWorktree(short, { kind: "commit", hash }) },
      ],
    },
    separator,
    { text: "Create branch here", action: () => actions.newBranch(hash) },
    {
      text: "Cherry pick commit",
      enabled: ready,
      action: () => run(`Cherry picking ${short}`, () => api.cherryPick(path, hash), "move"),
    },
  );
  if (branch) {
    items.push(
      resetItem(repo, branch, hash, `Reset ${branch} to this commit`, actions),
      {
        text: "Rewrite commits from here",
        enabled: ready,
        action: () => actions.rebase({ kind: "from", hash }),
      },
    );
  }
  items.push({
    text: "Revert commit",
    enabled: ready,
    action: () => run(`Reverting ${short}`, () => api.revertCommit(path, hash), "move"),
  });

  const deletions = deleteItems(repo, labels, actions);
  if (deletions.length > 0) items.push(separator, ...deletions);

  items.push(separator);
  const copy = (text: string) => run("Copying", () => api.copyText(text));
  for (const { kind, name, local, remote } of labels) {
    if (kind === "head") continue;
    const copied = local ?? remote ?? name;
    items.push({ text: `Copy name: ${copied}`, action: () => copy(copied) });
  }
  items.push({ text: "Copy commit SHA", action: () => copy(hash) });
  for (const { remote } of branches) {
    if (!remote) continue;
    items.push({
      text: `Copy link to branch: ${remote}`,
      action: () =>
        run("Copying link", async () => api.copyText(await api.branchLink(path, remote))),
    });
  }
  const remote = repo.remotes.find((name) => name === "origin") ?? repo.remotes[0];
  if (remote) {
    items.push({
      text: `Copy link to this commit on remote: ${remote}`,
      action: () =>
        run("Copying link", async () => api.copyText(await api.commitLink(path, remote, hash))),
    });
  }
  const savePatch = async () => {
    const destination = await save({ title: "Save patch", defaultPath: `${short}.patch` });
    if (destination) await run("Saving patch", () => api.createPatch(path, hash, destination));
  };
  items.push({ text: "Create patch from commit", action: savePatch });

  const [first] = labels.filter((label) => label.kind !== "head");
  if (first) {
    const name = refName(first);
    items.push(
      separator,
      pinned === name
        ? { text: "Unpin from left", action: () => actions.onPin(null) }
        : { text: "Pin to left", action: () => actions.onPin(name) },
      solo.includes(name)
        ? { text: "Stop solo", action: () => actions.onSolo(solo.filter((other) => other !== name)) }
        : { text: "Solo", action: () => actions.onSolo([...solo, name]) },
    );
  }
  items.push(
    separator,
    { text: "Create tag here", action: () => actions.newTag(hash, false) },
    { text: "Create annotated tag here", action: () => actions.newTag(hash, true) },
  );
  return items;
}
