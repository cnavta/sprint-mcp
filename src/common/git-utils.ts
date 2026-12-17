/**
 * Git Utility Functions
 *
 * Provides git operations for sprint workflow, including main branch baseline verification
 */

import { execSync, execFileSync } from 'child_process';
import { logger } from './logger.js';
import { getWorktreeDir } from './path-utils.js';
import { getProjectRoot } from './project-config.js';

/**
 * Result of main branch verification
 */
export interface MainBranchVerificationResult {
  exists: boolean;
  hasCommits: boolean;
  error?: string;
}

/**
 * Verify that the main branch exists and has at least one commit
 *
 * This ensures we have a stable baseline before creating sprint branches.
 * Addresses FOLLOW-002 from sprint-2.
 *
 * @returns Verification result with status and error details if any
 */
export function verifyMainBranch(): MainBranchVerificationResult {
  try {
    logger.info('Verifying main branch baseline...');

    // Check if main branch exists (locally or remotely)
    let mainExists = false;
    try {
      // Check for local main branch
      execSync('git rev-parse --verify main', { encoding: 'utf-8', stdio: 'pipe' });
      mainExists = true;
      logger.info('Found local main branch');
    } catch {
      // Check for remote main branch (origin/main)
      try {
        execSync('git rev-parse --verify origin/main', { encoding: 'utf-8', stdio: 'pipe' });
        mainExists = true;
        logger.info('Found remote main branch (origin/main)');
      } catch {
        logger.error('Main branch not found (checked both local and origin/main)');
        return {
          exists: false,
          hasCommits: false,
          error: 'Main branch does not exist. Please create main branch with at least one commit before starting a sprint.',
        };
      }
    }

    // If main exists, check if it has commits
    if (mainExists) {
      try {
        const commitCount = execSync('git rev-list --count main', { encoding: 'utf-8', stdio: 'pipe' }).trim();
        const count = parseInt(commitCount, 10);

        if (count === 0) {
          logger.error('Main branch exists but has no commits');
          return {
            exists: true,
            hasCommits: false,
            error: 'Main branch has no commits. Please create at least one commit on main before starting a sprint.',
          };
        }

        logger.info(`Main branch verified: ${count} commit(s) found`);
        return {
          exists: true,
          hasCommits: true,
        };
      } catch (err) {
        logger.error('Failed to count commits on main branch', err);
        return {
          exists: true,
          hasCommits: false,
          error: `Failed to verify commits on main branch: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }

    // Should not reach here, but handle as safety
    return {
      exists: false,
      hasCommits: false,
      error: 'Unknown error verifying main branch',
    };
  } catch (err) {
    logger.error('Unexpected error during main branch verification', err);
    return {
      exists: false,
      hasCommits: false,
      error: `Git command failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Check if a git worktree exists at the specified path
 *
 * @param path - Path to check for worktree
 * @returns true if worktree exists, false otherwise
 */
export function worktreeExists(path: string): boolean {
  try {
    const worktrees = execSync('git worktree list --porcelain', { encoding: 'utf-8', stdio: 'pipe' });

    // Parse worktree list and check if any worktree matches the path
    // Handle symlinks by comparing normalized paths
    const lines = worktrees.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('worktree ')) {
        const worktreePath = lines[i].substring('worktree '.length);
        // Use realpath comparison to handle symlinks
        try {
          const normalizedWorktree = execSync(`cd "${worktreePath}" && pwd -P`, { encoding: 'utf-8', stdio: 'pipe' }).trim();
          const normalizedPath = execSync(`cd "${path}" 2>/dev/null && pwd -P || echo "${path}"`, { encoding: 'utf-8', stdio: 'pipe' }).trim();
          if (normalizedWorktree === normalizedPath) {
            return true;
          }
        } catch {
          // If path doesn't exist or can't be normalized, do simple string comparison
          if (worktreePath === path) {
            return true;
          }
        }
      }
    }
    return false;
  } catch (err) {
    logger.error('Failed to check worktree status', err);
    return false;
  }
}

/**
 * Worktree information
 */
export interface WorktreeInfo {
  path: string;
  branch: string;
  commit: string;
}

/**
 * List all git worktrees
 *
 * @returns Array of worktree information
 */
export function listWorktrees(): WorktreeInfo[] {
  try {
    const output = execSync('git worktree list --porcelain', { encoding: 'utf-8', stdio: 'pipe' });
    const worktrees: WorktreeInfo[] = [];
    const lines = output.split('\n');

    let currentWorktree: Partial<WorktreeInfo> = {};
    for (const line of lines) {
      if (line.startsWith('worktree ')) {
        currentWorktree.path = line.substring('worktree '.length);
      } else if (line.startsWith('HEAD ')) {
        currentWorktree.commit = line.substring('HEAD '.length);
      } else if (line.startsWith('branch ')) {
        currentWorktree.branch = line.substring('branch '.length).replace('refs/heads/', '');
      } else if (line === '') {
        // Empty line indicates end of worktree entry
        if (currentWorktree.path && currentWorktree.commit) {
          worktrees.push({
            path: currentWorktree.path,
            branch: currentWorktree.branch || 'detached',
            commit: currentWorktree.commit,
          });
        }
        currentWorktree = {};
      }
    }

    logger.info(`Found ${worktrees.length} worktree(s)`);
    return worktrees;
  } catch (err) {
    logger.error('Failed to list worktrees', err);
    return [];
  }
}

/**
 * Create a new git worktree
 *
 * @param path - Path where worktree should be created
 * @param branchName - Name of the branch to create
 * @param baseRef - Commit-ish the new branch starts from. When omitted, git
 *   uses the main checkout's current HEAD (whatever branch it has checked
 *   out), so sprint callers should always pass one (see resolveSprintBase).
 * @returns true if successful, false otherwise
 */
export function createWorktree(path: string, branchName: string, baseRef?: string): boolean {
  try {
    logger.info(`Creating worktree at ${path} with branch ${branchName}${baseRef ? ` from ${baseRef}` : ''}`);
    const args = ['worktree', 'add', path, '-b', branchName];
    if (baseRef) {
      args.push(baseRef);
    }
    execFileSync('git', args, { encoding: 'utf-8', stdio: 'pipe', cwd: getProjectRoot() });
    logger.info(`Worktree created successfully: ${path}`);
    return true;
  } catch (err) {
    logger.error('Failed to create worktree', err);
    return false;
  }
}

/**
 * Remove a git worktree
 *
 * @param path - Path of worktree to remove
 * @param force - Force removal even if worktree has uncommitted changes
 * @returns true if successful, false otherwise
 */
export function removeWorktree(path: string, force: boolean = false): boolean {
  try {
    const forceFlag = force ? ' --force' : '';
    logger.info(`Removing worktree at ${path}${force ? ' (forced)' : ''}`);
    execSync(`git worktree remove "${path}"${forceFlag}`, { encoding: 'utf-8', stdio: 'pipe' });
    logger.info(`Worktree removed successfully: ${path}`);
    return true;
  } catch (err) {
    logger.error('Failed to remove worktree', err);
    return false;
  }
}

/**
 * Get the worktree path for a sprint ID
 *
 * @param sprintId - Sprint ID (e.g., "sprint-1-abc123")
 * @returns Absolute path to the sprint worktree
 * @deprecated Use getWorktreeDir() from path-utils.ts instead
 */
/**
 * Get worktree path - uses process.cwd() to keep worktrees with git repo
 * Note: Worktrees must stay in repo root, NOT under SPRINT_ROOT
 */
export function getWorktreePath(sprintId: string): string {
  // Delegate to centralized path utilities for multi-repo support
  // When SPRINT_ROOT is set, worktrees go in that repository
  // When SPRINT_ROOT is not set, worktrees go in process.cwd()
  return getWorktreeDir(sprintId);
}

/**
 * Get current git branch name
 *
 * @returns Current branch name or null if not in a git repository
 */
export function getCurrentBranch(): string | null {
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf-8', stdio: 'pipe' }).trim();
    return branch;
  } catch (err) {
    logger.error('Failed to get current branch', err);
    return null;
  }
}

/**
 * Base a new sprint branch starts from
 */
export interface SprintBase {
  /** Ref used as the start point (e.g. "origin/main" or "main") */
  ref: string;
  /** Full commit SHA of the start point */
  sha: string;
  /** Whether `git fetch origin main` succeeded before resolving */
  fetched: boolean;
  /** Non-fatal problem worth surfacing (e.g. fetch failed) */
  warning?: string;
}

/**
 * Run git in the project root, returning trimmed stdout or null on failure
 */
function gitOutput(args: string[], timeoutMs = 15_000): string | null {
  try {
    return execFileSync('git', args, {
      cwd: getProjectRoot(),
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: timeoutMs,
    }).trim();
  } catch {
    return null;
  }
}

/**
 * Resolve the start point for a sprint stacked on another sprint's branch
 * (R7, sprint-27-iicxrj BL-008). Only reads refs: the other sprint's branch
 * and worktree are never changed (Rule S3b).
 *
 * The local branch is preferred, because the other sprint's worktree commits
 * to it in this repository; `origin/<branch>` is used when there is no local
 * branch.
 *
 * @returns The base ref and its SHA, or null if the branch exists nowhere
 */
export function resolveStackBase(branch: string): SprintBase | null {
  const candidates: Array<[string, string]> = [
    [branch, `refs/heads/${branch}`],
    [`origin/${branch}`, `refs/remotes/origin/${branch}`],
  ];
  for (const [ref, fullRef] of candidates) {
    const sha = gitOutput(['rev-parse', '--verify', '--quiet', `${fullRef}^{commit}`]);
    if (sha) {
      logger.info(`Stack base: ${ref} @ ${sha}`);
      return { ref, sha, fetched: false };
    }
  }
  return null;
}

/**
 * Resolve the start point for a new sprint branch
 *
 * Sprints always branch from main, never from whatever the main checkout has
 * checked out (Protocol §2.2). When an `origin` remote exists, `origin/main`
 * is fetched first (failure is non-fatal and reported) and preferred;
 * otherwise local `main` is used.
 *
 * @returns The base ref and its SHA, or null if neither ref resolves
 */
export function resolveSprintBase(): SprintBase | null {
  let fetched = false;
  let warning: string | undefined;

  if (gitOutput(['remote', 'get-url', 'origin']) !== null) {
    fetched = gitOutput(['fetch', '--quiet', 'origin', 'main'], 60_000) !== null;
    if (!fetched) {
      warning = 'Could not fetch origin/main; using the last fetched origin/main (may be stale)';
      logger.warn(warning);
    }
    const sha = gitOutput(['rev-parse', '--verify', '--quiet', 'origin/main^{commit}']);
    if (sha) {
      logger.info(`Sprint base: origin/main @ ${sha}`);
      return { ref: 'origin/main', sha, fetched, warning };
    }
  }

  const sha = gitOutput(['rev-parse', '--verify', '--quiet', 'main^{commit}']);
  if (sha) {
    logger.info(`Sprint base: main @ ${sha}`);
    return { ref: 'main', sha, fetched, warning };
  }

  logger.error('Could not resolve a sprint base (neither origin/main nor main exists)');
  return null;
}

/**
 * Sprint numbers referenced by local and remote-tracking branch names
 *
 * Counts branches such as `feature/sprint-24-abc123-title` and
 * `origin/feature/sprint-24-abc123-title`, so a sprint whose worktree and
 * manifest are not present locally still reserves its number.
 *
 * @returns Sprint numbers found (may contain duplicates)
 */
export function listSprintBranchNumbers(): number[] {
  const out = gitOutput(['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/remotes']);
  if (!out) {
    return [];
  }
  const numbers: number[] = [];
  for (const ref of out.split('\n')) {
    const match = ref.match(/(?:^|\/)sprint-(\d+)-[a-z0-9]+/);
    if (match) {
      numbers.push(parseInt(match[1], 10));
    }
  }
  return numbers;
}

/**
 * Number of commits on main that `ref` does not contain
 *
 * Compares against `origin/main` when it exists (as of the last fetch; no
 * fetch is performed), otherwise local `main`.
 *
 * @param ref - Branch name or commit SHA
 * @returns Commit count, or null if either ref cannot be resolved
 */
export function commitsBehindMain(ref: string): number | null {
  const mainRef = gitOutput(['rev-parse', '--verify', '--quiet', 'origin/main^{commit}']) ? 'origin/main' : 'main';
  return commitsBehind(ref, mainRef);
}

/**
 * Number of commits on `upstream` that `ref` does not contain, or null when
 * either ref can't be resolved (used for stacked sprints, whose upstream is
 * their base sprint's branch until it merges)
 */
export function commitsBehind(ref: string, upstream: string): number | null {
  const out = gitOutput(['rev-list', '--count', `${ref}..${upstream}`]);
  if (out === null || !/^\d+$/.test(out)) {
    return null;
  }
  return parseInt(out, 10);
}

/**
 * A branch named for a sprint (e.g. feature/sprint-24-abc123-title)
 */
export interface SprintBranch {
  /** Short ref name, e.g. "feature/sprint-24-abc123-x" or "origin/feature/..." */
  ref: string;
  /** Sprint ID parsed from the ref, e.g. "sprint-24-abc123" */
  sprintId: string;
  /** Whether this is a remote-tracking ref */
  remote: boolean;
}

/**
 * List local and remote-tracking branches named for sprints
 *
 * @returns One entry per ref (a sprint may appear locally and remotely)
 */
export function listSprintBranches(): SprintBranch[] {
  const out = gitOutput(['for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes']);
  if (!out) {
    return [];
  }
  const branches: SprintBranch[] = [];
  for (const full of out.split('\n')) {
    const match = full.match(/(?:^|\/)(sprint-\d+-[a-z0-9]+)(?:-|$)/);
    if (!match) {
      continue;
    }
    const remote = full.startsWith('refs/remotes/');
    const ref = full.replace(/^refs\/(heads|remotes)\//, '');
    branches.push({ ref, sprintId: match[1], remote });
  }
  return branches;
}

/**
 * Read a file's content at a git ref without checking it out
 *
 * @param ref - Branch, tag, or commit
 * @param path - Repo-relative file path
 * @returns File content, or null if the ref or path does not exist
 */
export function readFileAtRef(ref: string, path: string): string | null {
  return gitOutput(['show', `${ref}:${path}`]);
}
