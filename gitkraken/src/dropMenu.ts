import * as api from "./api";
import type { Repo } from "./api";
import { onBranch, resetItem, type CommitMenuActions } from "./commitMenu";
import type { MenuItem } from "./contextMenu";
import type { Dragged } from "./DragLayer";
import { refName, type Label } from "./labels";

type DropActions = Pick<CommitMenuActions, "run" | "switchTo" | "confirm" | "rebase"> & {
  push: (branch: string, remoteBranch: string) => void;
};

/** The choices after dropping a branch or commit on `target`. Empty when nothing can be done. */
export function dropMenu(
  repo: Repo,
  dragged: Dragged,
  target: Label,
  actions: DropActions,
): MenuItem[] {
  const { run, switchTo, confirm, rebase, push } = actions;
  const { path } = repo;
  const enabled = repo.operation === null;

  if (dragged.kind === "commit") {
    const { local } = target;
    if (!local) return [];
    const short = dragged.hash.slice(0, 7);
    return [
      {
        text: `Cherry pick ${short} into ${local}`,
        enabled,
        action: () =>
          onBranch(repo, local, switchTo, () =>
            run(`Cherry picking ${short}`, () => api.cherryPick(path, dragged.hash), "move"),
          ),
      },
      resetItem(repo, local, dragged.hash, `Reset ${local} to ${short}`, actions),
    ];
  }

  const source = dragged.label;
  if (refName(source) === refName(target)) return [];
  const sourceName = source.local ?? source.remote!;
  const targetName = target.local ?? target.remote ?? target.name;
  const items: MenuItem[] = [];
  const { local } = target;
  if (local) {
    items.push({
      text: `Merge ${sourceName} into ${local}`,
      enabled,
      action: () =>
        onBranch(repo, local, switchTo, () =>
          run(`Merging ${sourceName}`, () => api.merge(path, sourceName), "move"),
        ),
    });
  }
  const branch = source.local;
  if (!branch) return items;

  items.push(
    {
      text: `Rebase ${branch} onto ${targetName}`,
      enabled,
      action: () =>
        onBranch(repo, branch, switchTo, () =>
          run(`Rebasing onto ${targetName}`, () => api.rebaseOnto(path, targetName), "move"),
        ),
    },
    {
      text: `Interactive rebase ${branch} onto ${targetName}`,
      enabled,
      action: () =>
        onBranch(repo, branch, switchTo, () => rebase({ kind: "onto", name: targetName })),
    },
    { item: "Separator" },
  );
  const upstream = repo.branches.find((other) => other.name === local)?.upstream;
  const remote = target.remote ?? upstream;
  if (remote) {
    items.push({
      text: `Push ${branch} to ${remote}`,
      action: () =>
        confirm({
          title: `Push ${branch} to ${remote}?`,
          detail: `This adds the commits of ${branch} to ${remote} on the server for everyone who uses it. Undo can't take them back.`,
          action: "Push",
          onConfirm: () => push(branch, remote),
        }),
    });
  }
  items.push(resetItem(repo, branch, target.hash, `Reset ${branch} to this commit`, actions));
  return items;
}
