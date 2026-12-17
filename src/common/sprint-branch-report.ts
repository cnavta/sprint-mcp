/**
 * Read-only report of sprint branches that can be deleted (BL-019)
 *
 * Squash-merged sprint branches are never "merged" in git's sense, so they
 * pile up. This report finds local and remote-tracking sprint branches whose
 * sprint is complete and merged into main, with nothing on the branch that is
 * missing from the merge, and prints the commands to delete them. It deletes
 * nothing: deleting branches stays with the human.
 */

import { getProjectRoot } from './project-config.js';
import { listSprintBranches, listWorktrees } from './git-utils.js';
import { checkMergedContent } from './sprint-merge-status.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';

export interface SprintBranchVerdict {
  /** Short ref, e.g. feature/sprint-24-abc-x or origin/feature/sprint-24-abc-x */
  ref: string;
  remote: boolean;
  sprintId: string;
  status: string;
  deletable: boolean;
  /** Why the branch is kept, or what makes it deletable */
  reason: string;
  /** Command for the human to run when deletable */
  command?: string;
}

/**
 * Assess every sprint branch
 *
 * @param sprints - Sprint index entries
 * @param mainRef - origin/main or main
 */
export function reportSprintBranches(
  sprints: SprintIndexEntry[],
  mainRef: string,
  root: string = getProjectRoot()
): SprintBranchVerdict[] {
  const checkedOut = new Set(listWorktrees().map((wt) => wt.branch));
  const verdicts: SprintBranchVerdict[] = [];

  for (const branch of listSprintBranches()) {
    const entry = sprints.find((s) => s.id === branch.sprintId);
    const base = { ref: branch.ref, remote: branch.remote, sprintId: branch.sprintId, status: entry?.status ?? 'unknown' };
    const keep = (reason: string) => verdicts.push({ ...base, deletable: false, reason });

    if (!entry) {
      keep('not in the sprint index');
      continue;
    }
    if (entry.status === 'cancelled') {
      keep('cancelled, never merged: delete only if its work is not needed');
      continue;
    }
    if (entry.status !== 'complete') {
      keep('sprint is active');
      continue;
    }
    const localName = branch.remote ? branch.ref.replace(/^[^/]+\//, '') : branch.ref;
    if (!branch.remote && checkedOut.has(localName)) {
      keep('checked out in a worktree: run cleanup-sprint first');
      continue;
    }
    const check = checkMergedContent(root, branch.sprintId, mainRef, branch.remote ? `refs/remotes/${branch.ref}` : `refs/heads/${branch.ref}`);
    if (!check) {
      keep(`complete, not merged into ${mainRef}`);
      continue;
    }
    if (check.differing.length > 0) {
      const shown = check.differing.slice(0, 5).join(', ');
      const more = check.differing.length > 5 ? ` … and ${check.differing.length - 5} more` : '';
      keep(`has changes not in the merge (${check.mergeCommit.slice(0, 7)}): ${shown}${more}`);
      continue;
    }
    const remoteName = branch.remote ? branch.ref.split('/')[0] : '';
    verdicts.push({
      ...base,
      deletable: true,
      reason: `merged into ${mainRef} (${check.mergeCommit.slice(0, 7)}), nothing missing`,
      // Squash merges are not ancestors of main, so -d would refuse; the content check above replaces it
      command: branch.remote ? `git push ${remoteName} --delete ${localName}` : `git branch -D ${branch.ref}`,
    });
  }
  return verdicts.sort((a, b) => Number(b.deletable) - Number(a.deletable) || a.ref.localeCompare(b.ref));
}

/** Human-readable report */
export function formatBranchReport(verdicts: SprintBranchVerdict[], mainRef: string): string {
  if (verdicts.length === 0) {
    return 'No sprint branches found.\n';
  }
  const deletable = verdicts.filter((v) => v.deletable);
  const kept = verdicts.filter((v) => !v.deletable);
  let text = `Sprint branches (merge state as of the last fetch of ${mainRef}). Nothing is deleted.\n\n`;
  if (deletable.length > 0) {
    text += `Safe to delete (${deletable.length}):\n`;
    for (const v of deletable) {
      text += `- ${v.ref} — ${v.reason}\n`;
    }
    text += `\nCommands for the human to run:\n${deletable.map((v) => `  ${v.command}`).join('\n')}\n`;
  } else {
    text += 'No sprint branches are safe to delete.\n';
  }
  if (kept.length > 0) {
    text += `\nKept (${kept.length}):\n`;
    for (const v of kept) {
      text += `- ${v.ref} (${v.status}) — ${v.reason}\n`;
    }
  }
  return text;
}
