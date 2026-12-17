/**
 * Merge status of sprints and safety of removing their worktrees
 *
 * Sprints are squash-merged, so branch ancestry cannot tell whether a sprint
 * has merged. A sprint counts as merged when main contains its manifest
 * (`planning/<id>/sprint-manifest.yaml`, `planning/active/<id>/...` or
 * `planning/archive/<year>/<id>/...`): the "merged copy" of R10.
 *
 * Used by cleanup-sprint (BL-005), check-sprint-status (BL-006) and the
 * archive tools (BL-003, BL-004).
 *
 * @module common/sprint-merge-status
 */

import { execFileSync } from 'child_process';
import { parse as parseYaml } from 'yaml';
import { logger } from './logger.js';
import { getProjectRoot } from './project-config.js';
import { isTerminalStatus } from './sprint-status.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';

/** Where main was read from when deciding merge status */
export interface MainRef {
  /** `origin/main` or `main` */
  ref: string;
  /** Whether `git fetch origin main` succeeded before reading */
  fetched: boolean;
}

/** A sprint manifest found on main */
export interface MergedCopy {
  /** Repo-relative path of the manifest on main */
  path: string;
  /** Status recorded in the merged manifest */
  status: string | null;
}

/** Git state of a sprint worktree */
export interface WorktreeGitState {
  /** Uncommitted (staged, unstaged or untracked) changes exist */
  uncommitted: boolean;
  /**
   * Commits on HEAD that no remote-tracking ref contains, or null when the
   * worktree could not be inspected
   */
  unpushedCommits: number | null;
}

/**
 * What a sprint worktree represents
 *
 * - merged: sprint complete and its manifest is on main
 * - cancelled: sprint cancelled (merged or not)
 * - complete-unmerged: sprint complete but main has no copy yet (e.g. PR open)
 * - active: sprint still counts toward the S3 limit
 * - unknown: worktree named for a sprint the index does not know
 */
export type WorktreeDisposition = 'merged' | 'cancelled' | 'complete-unmerged' | 'active' | 'unknown';

/** Assessment of whether a sprint worktree can be removed */
export interface SprintWorktreeAssessment {
  sprintId: string;
  worktreePath: string;
  status: string | null;
  disposition: WorktreeDisposition;
  mergedCopy: MergedCopy | null;
  git: WorktreeGitState;
  /** For merged sprints with commits on no remote: content comparison with the merge */
  mergedContent: MergedContentCheck | null;
  /** True when every safety condition for removal holds */
  removable: boolean;
  /** Failed conditions, each phrased for a human; empty when removable */
  reasons: string[];
}

function git(args: string[], cwd: string, timeoutMs = 15_000): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolve the ref that represents main, optionally fetching origin first
 *
 * @param options.fetch - Fetch `origin main` before resolving (default false)
 * @returns `origin/main` when it exists, else `main`, else null
 */
export function resolveMainRef(options: { fetch?: boolean } = {}): MainRef | null {
  const root = getProjectRoot();
  let fetched = false;
  if (options.fetch && git(['remote', 'get-url', 'origin'], root) !== null) {
    fetched = git(['fetch', '--quiet', 'origin', 'main'], root, 60_000) !== null;
    if (!fetched) {
      logger.warn('Could not fetch origin main; merge status uses the last fetched state');
    }
  }
  for (const ref of ['origin/main', 'main']) {
    if (git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], root) !== null) {
      return { ref, fetched };
    }
  }
  return null;
}

/**
 * Find a sprint's manifest on main
 *
 * @param sprintId - Sprint ID
 * @param mainRef - Ref to read (from resolveMainRef)
 * @returns The merged copy, or null when main has no manifest for the sprint
 */
export function findMergedManifest(sprintId: string, mainRef: string): MergedCopy | null {
  const root = getProjectRoot();
  const listing = git(['ls-tree', '-r', '--name-only', mainRef, '--', 'planning'], root);
  if (!listing) {
    return null;
  }
  const suffix = `/${sprintId}/sprint-manifest.yaml`;
  const path = listing
    .split('\n')
    .find((p) => p === `planning${suffix}` || p.endsWith(suffix));
  if (!path) {
    return null;
  }
  let status: string | null = null;
  const content = git(['show', `${mainRef}:${path}`], root);
  if (content) {
    try {
      status = (parseYaml(content) as { status?: string })?.status ?? null;
    } catch (error) {
      logger.warn(`Could not parse merged manifest ${mainRef}:${path}`, error);
    }
  }
  return { path, status };
}

/**
 * Inspect a worktree for work that removing it could lose
 *
 * Unpushed commits are commits on HEAD that no remote-tracking ref contains
 * (`git rev-list --count HEAD --not --remotes`), which also covers branches
 * that were never pushed. In a repository without remotes, they are commits
 * not on `mainRef` instead.
 */
export function inspectWorktree(worktreePath: string, mainRef: string | null = null): WorktreeGitState {
  const status = git(['status', '--porcelain'], worktreePath);
  const hasRemotes = (git(['remote'], worktreePath) ?? '').length > 0;
  const exclusion = hasRemotes ? ['--remotes'] : mainRef ? [mainRef] : [];
  const unpushed =
    exclusion.length > 0
      ? git(['rev-list', '--count', 'HEAD', '--not', ...exclusion], worktreePath)
      : null;
  return {
    uncommitted: status === null ? false : status.length > 0,
    unpushedCommits: unpushed === null ? null : Number.parseInt(unpushed, 10),
  };
}

/** Whether a merged sprint's branch work is all contained in main */
export interface MergedContentCheck {
  /** Commit on main that first added the sprint's manifest (the merge) */
  mergeCommit: string;
  /** Files the branch changed whose content differs from the merge commit */
  differing: string[];
}

/**
 * Check that everything a sprint branch changed is in its (squash) merge
 *
 * The merge commit is the first commit on main that added the sprint's
 * manifest. Every file the branch changed since its merge-base with that
 * commit must have the same content in `headRef` and in the merge commit;
 * otherwise the branch has work that was not merged (for example commits made
 * after the PR merged). Later changes on main do not matter.
 *
 * @param worktreePath - Directory to run git in
 * @param headRef - Commit or branch to check (default HEAD of that directory)
 * @returns null when the merge commit cannot be found
 */
export function checkMergedContent(
  worktreePath: string,
  sprintId: string,
  mainRef: string,
  headRef: string = 'HEAD'
): MergedContentCheck | null {
  const added = git(
    [
      'log',
      '--reverse',
      '--diff-filter=A',
      '--format=%H',
      mainRef,
      '--',
      `planning/${sprintId}/sprint-manifest.yaml`,
      `planning/active/${sprintId}/sprint-manifest.yaml`,
      `planning/archive/*/${sprintId}/sprint-manifest.yaml`,
    ],
    worktreePath
  );
  const mergeCommit = added?.split('\n')[0];
  if (!mergeCommit) {
    return null;
  }
  const base = git(['merge-base', headRef, mergeCommit], worktreePath);
  if (!base) {
    return null;
  }
  const changed = git(['diff', '--name-only', base, headRef], worktreePath);
  if (changed === null) {
    return null;
  }
  const files = changed.split('\n').filter(Boolean);
  if (files.length === 0) {
    return { mergeCommit, differing: [] };
  }
  const differing = git(['diff', '--name-only', mergeCommit, headRef, '--', ...files], worktreePath);
  if (differing === null) {
    return null;
  }
  return { mergeCommit, differing: differing.split('\n').filter(Boolean) };
}

/**
 * Classify a sprint worktree and decide whether it can be removed safely
 *
 * Removable when the worktree has no uncommitted changes and either:
 * - the sprint is complete, its manifest is on main, and everything the
 *   branch changed is in the merge commit (squash merges and deleted remote
 *   branches are fine); or
 * - the sprint is cancelled and the branch has no commits missing from every
 *   remote (they would survive only on the local branch).
 *
 * @param sprintId - Sprint ID the worktree belongs to
 * @param worktreePath - Absolute worktree path
 * @param entry - Index entry for the sprint, if known
 * @param mainRef - Ref representing main, or null when unavailable
 */
export function assessSprintWorktree(
  sprintId: string,
  worktreePath: string,
  entry: Pick<SprintIndexEntry, 'status'> | undefined,
  mainRef: string | null
): SprintWorktreeAssessment {
  const status = entry?.status ?? null;
  const mergedCopy = mainRef ? findMergedManifest(sprintId, mainRef) : null;
  const gitState = inspectWorktree(worktreePath, mainRef);

  let disposition: WorktreeDisposition;
  if (!entry) {
    disposition = 'unknown';
  } else if (status === 'cancelled') {
    disposition = 'cancelled';
  } else if (!isTerminalStatus(status)) {
    disposition = 'active';
  } else if (mergedCopy) {
    disposition = 'merged';
  } else {
    disposition = 'complete-unmerged';
  }

  const reasons: string[] = [];
  switch (disposition) {
    case 'unknown':
      reasons.push(`Sprint ${sprintId} is not in the sprint index`);
      break;
    case 'active':
      reasons.push(`Sprint ${sprintId} is still active (status: ${status})`);
      break;
    case 'complete-unmerged':
      reasons.push(
        mainRef
          ? `Sprint ${sprintId} is complete but not merged: ${mainRef} has no planning/.../${sprintId}/sprint-manifest.yaml (is its PR still open?)`
          : `Sprint ${sprintId} is complete but merge status is unknown: neither origin/main nor main exists`
      );
      break;
    default:
      break;
  }
  if (gitState.uncommitted) {
    reasons.push(`Worktree has uncommitted changes: ${worktreePath}`);
  }
  let mergedContent: MergedContentCheck | null = null;
  if (disposition === 'merged' && mainRef && (gitState.unpushedCommits ?? 1) > 0) {
    // The remote branch may be gone after a squash merge; judge by content
    mergedContent = checkMergedContent(worktreePath, sprintId, mainRef);
    if (!mergedContent) {
      reasons.push(`Could not find the merge of ${sprintId} on ${mainRef} to compare the branch with`);
    } else if (mergedContent.differing.length > 0) {
      const shown = mergedContent.differing.slice(0, 5).join(', ');
      const more = mergedContent.differing.length > 5 ? ` and ${mergedContent.differing.length - 5} more` : '';
      reasons.push(
        `Branch has changes that are not in the merge (${mergedContent.mergeCommit.slice(0, 7)}): ${shown}${more}`
      );
    }
  } else if (gitState.unpushedCommits === null) {
    reasons.push(`Could not determine unpushed commits in ${worktreePath}`);
  } else if (gitState.unpushedCommits > 0) {
    reasons.push(`Worktree has ${gitState.unpushedCommits} commit(s) not on any remote`);
  }

  return {
    sprintId,
    worktreePath,
    status,
    disposition,
    mergedCopy,
    git: gitState,
    mergedContent,
    removable: reasons.length === 0,
    reasons,
  };
}
