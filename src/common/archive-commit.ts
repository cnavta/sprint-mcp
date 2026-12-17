/**
 * Commit an archive move in the main checkout (sprint-27-iicxrj BL-005, D4)
 *
 * `archive-sprint` moves `planning/<id>/` to `planning/archive/<year>/<id>/`
 * in the main checkout. Without a commit the move drifts as an uncommitted
 * change. With `commit: true` the archive tools commit exactly the archive
 * paths (plus the knowledge base when extraction changed it) on the main
 * checkout's current branch. They never push, and they refuse when other
 * changes are already staged, so nothing unrelated is swept into the commit.
 */

import { execFileSync } from 'child_process';
import { logger } from './logger.js';

export interface ArchiveCommitResult {
  committed: boolean;
  /** Short SHA of the new commit */
  sha?: string;
  /** Branch the commit was made on (null when HEAD is detached) */
  branch?: string | null;
  /** Repo-relative paths included in the commit */
  paths?: string[];
  error?: string;
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf-8', stdio: 'pipe' }).trim();
}

/**
 * Files already staged in the main checkout. Archiving with `commit: true`
 * refuses when this is not empty.
 */
export function stagedPaths(root: string): string[] {
  try {
    const out = git(root, ['diff', '--cached', '--name-only']);
    return out ? out.split('\n') : [];
  } catch (error) {
    logger.debug('Could not list staged files', error);
    return [];
  }
}

/**
 * Explain why `commit: true` cannot be honored, or null when it can.
 * Checked before anything is moved.
 */
export function archiveCommitBlocker(root: string): string | null {
  try {
    git(root, ['rev-parse', '--verify', 'HEAD']);
  } catch {
    return 'The main checkout is not a git repository with at least one commit, so the move cannot be committed.';
  }
  const staged = stagedPaths(root);
  if (staged.length > 0) {
    const shown = staged.slice(0, 5).map((p) => `  - ${p}`).join('\n');
    const more = staged.length > 5 ? `\n  - … and ${staged.length - 5} more` : '';
    return (
      `The main checkout already has staged changes, which the archive commit would mix with the move:\n${shown}${more}\n` +
      'Commit or unstage them first, or archive without `commit`.'
    );
  }
  return null;
}

/**
 * Stage and commit exactly `paths` (repo-relative). Deleted and added files
 * under each path are included (`git add -A -- <paths>`), and the commit is
 * limited to the same paths.
 */
export function commitArchivePaths(root: string, paths: string[], message: string): ArchiveCommitResult {
  const unique = [...new Set(paths)].filter(Boolean);
  if (unique.length === 0) {
    return { committed: false, error: 'Nothing to commit' };
  }
  try {
    git(root, ['add', '-A', '--', ...unique]);
    const changed = git(root, ['diff', '--cached', '--name-only', '--', ...unique]);
    if (!changed) {
      return { committed: false, error: 'The archive paths have no changes to commit' };
    }
    git(root, ['commit', '-q', '-m', message, '--', ...unique]);
    const sha = git(root, ['rev-parse', '--short', 'HEAD']);
    let branch: string | null = null;
    try {
      branch = git(root, ['symbolic-ref', '--short', 'HEAD']);
    } catch {
      branch = null;
    }
    logger.info(`Committed archive move ${sha} on ${branch ?? 'detached HEAD'}`, { paths: unique });
    return { committed: true, sha, branch, paths: unique };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    logger.error('Archive commit failed', error);
    return { committed: false, error: msg };
  }
}

/** One line for tool output describing the commit result */
export function formatArchiveCommit(result: ArchiveCommitResult): string {
  if (result.committed) {
    return (
      `✅ Committed the move as ${result.sha} on ${result.branch ?? 'a detached HEAD'} ` +
      `(${result.paths?.length ?? 0} path(s); not pushed)`
    );
  }
  return `⚠️  The move was not committed: ${result.error}. Commit it in the main checkout by hand.`;
}
