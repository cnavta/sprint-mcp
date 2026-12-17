/**
 * Check Sprint Status Tool
 *
 * Reports every active sprint (worktree, branch, base commit, drift from
 * main) against the concurrency limit. Implements Sprint Protocol rule S3:
 * at most `concurrency.maxActiveSprints` sprints may be active at once.
 */

import { logger } from '../common/logger.js';
import { listWorktrees, getWorktreePath, commitsBehindMain, commitsBehind } from '../common/git-utils.js';
import { assessSprintDependencies, formatDependencyReport } from '../common/sprint-dependencies.js';
import { getConfigSummary } from '../common/project-config.js';
import { buildSprintIndex } from '../common/sprint-index-manager.js';
import { loadSprintConfig } from '../common/sprint-config.js';
import { isActiveStatus } from '../common/sprint-status.js';
import { detectSprintOverlaps, formatOverlaps } from '../common/sprint-overlap.js';
import { resolveMainRef, assessSprintWorktree, type SprintWorktreeAssessment } from '../common/sprint-merge-status.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import type { SprintIndex, SprintIndexEntry } from '../types/sprint-index.js';

interface CheckSprintStatusResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

/**
 * One line per worktree of a finished or unknown sprint, with what to do
 *
 * Only worktrees that pass every cleanup check are suggested for cleanup.
 */
function formatFinishedWorktrees(assessments: SprintWorktreeAssessment[], mainRef: string | null): string {
  let text = `\n🧹 Worktrees of finished or unknown sprints (${assessments.length})${mainRef ? `, merge state as of last fetch of ${mainRef}` : ''}:\n`;
  for (const a of assessments) {
    let verdict: string;
    if (a.removable) {
      verdict =
        a.disposition === 'cancelled'
          ? 'cancelled — safe to remove with cleanup-sprint'
          : 'merged into main — safe to remove with cleanup-sprint';
    } else if (a.disposition === 'complete-unmerged') {
      verdict = 'complete, not merged — keep until its PR merges';
    } else if (a.disposition === 'unknown') {
      verdict = 'not in the sprint index — inspect before removing';
    } else {
      verdict = `${a.disposition === 'cancelled' ? 'cancelled' : 'merged'}, but the worktree holds work — keep until resolved`;
    }
    text += `  - ${a.sprintId}: ${verdict}\n`;
    text += `    ${a.worktreePath}\n`;
    if (!a.removable && a.disposition !== 'unknown') {
      for (const reason of a.reasons) {
        text += `    • ${reason}\n`;
      }
    }
  }
  return text;
}

/**
 * Format one active sprint for the status listing
 */
function formatActiveSprint(
  sprint: SprintIndexEntry,
  allWorktrees: ReturnType<typeof listWorktrees>,
  index: SprintIndex,
  mainRef: string | null
): string {
  const worktree = allWorktrees.find((wt) => wt.path.includes(sprint.id));
  const behindRef = worktree ? sprint.branch : sprint.baseCommit ?? sprint.branch;

  // Dependencies and stacking (R7, BL-009)
  const deps = assessSprintDependencies(sprint, index, { mainRef });
  const stackedUnmerged = deps.stack !== null && !deps.stack.baseMerged;
  let behind: number | null;
  let behindLabel = 'Behind main';
  if (stackedUnmerged && deps.stack) {
    // Until its base merges, a stacked sprint follows its base branch
    behindLabel = `Behind base ${deps.stack.baseBranch}`;
    behind = behindRef ? commitsBehind(behindRef, deps.stack.baseBranch) : null;
  } else {
    behind = behindRef ? commitsBehindMain(behindRef) : null;
  }

  let text = `- **${sprint.id}**: ${sprint.title}\n`;
  text += `  Status: ${sprint.status}\n`;
  text += `  Owner: ${sprint.owner}\n`;
  text += `  Branch: ${sprint.branch || 'N/A'}\n`;
  text += `  Manifest: ${sprint.manifestPath}\n`;
  if (worktree) {
    text += `  Worktree: ${worktree.path} (branch: ${worktree.branch})\n`;
  } else if (sprint.location === 'branch-only') {
    text += `  Worktree: none — branch only (${sprint.manifestPath.split(':')[0]}); manifest read from git\n`;
  } else {
    text += `  Worktree: ⚠️  Not found at expected path ${getWorktreePath(sprint.id)}\n`;
  }
  text += `  Base commit: ${sprint.baseCommit ? sprint.baseCommit.substring(0, 7) : 'not recorded'}\n`;
  const behindAdvice = stackedUnmerged ? ' — rebase onto the base branch to pick up its changes' : ' — rebase before handoff (§2.8)';
  text += `  ${behindLabel}: ${behind === null ? 'unknown' : `${behind} commit(s)`}${behind ? behindAdvice : ''}\n`;
  text += formatDependencyReport(deps);
  text += '\n';
  return text;
}

export async function checkSprintStatusTool(
  _args?: Record<string, unknown>
): Promise<CheckSprintStatusResult> {
  logger.info('Checking sprint status...');

  // Read-only, deduplicated view of every sprint manifest (worktrees + main)
  const { index } = await buildSprintIndex();

  if (index.sprints.length === 0) {
    logger.info('No sprints found');
    return {
      content: [
        {
          type: 'text',
          text: 'No sprints found. You can start a new sprint with the start-sprint tool.',
        },
      ],
    };
  }

  const { concurrency } = await loadSprintConfig();
  const limit = concurrency.maxActiveSprints;
  const activeSprints = index.sprints.filter((s) => isActiveStatus(s.status));
  const completedSprints = index.sprints.filter((s) => !isActiveStatus(s.status));

  // Get all worktrees and classify those whose sprint is finished or unknown
  // (merged / cancelled / complete-not-merged / unknown), BL-006
  const allWorktrees = listWorktrees();
  const activeSprintIds = new Set(activeSprints.map((s) => s.id));
  const finishedWorktrees: SprintWorktreeAssessment[] = [];
  const mainRef = resolveMainRef();
  for (const wt of allWorktrees) {
    const match = wt.path.match(/\.worktrees\/(sprint-\d+-[a-z0-9]+)/);
    if (!match || activeSprintIds.has(match[1])) {
      continue;
    }
    const entry = index.sprints.find((s) => s.id === match[1]);
    finishedWorktrees.push(assessSprintWorktree(match[1], wt.path, entry, mainRef?.ref ?? null));
  }

  let resultText = '';
  const citations: ProtocolCitation[] = [];
  const overCapacity = activeSprints.length > limit;

  if (activeSprints.length > 0) {
    resultText += `Found ${activeSprints.length} active sprint(s) — ${activeSprints.length} of ${limit} allowed (Rule S3):\n\n`;
    for (const sprint of activeSprints) {
      resultText += formatActiveSprint(sprint, allWorktrees, index, mainRef?.ref ?? null);
    }

    if (overCapacity) {
      resultText += `⚠️  Over capacity: ${activeSprints.length} active sprints exceed concurrency.maxActiveSprints (${limit}). Complete or cancel sprints before starting another.\n`;
    } else if (activeSprints.length === limit) {
      resultText += `ℹ️  At capacity: cannot start a new sprint until one is completed or cancelled (limit ${limit}).\n`;
    } else {
      resultText += `✅ Capacity for ${limit - activeSprints.length} more sprint(s).\n`;
    }
    resultText += `ℹ️  Work on each sprint only from its own worktree (Rule S3a); name the sprint when approving or completing (Rule S6).\n`;

    // File overlap between active sprints (BL-009); warns, never blocks
    if (activeSprints.length > 1) {
      try {
        const { overlaps } = detectSprintOverlaps(activeSprints);
        const overlapText = formatOverlaps(overlaps);
        resultText += overlapText ? `\n${overlapText}` : `✅ No file overlap between active sprints.\n`;
        citations.push({
          ref: 'S3b',
          description:
            overlaps.length > 0
              ? `${overlaps.length} pair(s) of active sprints change the same files`
              : 'Active sprints change disjoint files',
          satisfied: overlaps.length === 0,
        });
      } catch (error) {
        logger.warn('Overlap detection failed', error);
      }
    }

    citations.push({
      ref: 'S3',
      description: `At most ${limit} active sprints (currently ${activeSprints.length})`,
      satisfied: !overCapacity,
    });
  } else {
    resultText += `✅ No active sprints. Ready to start a new sprint (limit ${limit}).\n\n`;
    citations.push({
      ref: 'S3',
      description: `At most ${limit} active sprints (currently 0)`,
      satisfied: true,
    });
  }

  if (completedSprints.length > 0) {
    resultText += `\n📊 Completed sprints: ${completedSprints.length}\n`;
  }

  if (finishedWorktrees.length > 0) {
    resultText += formatFinishedWorktrees(finishedWorktrees, mainRef?.ref ?? null);
  }

  if (citations.length > 0) {
    resultText += `\n---\n\n`;
    resultText += formatProtocolCitationsSection(citations);
  }

  // SPRINT_ROOT diagnostics: only when unset or problems were detected
  const config = getConfigSummary();
  const hasConfigIssue = !config.sprintRootSet;
  const hasErrors =
    overCapacity ||
    finishedWorktrees.some((a) => a.disposition === 'unknown') ||
    activeSprints.some(
      (sprint) => sprint.location !== 'branch-only' && !allWorktrees.find((wt) => wt.path.includes(sprint.id))
    );

  if (hasConfigIssue || hasErrors) {
    resultText += `\n---\n\n**Configuration Diagnostics**:\n`;
    resultText += `- SPRINT_ROOT environment variable: ${config.sprintRootSet ? '✅ SET' : '❌ NOT SET'}\n`;
    if (!config.sprintRootSet) {
      resultText += `  ⚠️  **RECOMMENDATION**: Set SPRINT_ROOT to avoid path resolution issues\n`;
      resultText += `  Example: export SPRINT_ROOT=/path/to/sprint-mcp\n`;
    }
    if (config.sprintRootSet && config.sprintRoot) {
      resultText += `- SPRINT_ROOT value: ${config.sprintRoot}\n`;
    }
    resultText += `- Resolved project root: ${config.projectRoot}\n`;
    resultText += `- Planning directory: ${config.planningDir}\n`;
    resultText += `- Sprint index path: ${config.indexPath}\n`;
    resultText += `- Concurrency limit: ${limit} (planning/sprint-config.yaml)\n`;
  }

  logger.info(
    `Sprint status check complete: ${activeSprints.length}/${limit} active, ${completedSprints.length} completed, ${finishedWorktrees.length} finished/unknown worktrees (${finishedWorktrees.filter((a) => a.removable).length} removable)`
  );

  return {
    content: [
      {
        type: 'text',
        text: resultText,
      },
    ],
  };
}
