/**
 * Check Sprint Status Tool
 *
 * Reports every active sprint (worktree, branch, base commit, drift from
 * main) against the concurrency limit. Implements Sprint Protocol rule S3:
 * at most `concurrency.maxActiveSprints` sprints may be active at once.
 */

import { logger } from '../common/logger.js';
import { listWorktrees, getWorktreePath, commitsBehindMain } from '../common/git-utils.js';
import { getConfigSummary } from '../common/project-config.js';
import { buildSprintIndex } from '../common/sprint-index-manager.js';
import { loadSprintConfig } from '../common/sprint-config.js';
import { isActiveStatus } from '../common/sprint-status.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';

interface CheckSprintStatusResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

/**
 * Format one active sprint for the status listing
 */
function formatActiveSprint(sprint: SprintIndexEntry, allWorktrees: ReturnType<typeof listWorktrees>): string {
  const worktree = allWorktrees.find((wt) => wt.path.includes(sprint.id));
  const behindRef = worktree ? sprint.branch : sprint.baseCommit ?? sprint.branch;
  const behind = behindRef ? commitsBehindMain(behindRef) : null;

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
  text += `  Behind main: ${behind === null ? 'unknown' : `${behind} commit(s)`}${behind ? ' — rebase before handoff (§2.8)' : ''}\n\n`;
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

  // Get all worktrees and identify sprint worktrees
  const allWorktrees = listWorktrees();
  const activeSprintIds = new Set(activeSprints.map((s) => s.id));
  const completedSprintIds = new Set(completedSprints.map((s) => s.id));

  // Identify orphaned worktrees (sprint is complete/cancelled, or unknown)
  const orphanedWorktrees = allWorktrees.filter((wt) => {
    const match = wt.path.match(/\.worktrees\/(sprint-\d+-[a-z0-9]+)/);
    if (match) {
      const sprintId = match[1];
      return completedSprintIds.has(sprintId) || (!activeSprintIds.has(sprintId) && !completedSprintIds.has(sprintId));
    }
    return false;
  });

  let resultText = '';
  const citations: ProtocolCitation[] = [];
  const overCapacity = activeSprints.length > limit;

  if (activeSprints.length > 0) {
    resultText += `Found ${activeSprints.length} active sprint(s) — ${activeSprints.length} of ${limit} allowed (Rule S3):\n\n`;
    for (const sprint of activeSprints) {
      resultText += formatActiveSprint(sprint, allWorktrees);
    }

    if (overCapacity) {
      resultText += `⚠️  Over capacity: ${activeSprints.length} active sprints exceed concurrency.maxActiveSprints (${limit}). Complete or cancel sprints before starting another.\n`;
    } else if (activeSprints.length === limit) {
      resultText += `ℹ️  At capacity: cannot start a new sprint until one is completed or cancelled (limit ${limit}).\n`;
    } else {
      resultText += `✅ Capacity for ${limit - activeSprints.length} more sprint(s).\n`;
    }
    resultText += `ℹ️  Work on each sprint only from its own worktree (Rule S3a); name the sprint when approving or completing (Rule S6).\n`;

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

  // Show orphaned worktrees
  if (orphanedWorktrees.length > 0) {
    resultText += `\n⚠️  Orphaned worktrees detected (${orphanedWorktrees.length}):\n`;
    orphanedWorktrees.forEach((wt) => {
      const match = wt.path.match(/\.worktrees\/(sprint-\d+-[a-z0-9]+)/);
      const sprintId = match ? match[1] : 'unknown';
      resultText += `  - ${wt.path} (sprint: ${sprintId}, branch: ${wt.branch})\n`;
    });
    resultText += `\nℹ️  These worktrees can be removed with: git worktree remove <path>\n`;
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
    orphanedWorktrees.length > 0 ||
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
    `Sprint status check complete: ${activeSprints.length}/${limit} active, ${completedSprints.length} completed, ${orphanedWorktrees.length} orphaned worktrees`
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
