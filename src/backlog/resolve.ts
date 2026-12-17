/**
 * Finding backlogs (sprint-28-cv773z BL-007/BL-008)
 *
 * A backlog is named by a path, by a sprint ID, or by the sprint worktree the
 * caller is in (Rule S3a). Another sprint's backlog (for cross-sprint
 * dependencies) is looked up in its worktree first, then in the main
 * checkout's planning/, planning/active/ and planning/archive/<year>/.
 */

import { existsSync, readdirSync, readFileSync } from 'fs';
import { isAbsolute, join, resolve } from 'path';
import { sprintIdFromPath } from '../common/sprint-context.js';
import { backlogFromText } from './document.js';
import { statusOf } from './rules.js';
import { listItems } from './document.js';
import { BacklogOperationError } from './operations.js';
import type { CrossSprintLookup } from './rules.js';

export const SPRINT_ID = /^sprint-\d+-[a-z0-9]+$/;

/** Places a sprint's backlog can be, most current first */
export function backlogCandidates(root: string, sprintId: string, file = 'backlog.yaml'): string[] {
  const paths = [
    join(root, '.worktrees', sprintId, 'planning', sprintId, file),
    join(root, 'planning', sprintId, file),
    join(root, 'planning', 'active', sprintId, file),
  ];
  const archive = join(root, 'planning', 'archive');
  if (existsSync(archive)) {
    for (const year of readdirSync(archive)) paths.push(join(archive, year, sprintId, file));
  }
  return paths;
}

export function findSprintBacklog(root: string, sprintId: string, file = 'backlog.yaml'): string | null {
  return backlogCandidates(root, sprintId, file).find((p) => existsSync(p)) ?? null;
}

export interface BacklogTarget {
  /** Explicit path to a backlog file (absolute, or relative to cwd) */
  path?: string;
  sprintId?: string;
  /** Caller's working directory */
  cwd?: string;
}

/**
 * Resolve which backlog file is meant
 *
 * With a sprint ID or worktree, returns where the backlog is, or where it
 * belongs if it doesn't exist yet (the sprint's worktree when there is one).
 */
export function resolveBacklogPath(target: BacklogTarget, root: string, file = 'backlog.yaml'): { path: string; sprintId: string | null } {
  const cwd = target.cwd ?? process.cwd();
  if (target.path) {
    const path = isAbsolute(target.path) ? target.path : resolve(cwd, target.path);
    return { path, sprintId: sprintIdFromPath(path) ?? (target.sprintId?.trim() || null) };
  }
  let sprintId = target.sprintId?.trim() || null;
  const fromCwd = sprintIdFromPath(cwd);
  if (!sprintId) sprintId = fromCwd;
  if (!sprintId) {
    throw new BacklogOperationError('Name the backlog: pass a sprint ID or a path, or run this inside a sprint worktree');
  }
  if (!SPRINT_ID.test(sprintId)) throw new BacklogOperationError(`${sprintId} is not a sprint ID (sprint-<n>-<hash>)`);
  // Inside that sprint's worktree, its own copy wins
  if (fromCwd === sprintId) {
    const idx = cwd.indexOf(`.worktrees/${sprintId}`);
    const own = join(cwd.slice(0, idx + `.worktrees/${sprintId}`.length), 'planning', sprintId, file);
    if (existsSync(own) || existsSync(join(own, '..'))) return { path: own, sprintId };
  }
  const found = findSprintBacklog(root, sprintId, file);
  if (found) return { path: found, sprintId };
  const worktree = join(root, '.worktrees', sprintId);
  const home = existsSync(worktree) ? join(worktree, 'planning', sprintId, file) : join(root, 'planning', sprintId, file);
  return { path: home, sprintId };
}

/** Cross-sprint lookup that reads the other sprint's backlog with its own config */
export function makeCrossSprintLookup(root: string, section: unknown, file = 'backlog.yaml'): CrossSprintLookup {
  const cache = new Map<string, ReturnType<typeof backlogFromText> | null>();
  return (sprintId, itemId) => {
    if (!cache.has(sprintId)) {
      const path = findSprintBacklog(root, sprintId, file);
      let lb: ReturnType<typeof backlogFromText> | null = null;
      if (path) {
        try {
          lb = backlogFromText(readFileSync(path, 'utf-8'), path, { section });
        } catch {
          lb = null;
        }
      }
      cache.set(sprintId, lb);
    }
    const lb = cache.get(sprintId);
    if (!lb) return 'no-backlog';
    const item = listItems(lb).find((i) => i.id === itemId);
    if (!item) return null;
    const status = statusOf(lb.config, item);
    return { status, done: lb.config.doneStatuses.includes(status) };
  };
}
