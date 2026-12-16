/**
 * Sprint Context Resolution (Protocol rule S3a)
 *
 * With several sprints active at once, tools that act on one sprint need to
 * know which sprint the calling session is bound to. A session is bound to the
 * sprint whose worktree (`.worktrees/sprint-<id>/`) contains its working
 * directory.
 *
 * The MCP server runs as its own process, usually started in the main
 * checkout, so its `process.cwd()` rarely reflects where the agent is working.
 * Agents therefore pass their working directory as the optional `cwd`
 * argument. Resolution order:
 *
 * 1. Explicit `sprintId` argument
 * 2. Sprint worktree containing the agent-supplied `cwd`
 * 3. Sprint worktree containing the server's `process.cwd()`
 * 4. The only active sprint, when exactly one is active (unambiguous)
 * 5. Otherwise unresolved, with the active sprints listed (never a guess)
 *
 * @module common/sprint-context
 */

import { logger } from './logger.js';
import { loadSprintIndex } from './sprint-index-manager.js';
import { isActiveStatus } from './sprint-status.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';

/** How a sprint ID was resolved */
export type SprintIdSource = 'explicit' | 'cwd' | 'server-cwd' | 'single-active';

/** Result of {@link resolveSprintId} */
export type SprintIdResolution =
  | { ok: true; sprintId: string; source: SprintIdSource }
  | { ok: false; reason: string; active: SprintIndexEntry[] };

const WORKTREE_SPRINT_PATTERN = /[\\/]\.worktrees[\\/](sprint-\d+-[a-z0-9]+)(?:[\\/]|$)/;

/**
 * Extract the sprint ID from a path inside a sprint worktree
 *
 * @param path - Absolute or relative path
 * @returns Sprint ID, or null if the path is not inside `.worktrees/sprint-*`
 *
 * @example
 * sprintIdFromPath('/repo/.worktrees/sprint-7-abc123/src') // 'sprint-7-abc123'
 */
export function sprintIdFromPath(path: string | undefined | null): string | null {
  if (!path) {
    return null;
  }
  return path.match(WORKTREE_SPRINT_PATTERN)?.[1] ?? null;
}

/**
 * Format active sprints for an error message
 */
export function formatActiveSprintList(active: SprintIndexEntry[]): string {
  if (active.length === 0) {
    return 'No sprints are active.';
  }
  return (
    'Active sprints:\n' +
    active
      .map((s) => `- ${s.id}: ${s.title} (${s.status})${s.worktreePath ? ` — ${s.worktreePath}` : ''}`)
      .join('\n')
  );
}

/**
 * Resolve which sprint a tool call refers to
 *
 * @param args - Tool arguments; reads `sprintId` and `cwd`
 * @returns The resolved sprint ID and how it was found, or why it could not be
 */
export async function resolveSprintId(
  args: Record<string, unknown> | undefined
): Promise<SprintIdResolution> {
  const explicit = typeof args?.sprintId === 'string' ? args.sprintId.trim() : '';
  if (explicit) {
    return { ok: true, sprintId: explicit, source: 'explicit' };
  }

  const fromCwd = sprintIdFromPath(typeof args?.cwd === 'string' ? args.cwd : undefined);
  if (fromCwd) {
    logger.info(`Inferred sprint ${fromCwd} from caller cwd`);
    return { ok: true, sprintId: fromCwd, source: 'cwd' };
  }

  const fromServerCwd = sprintIdFromPath(process.cwd());
  if (fromServerCwd) {
    logger.info(`Inferred sprint ${fromServerCwd} from server cwd`);
    return { ok: true, sprintId: fromServerCwd, source: 'server-cwd' };
  }

  let active: SprintIndexEntry[] = [];
  try {
    active = (await loadSprintIndex()).sprints.filter((s) => isActiveStatus(s.status));
  } catch (error) {
    logger.warn('Could not load sprint index while resolving sprint ID', error);
  }

  if (active.length === 1) {
    logger.info(`Inferred sprint ${active[0].id} as the only active sprint`);
    return { ok: true, sprintId: active[0].id, source: 'single-active' };
  }

  const reason =
    active.length === 0
      ? 'no sprintId given and no active sprint to infer from'
      : `no sprintId given and ${active.length} sprints are active; pass sprintId, or cwd from inside a sprint worktree`;
  return { ok: false, reason, active };
}

/**
 * Describe how a sprint was resolved, for tool responses
 */
export function describeSprintIdSource(source: SprintIdSource): string {
  switch (source) {
    case 'explicit':
      return 'explicit sprintId';
    case 'cwd':
      return 'inferred from caller working directory';
    case 'server-cwd':
      return 'inferred from server working directory';
    case 'single-active':
      return 'inferred as the only active sprint';
  }
}
