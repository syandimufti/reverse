import type { ConflictedFile, Repo, Side } from "./api";
import { highlightLines } from "./highlight";

export type Lines = { text: string[]; html: string[] | null };
export type Block =
  | { kind: "text"; lines: Lines }
  | { kind: "conflict"; index: number; current: Lines; incoming: Lines };
export type ConflictBlock = Extract<Block, { kind: "conflict" }>;

/** What to keep of one conflict. `order` lists the used sides, first used first. */
export type Choice = { order: Side[]; current: number[]; incoming: number[]; edited: string | null };

export const UNDECIDED: Choice = { order: [], current: [], incoming: [], edited: null };

const splitLines = (text: string) => {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
};

/** Splits a conflicted file into blocks, highlighted the way each side reads as a whole. */
export function buildBlocks(
  { sections }: NonNullable<ConflictedFile["text"]>,
  path: string,
): Block[] {
  const sideLines = (side: Side) =>
    sections.map((section) => splitLines(section.kind === "text" ? section.text : section[side]));
  const current = sideLines("current");
  const incoming = sideLines("incoming");
  const currentHtml = highlightLines(current.flat().join("\n"), path);
  const incomingHtml = highlightLines(incoming.flat().join("\n"), path);
  let [currentStart, incomingStart, index] = [0, 0, 0];
  return sections.map((section, position) => {
    const [a, b] = [current[position], incoming[position]];
    const currentLines = {
      text: a,
      html: currentHtml && currentHtml.slice(currentStart, currentStart + a.length),
    };
    const incomingLines = {
      text: b,
      html: incomingHtml && incomingHtml.slice(incomingStart, incomingStart + b.length),
    };
    currentStart += a.length;
    incomingStart += b.length;
    return section.kind === "text"
      ? { kind: "text", lines: currentLines }
      : { kind: "conflict", index: index++, current: currentLines, incoming: incomingLines };
  });
}

export const isDecided = (choice: Choice) => choice.order.length > 0 || choice.edited !== null;

export const isWholeSide = (choice: Choice, side: Side, lines: Lines) =>
  choice.order.includes(side) && choice[side].length === lines.text.length;

const withSide = (choice: Choice, side: Side, taken: number[], used: boolean): Choice => {
  const others = choice.order.filter((other) => other !== side);
  const order = !used ? others : choice.order.includes(side) ? choice.order : [...others, side];
  return { ...choice, order, [side]: taken };
};

export const setSide = (choice: Choice, side: Side, lines: Lines, used: boolean) =>
  withSide(choice, side, used ? lines.text.map((_, line) => line) : [], used);

export function toggleLine(choice: Choice, side: Side, line: number) {
  const taken = choice[side].includes(line)
    ? choice[side].filter((other) => other !== line)
    : [...choice[side], line].sort((a, b) => a - b);
  return withSide(choice, side, taken, taken.length > 0);
}

export const takenLines = ({ order, ...taken }: Choice) =>
  order.flatMap((side) => taken[side].map((line) => ({ side, line })));

export function resolutionOf(block: ConflictBlock, choice: Choice) {
  if (choice.edited !== null) return choice.edited;
  return takenLines(choice)
    .map(({ side, line }) => `${block[side].text[line]}\n`)
    .join("");
}

export type SideName = { name: string; hash: string | null };

/** Names both sides of the action that stopped, such as the two branches of a merge. */
export function sidesOf(repo: Repo): Record<Side, SideName> {
  const { operation, head, branch } = repo;
  const branches = [...repo.branches, ...repo.remoteBranches];
  const nameOf = (commit: string) => branches.find(({ hash }) => hash === commit)?.name;
  const onto = operation?.kind === "rebase" ? operation.onto : null;
  const current = {
    name: branch ?? (onto && (nameOf(onto) ?? onto.slice(0, 7))) ?? "detached HEAD",
    hash: head,
  };
  if (!operation) return { current, incoming: { name: "stashed changes", hash: null } };
  if (operation.kind !== "merge") {
    const subject = repo.commits.find(({ hash }) => hash === operation.commit)?.subject;
    return { current, incoming: { name: subject ?? "incoming commit", hash: operation.commit } };
  }
  const { commit } = operation;
  const mentioned = branches.find(
    ({ hash, name }) => hash === commit && operation.message.includes(`'${name}'`),
  );
  const name = mentioned?.name ?? nameOf(commit) ?? "incoming commit";
  return { current, incoming: { name, hash: commit } };
}

const ATTEMPTS = { merge: "merging into", rebase: "rebasing", cherryPick: "cherry picking into", revert: "reverting on" };

export function conflictSummary({ status, operation, branch }: Repo) {
  const count = status.conflicted.length;
  const files = count === 1 ? "1 file conflict" : `${count} file conflicts`;
  if (!operation) return `${files} in your working folder`;
  const target = operation.kind === "rebase" ? operation.branch : (branch ?? "HEAD");
  return `${files} found when ${ATTEMPTS[operation.kind]} ${target}`;
}
