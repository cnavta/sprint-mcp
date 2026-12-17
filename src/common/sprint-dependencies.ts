/**
 * Sprint dependencies and stacked sprints (R7; sprint-27-iicxrj BL-006, BL-007, BL-010)
 *
 * Manifest fields:
 * - `dependsOn`: sprint IDs whose work this sprint needs. The sprint can't be
 *   handed off until each of them is merged into main.
 * - `baseSprint` / `baseBranch`: set only for a stacked sprint, whose branch
 *   started from another sprint's branch instead of main (human-approved).
 *   The base sprint is always listed in `dependsOn`. After the base sprint
 *   merges, the stacked branch is rebased onto main with
 *   `git rebase --onto <main> <baseCommit>`.
 *
 * Validation here never throws and only produces warnings, so an old or
 * hand-edited manifest never blocks index regeneration.
 */

import { execFileSync } from 'child_process';
import { logger } from './logger.js';
import { getProjectRoot } from './path-utils.js';
import { findMergedManifest, resolveMainRef } from './sprint-merge-status.js';
import { buildSprintIndex } from './sprint-index-manager.js';
import type { SprintIndex, SprintIndexEntry, ValidationIssue } from '../types/sprint-index.js';
import type { SprintManifest, SprintStatus } from '../types/sprint.js';

export const SPRINT_ID_PATTERN = /^sprint-\d+-[a-z0-9]+$/;

/** True when the value is absent or a list of sprint IDs */
export function isValidDependsOn(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every((v) => typeof v === 'string' && SPRINT_ID_PATTERN.test(v.trim())));
}

/** The usable sprint IDs of a dependsOn value (invalid entries dropped, de-duplicated) */
export function dependsOnOf(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const ids = value.filter((v): v is string => typeof v === 'string').map((v) => v.trim());
  return [...new Set(ids.filter((v) => SPRINT_ID_PATTERN.test(v)))];
}

/**
 * Find dependency cycles. Returns each cycle once, as the list of sprint IDs
 * in order, starting from its smallest ID.
 */
export function findDependencyCycles(graph: Map<string, string[]>): string[][] {
  const cycles = new Map<string, string[]>();
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];

  const visit = (id: string) => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const dep of graph.get(id) ?? []) {
      if (!graph.has(dep)) continue;
      if (state.get(dep) === 'visiting') {
        const cycle = stack.slice(stack.indexOf(dep));
        const start = cycle.indexOf([...cycle].sort()[0]);
        const normalized = [...cycle.slice(start), ...cycle.slice(0, start)];
        cycles.set(normalized.join('>'), normalized);
      } else if (!state.has(dep)) {
        visit(dep);
      }
    }
    stack.pop();
    state.set(id, 'done');
  };

  for (const id of [...graph.keys()].sort()) {
    if (!state.has(id)) visit(id);
  }
  return [...cycles.values()];
}

/**
 * Index validation for dependsOn, baseSprint and baseBranch (BL-006).
 * Appends warnings only.
 */
export function validateDependencies(index: SprintIndex, warnings: ValidationIssue[]): void {
  if (!Array.isArray(index.sprints)) {
    return;
  }
  const known = new Set(index.sprints.map((s) => s.id));
  const graph = new Map<string, string[]>();

  for (const entry of index.sprints) {
    if (!isValidDependsOn(entry.dependsOn)) {
      warnings.push({
        severity: 'warning',
        code: 'INVALID_DEPENDS_ON',
        message: `Sprint ${entry.id} has an invalid dependsOn value (expected a list of sprint IDs); invalid entries are ignored`,
        sprintId: entry.id,
      });
    }
    const deps = dependsOnOf(entry.dependsOn);
    graph.set(entry.id, deps);

    for (const dep of deps) {
      if (dep === entry.id) {
        warnings.push({
          severity: 'warning',
          code: 'SELF_DEPENDENCY',
          message: `Sprint ${entry.id} lists itself in dependsOn`,
          sprintId: entry.id,
        });
      } else if (!known.has(dep)) {
        warnings.push({
          severity: 'warning',
          code: 'UNKNOWN_DEPENDENCY',
          message: `Sprint ${entry.id} depends on ${dep}, which is not in the sprint index`,
          sprintId: entry.id,
          context: { dependency: dep },
        });
      }
    }

    if (entry.baseSprint !== undefined || entry.baseBranch !== undefined) {
      if (!entry.baseSprint || !entry.baseBranch) {
        warnings.push({
          severity: 'warning',
          code: 'INCOMPLETE_STACK_BASE',
          message: `Sprint ${entry.id} is stacked but needs both baseSprint and baseBranch`,
          sprintId: entry.id,
        });
      }
      if (entry.baseSprint && !deps.includes(entry.baseSprint)) {
        warnings.push({
          severity: 'warning',
          code: 'BASE_SPRINT_NOT_IN_DEPENDS_ON',
          message: `Sprint ${entry.id} is stacked on ${entry.baseSprint} but does not list it in dependsOn`,
          sprintId: entry.id,
          context: { baseSprint: entry.baseSprint },
        });
      }
    }
  }

  for (const cycle of findDependencyCycles(graph)) {
    if (cycle.length === 1) continue; // reported as SELF_DEPENDENCY
    warnings.push({
      severity: 'warning',
      code: 'DEPENDENCY_CYCLE',
      message: `Sprints depend on each other in a cycle: ${[...cycle, cycle[0]].join(' → ')}`,
      sprintId: cycle[0],
      context: { cycle },
    });
  }
}

// ---------------------------------------------------------------------------
// Dependency state (BL-007)
// ---------------------------------------------------------------------------

/**
 * - merged: main contains the dependency's planning directory with a
 *   terminal status (squash merges count)
 * - complete-not-merged: complete, but its PR has not merged
 * - active: still being worked on
 * - cancelled: cancelled and not merged; its work will not arrive
 * - unknown: not in the index
 */
export type DependencyState = 'merged' | 'complete-not-merged' | 'active' | 'cancelled' | 'unknown';

export interface DependencyStatus {
  sprintId: string;
  state: DependencyState;
  /** Status from the index, when known */
  status?: string;
  /** True when this dependency is the base of a stacked sprint */
  isBase: boolean;
}

export interface StackStatus {
  baseSprint: string;
  baseBranch: string;
  /** Whether the base sprint has merged into main */
  baseMerged: boolean;
  /**
   * Whether the stacked branch contains the main ref (it has been rebased
   * onto main after the base merged). null when it could not be checked.
   */
  rebasedOntoMain: boolean | null;
  /** The commit the stacked branch started from (for rebase --onto) */
  baseCommit?: string;
  /** Command that rebases the stacked branch onto main, when needed */
  rebaseCommand?: string;
}

export interface SprintDependencyReport {
  sprintId: string;
  /** Ref the merge checks used (origin/main or main); null when neither exists */
  mainRef: string | null;
  dependencies: DependencyStatus[];
  stack: StackStatus | null;
  /** Human-readable reasons the sprint can't be handed off; empty when it can */
  unmet: string[];
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf-8', stdio: 'pipe' }).trim();
}

/** True when `ancestor` is an ancestor of (or equal to) `ref` */
function isAncestor(root: string, ancestor: string, ref: string): boolean | null {
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', ancestor, ref], { cwd: root, stdio: 'pipe' });
    return true;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 1) return false;
    logger.debug(`merge-base --is-ancestor ${ancestor} ${ref} failed`, error);
    return null;
  }
}

function refExists(root: string, ref: string): boolean {
  try {
    git(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** State of one dependency */
export function dependencyState(
  depId: string,
  index: SprintIndex,
  mainRef: string | null
): { state: DependencyState; status?: string } {
  const entry = index.sprints.find((s) => s.id === depId);
  if (mainRef) {
    const merged = findMergedManifest(depId, mainRef);
    if (merged && (merged.status === 'complete' || merged.status === 'cancelled')) {
      return { state: 'merged', status: entry?.status ?? merged.status };
    }
  }
  if (!entry) {
    return { state: 'unknown' };
  }
  if (entry.status === 'cancelled') return { state: 'cancelled', status: entry.status };
  if (entry.status === 'complete') return { state: 'complete-not-merged', status: entry.status };
  return { state: 'active', status: entry.status };
}

/**
 * The ref of the sprint's branch to check: its worktree HEAD when the
 * worktree exists, else the local branch, else origin/<branch>.
 */
function sprintBranchRef(root: string, entry: SprintIndexEntry): string | null {
  if (entry.worktreePath) {
    try {
      const wt = entry.worktreePath.startsWith('/') ? entry.worktreePath : `${root}/${entry.worktreePath}`;
      return git(wt, ['rev-parse', 'HEAD']);
    } catch {
      // fall through to the branch name
    }
  }
  if (entry.branch && refExists(root, entry.branch)) return entry.branch;
  if (entry.branch && refExists(root, `origin/${entry.branch}`)) return `origin/${entry.branch}`;
  return null;
}

const STATE_GUIDANCE: Record<Exclude<DependencyState, 'merged'>, string> = {
  'complete-not-merged': 'is complete but its PR has not merged into main yet',
  active: 'is still in progress',
  cancelled: 'was cancelled, so its work will not arrive: the human decides whether to remove it from dependsOn or cancel this sprint',
  unknown: 'is not in the sprint index: run regenerate-sprint-index, or the human removes it from dependsOn',
};

/**
 * Dependency report for a sprint (BL-007). Sprints without dependsOn or a
 * stack base get an empty report with no unmet conditions.
 */
export function assessSprintDependencies(
  entry: SprintIndexEntry,
  index: SprintIndex,
  options: { root?: string; mainRef?: string | null; fetch?: boolean } = {}
): SprintDependencyReport {
  const root = options.root ?? getProjectRoot();
  const deps = dependsOnOf(entry.dependsOn);
  if (entry.baseSprint && !deps.includes(entry.baseSprint)) {
    deps.push(entry.baseSprint);
  }
  const report: SprintDependencyReport = {
    sprintId: entry.id,
    mainRef: null,
    dependencies: [],
    stack: null,
    unmet: [],
  };
  if (deps.length === 0) {
    return report;
  }

  const mainRef =
    options.mainRef !== undefined ? options.mainRef : (resolveMainRef({ fetch: options.fetch ?? false })?.ref ?? null);
  report.mainRef = mainRef;

  for (const depId of deps) {
    if (depId === entry.id) continue;
    const { state, status } = dependencyState(depId, index, mainRef);
    report.dependencies.push({ sprintId: depId, state, status, isBase: depId === entry.baseSprint });
    if (state !== 'merged') {
      report.unmet.push(`${depId} ${STATE_GUIDANCE[state]}`);
    }
  }

  if (entry.baseSprint && entry.baseBranch) {
    const baseDep = report.dependencies.find((d) => d.sprintId === entry.baseSprint);
    const baseMerged = baseDep?.state === 'merged';
    const stack: StackStatus = {
      baseSprint: entry.baseSprint,
      baseBranch: entry.baseBranch,
      baseMerged,
      rebasedOntoMain: null,
      baseCommit: entry.baseCommit,
    };
    if (baseMerged && mainRef) {
      const ref = sprintBranchRef(root, entry);
      stack.rebasedOntoMain = ref ? isAncestor(root, mainRef, ref) : null;
      if (stack.rebasedOntoMain !== true) {
        stack.rebaseCommand = entry.baseCommit
          ? `git rebase --onto ${mainRef} ${entry.baseCommit}`
          : `git rebase ${mainRef}`;
        report.unmet.push(
          `the branch is stacked on ${entry.baseSprint}, which has merged: rebase it onto ${mainRef} ` +
            `(\`${stack.rebaseCommand}\` in the worktree), then set baseCommit to the new base`
        );
      }
    }
    report.stack = stack;
  }

  return report;
}

const STATE_LABEL: Record<DependencyState, string> = {
  merged: '✅ merged into main',
  'complete-not-merged': '⏳ complete, PR not merged',
  active: '🔄 in progress',
  cancelled: '❌ cancelled',
  unknown: '❓ not in the index',
};

/** Lines for check-sprint-status (BL-009); empty when the sprint has no dependencies */
export function formatDependencyReport(report: SprintDependencyReport, indent = '  '): string {
  if (report.dependencies.length === 0 && !report.stack) {
    return '';
  }
  let text = '';
  if (report.stack) {
    text += `${indent}Stacked on: ${report.stack.baseSprint} (branch ${report.stack.baseBranch})\n`;
  }
  text += `${indent}Depends on:\n`;
  for (const dep of report.dependencies) {
    const status = dep.status ? ` (${dep.status})` : '';
    text += `${indent}  - ${dep.sprintId}${status}: ${STATE_LABEL[dep.state]}${dep.isBase ? ' [base]' : ''}\n`;
  }
  if (report.stack?.rebaseCommand) {
    text += `${indent}⚠️  Base sprint merged: rebase onto main in the worktree with \`${report.stack.rebaseCommand}\`, then set baseCommit to the new base in the manifest\n`;
  } else if (report.stack && report.stack.baseMerged && report.stack.rebasedOntoMain) {
    text += `${indent}✅ Rebased onto main after the base sprint merged\n`;
  }
  text += report.unmet.length === 0 ? `${indent}✅ Dependencies met: can be handed off\n` : `${indent}⏸️  Handoff waits for: ${report.unmet.length} unmet dependenc${report.unmet.length === 1 ? 'y' : 'ies'}\n`;
  return text;
}

/** Refusal text for the handoff gate (BL-010) */
export function formatUnmetDependencies(report: SprintDependencyReport, action: string): string {
  return (
    `❌ Sprint ${report.sprintId}: cannot ${action} while its dependencies are unmet (R7):\n` +
    report.unmet.map((u) => `- ${u}`).join('\n') +
    `\n\nA sprint that depends on other sprints is handed off only after each of them has merged into main and the branch is based on main.` +
    ` The human can remove a dependency from dependsOn, or force-complete the sprint.`
  );
}

// ---------------------------------------------------------------------------
// Handoff gate (BL-010)
// ---------------------------------------------------------------------------

/** Statuses that mean the sprint is being handed off */
export const HANDOFF_STATUSES: readonly SprintStatus[] = ['verifying', 'published', 'complete'];

/**
 * Dependency report for a sprint about to be handed off, using its manifest
 * (authoritative) for dependsOn and the stack base and a fresh, read-only
 * index for the other sprints. Sprints with no dependencies are not checked.
 *
 * @returns null when the manifest declares no dependencies
 */
export async function assessHandoffDependencies(
  manifest: Pick<SprintManifest, 'id' | 'dependsOn' | 'baseSprint' | 'baseBranch' | 'baseCommit' | 'links'>
): Promise<SprintDependencyReport | null> {
  if (dependsOnOf(manifest.dependsOn).length === 0 && !manifest.baseSprint) {
    return null;
  }
  const { index } = await buildSprintIndex();
  const fromIndex = index.sprints.find((s) => s.id === manifest.id);
  const entry = {
    ...(fromIndex ?? {}),
    id: manifest.id,
    branch: fromIndex?.branch ?? manifest.links?.branch ?? '',
    dependsOn: manifest.dependsOn,
    baseSprint: manifest.baseSprint,
    baseBranch: manifest.baseBranch,
    baseCommit: manifest.baseCommit,
  } as SprintIndexEntry;
  return assessSprintDependencies(entry, index, { fetch: true });
}
