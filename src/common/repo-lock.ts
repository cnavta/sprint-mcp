/**
 * Repo-Level Advisory Lock
 *
 * Serializes repo-level sprint operations (sprint ID allocation + worktree
 * creation, sprint index read–modify–write, archive, cleanup) across
 * concurrent MCP sessions working on different sprints (Protocol rule S3c).
 *
 * Mechanism:
 * - Lock file `planning/.sprint.lock` created with O_CREAT|O_EXCL (`wx`), so
 *   exactly one process holds it at a time.
 * - The file records the holder (pid, host, acquiredAt, operation, token).
 * - Waiters retry with backoff until `timeoutMs`, then fail naming the holder.
 * - A lock whose holder pid is dead (same host) or that is older than
 *   `staleMs` is reclaimed and the reclaim is logged.
 * - Re-entrant within one async call chain (AsyncLocalStorage), so a locked
 *   operation can call other locked helpers without deadlocking.
 *
 * @module common/repo-lock
 */

import { AsyncLocalStorage } from 'async_hooks';
import { promises as fs } from 'fs';
import { hostname } from 'os';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { logger } from './logger.js';
import { getPlanningDir } from './project-config.js';

/** Lock file name inside the main checkout's planning/ directory */
export const REPO_LOCK_FILE = '.sprint.lock';

/** Default time to wait for the lock before failing */
export const DEFAULT_LOCK_TIMEOUT_MS = 30_000;

/** Default age after which a lock is considered abandoned */
export const DEFAULT_LOCK_STALE_MS = 10 * 60 * 1000;

/**
 * Contents of the lock file
 */
export interface RepoLockInfo {
  pid: number;
  host: string;
  acquiredAt: string;
  operation: string;
  token: string;
}

/**
 * Options for {@link withRepoLock}
 */
export interface RepoLockOptions {
  /** Maximum time to wait for the lock (default 30s) */
  timeoutMs?: number;
  /** Age after which a held lock is treated as stale (default 10 min) */
  staleMs?: number;
  /** Initial retry delay; doubles up to 100ms (default 25ms) */
  retryDelayMs?: number;
  /** Override lock path (tests); defaults to planning/.sprint.lock */
  lockPath?: string;
}

/**
 * Error thrown when the lock cannot be acquired within the timeout
 */
export class RepoLockTimeoutError extends Error {
  constructor(
    public readonly operation: string,
    public readonly holder: RepoLockInfo | null,
    timeoutMs: number
  ) {
    const who = holder
      ? `held by pid ${holder.pid} on ${holder.host} for "${holder.operation}" since ${holder.acquiredAt}`
      : 'holder unknown';
    super(
      `Timed out after ${timeoutMs}ms waiting for repo lock for "${operation}" (${who}). ` +
        `If no other sprint-mcp operation is running, remove planning/${REPO_LOCK_FILE} and retry.`
    );
    this.name = 'RepoLockTimeoutError';
  }
}

/** Lock paths held by the current async call chain (for re-entrancy) */
const heldLocks = new AsyncLocalStorage<Set<string>>();

/**
 * Resolve the default lock path (main checkout's planning directory)
 */
export function getRepoLockPath(): string {
  return join(getPlanningDir(), REPO_LOCK_FILE);
}

/**
 * Read and parse a lock file, or null if missing/unreadable
 */
async function readLockInfo(lockPath: string): Promise<RepoLockInfo | null> {
  try {
    return JSON.parse(await fs.readFile(lockPath, 'utf-8')) as RepoLockInfo;
  } catch {
    return null;
  }
}

/**
 * Whether a process with this pid is running on this host
 */
function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: exists but owned by another user
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Grace period before an unreadable lock file counts as abandoned */
const UNREADABLE_GRACE_MS = 2_000;

/**
 * Determine whether a lock is stale (abandoned)
 */
async function isStale(lockPath: string, info: RepoLockInfo | null, staleMs: number): Promise<boolean> {
  if (!info) {
    // Unreadable: either a holder is mid-write (fresh file) or crashed mid-write
    try {
      const { mtimeMs } = await fs.stat(lockPath);
      return Date.now() - mtimeMs > UNREADABLE_GRACE_MS;
    } catch {
      return false; // Lock vanished; caller simply retries
    }
  }
  const age = Date.now() - new Date(info.acquiredAt).getTime();
  if (Number.isNaN(age) || age > staleMs) {
    return true;
  }
  return info.host === hostname() && !isPidAlive(info.pid);
}

/**
 * Try once to create the lock file exclusively
 *
 * @returns true if acquired, false if another holder exists
 */
async function tryAcquire(lockPath: string, info: RepoLockInfo): Promise<boolean> {
  try {
    await fs.writeFile(lockPath, JSON.stringify(info, null, 2), { flag: 'wx' });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') {
      return false;
    }
    throw err;
  }
}

/**
 * Remove a stale lock, but only if it is still the same stale lock we inspected
 */
async function reclaimStale(lockPath: string, stale: RepoLockInfo | null): Promise<void> {
  const current = await readLockInfo(lockPath);
  if (current?.token !== stale?.token) {
    // Lock changed hands since we looked; do not remove someone else's lock
    return;
  }
  try {
    await fs.unlink(lockPath);
    logger.warn(
      `Reclaimed stale repo lock ${lockPath}` +
        (stale ? ` (pid ${stale.pid} on ${stale.host}, "${stale.operation}", since ${stale.acquiredAt})` : ' (unreadable)')
    );
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw err;
    }
  }
}

/**
 * Release the lock if we still own it
 */
async function release(lockPath: string, token: string): Promise<void> {
  const current = await readLockInfo(lockPath);
  if (current?.token !== token) {
    logger.warn(`Repo lock ${lockPath} no longer owned by this operation; not removing`);
    return;
  }
  try {
    await fs.unlink(lockPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.error(`Failed to release repo lock ${lockPath}`, err);
    }
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `fn` while holding the repo-level lock
 *
 * The lock is always released when `fn` settles, including when it throws.
 * Nested calls within the same async call chain re-use the held lock.
 *
 * @param operation - Human-readable name recorded in the lock (e.g. "start-sprint")
 * @param fn - Work to perform under the lock
 * @param options - Timeout, staleness, and path overrides
 * @returns The value returned by `fn`
 * @throws RepoLockTimeoutError if the lock cannot be acquired in time
 *
 * @example
 * ```typescript
 * const id = await withRepoLock('start-sprint', async () => allocateSprintId());
 * ```
 */
export async function withRepoLock<T>(
  operation: string,
  fn: () => Promise<T>,
  options: RepoLockOptions = {}
): Promise<T> {
  const lockPath = options.lockPath ?? getRepoLockPath();
  const timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS;
  const staleMs = options.staleMs ?? DEFAULT_LOCK_STALE_MS;
  let delay = options.retryDelayMs ?? 25;

  const held = heldLocks.getStore();
  if (held?.has(lockPath)) {
    logger.debug(`Repo lock already held in this call chain; running "${operation}" re-entrantly`);
    return fn();
  }

  const info: RepoLockInfo = {
    pid: process.pid,
    host: hostname(),
    acquiredAt: new Date().toISOString(),
    operation,
    token: randomUUID(),
  };

  await fs.mkdir(join(lockPath, '..'), { recursive: true });

  const deadline = Date.now() + timeoutMs;
  let lastHolder: RepoLockInfo | null = null;

  for (;;) {
    info.acquiredAt = new Date().toISOString();
    if (await tryAcquire(lockPath, info)) {
      break;
    }

    lastHolder = await readLockInfo(lockPath);
    if (await isStale(lockPath, lastHolder, staleMs)) {
      await reclaimStale(lockPath, lastHolder);
      continue;
    }

    if (Date.now() >= deadline) {
      throw new RepoLockTimeoutError(operation, lastHolder, timeoutMs);
    }
    await sleep(Math.min(delay, Math.max(0, deadline - Date.now())));
    delay = Math.min(delay * 2, 100);
  }

  logger.debug(`Acquired repo lock for "${operation}"`);
  try {
    const next = new Set(held ?? []);
    next.add(lockPath);
    return await heldLocks.run(next, fn);
  } finally {
    await release(lockPath, info.token);
    logger.debug(`Released repo lock for "${operation}"`);
  }
}
