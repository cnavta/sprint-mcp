/**
 * Cleanup Sprint Tool
 *
 * Safely removes git worktrees for completed sprints while preserving
 * sprint planning artifacts. Provides clear warnings about what will be deleted.
 *
 * Per Sprint Protocol: Only completed sprints can be cleaned up.
 */

import { logger } from '../common/logger.js';
import {
  getCleanupCandidates,
  cleanupSprint,
  type CleanupCandidate,
} from '../common/sprint-cleanup-utils.js';
import { executeHook } from '../common/hook-manager.js';
import { getWorktreePath } from '../common/git-utils.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import { join } from 'path';

interface CleanupSprintArgs {
  sprintId?: string; // Optional: cleanup specific sprint, or all if omitted
  force?: boolean; // Force removal even if uncommitted changes exist
}

interface CleanupSprintResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

/**
 * Format bytes to human-readable string
 */
function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return (bytes / Math.pow(k, i)).toFixed(2) + ' ' + sizes[i];
}

/**
 * Format cleanup candidates as text
 */
function formatCandidates(candidates: CleanupCandidate[]): string {
  let text = '';

  candidates.forEach((candidate, index) => {
    text += `\n${index + 1}. **${candidate.sprintId}**\n`;
    text += `   - Path: ${candidate.worktreePath}\n`;
    text += `   - Branch: ${candidate.branch}\n`;
    text += `   - Size: ~${formatBytes(candidate.diskUsage)}\n`;
    text += `   - Status: ${candidate.status} (${DISPOSITION_LABELS[candidate.disposition]})\n`;

    if (candidate.hasUncommittedChanges) {
      text += `   - ⚠️  Has uncommitted changes\n`;
    }
    if ((candidate.unpushedCommits ?? 0) > 0) {
      text += `   - ⚠️  ${candidate.unpushedCommits} commit(s) not on any remote\n`;
    }
  });

  return text;
}

const DISPOSITION_LABELS: Record<CleanupCandidate['disposition'], string> = {
  merged: 'merged into main',
  cancelled: 'cancelled',
  'complete-unmerged': 'complete, not merged',
  active: 'active',
  unknown: 'not in index',
};

/**
 * Format candidates that are not safe to remove, with their blockers
 */
function formatBlocked(candidates: CleanupCandidate[]): string {
  let text = '';
  for (const candidate of candidates) {
    text += `- **${candidate.sprintId}** (${DISPOSITION_LABELS[candidate.disposition]})\n`;
    for (const blocker of candidate.blockers) {
      text += `  - ${blocker}\n`;
    }
  }
  return text;
}

/**
 * Cleanup sprint MCP tool handler (preview mode)
 *
 * Shows what will be cleaned up without actually removing anything. Lists all completed
 * sprints with active worktrees, along with disk space usage and uncommitted change warnings.
 *
 * This is the "preview" mode - it identifies cleanup candidates and shows warnings but doesn't
 * execute the cleanup. Use the actual cleanup via npm script or explicit confirmation.
 *
 * @param args - Tool arguments object from MCP client
 * @param args.sprintId - Optional sprint ID to filter to a specific sprint. If omitted, shows all cleanup candidates.
 * @param args.force - Optional flag to indicate force cleanup (shown in preview, not executed here)
 * @returns Promise resolving to MCP result with formatted candidate list and warnings, or error if lookup fails
 *
 * @example
 * ```typescript
 * // List all cleanup candidates (MCP tool call)
 * const result = await cleanupSprintTool({});
 * // Returns formatted list of all completed sprints with worktrees
 *
 * // Check specific sprint
 * const result = await cleanupSprintTool({ sprintId: 'sprint-6-24txmg' });
 * // Returns details for sprint-6 if it has a worktree
 * ```
 */
export async function cleanupSprintTool(
  args?: Record<string, unknown>
): Promise<CleanupSprintResult> {
  const sprintArgs: CleanupSprintArgs = {
    sprintId: args?.sprintId as string | undefined,
    force: (args?.force as boolean) || false,
  };

  const { sprintId, force } = sprintArgs;

  logger.info(`Cleanup sprint tool called`, { sprintId, force });

  try {
    // Step 1: Find cleanup candidates
    const candidates = await getCleanupCandidates(sprintId);

    if (candidates.length === 0) {
      const message = sprintId
        ? `No worktree found for sprint ${sprintId}\n\nEither the sprint doesn't exist, is not complete, or has already been cleaned up.`
        : `No completed sprints with worktrees found.\n\nAll sprints are already cleaned up!`;

      return {
        content: [
          {
            type: 'text',
            text: `✅ ${message}`,
          },
        ],
      };
    }

    // Step 2: Only merged (or cancelled), clean, pushed worktrees are safe (R10)
    const blocked = force ? [] : candidates.filter((c) => !c.removable);
    const removable = force ? candidates : candidates.filter((c) => c.removable);
    const hasUncommittedChanges = removable.some((c) => c.hasUncommittedChanges);

    if (blocked.length > 0 && (sprintId || removable.length === 0)) {
      let errorText = `❌ Cannot clean up: ${sprintId ? `the worktree of ${sprintId} is` : 'no worktree is'} safe to remove\n\n`;
      errorText += formatBlocked(blocked);
      errorText += `\n**Options:**\n`;
      errorText += `1. If the sprint is not merged yet, keep its worktree until its PR merges into main\n`;
      errorText += `2. Commit and push work in the worktree (never use a bare \`git stash\`), then try again\n`;
      errorText += `3. Use force=true to remove anyway (uncommitted changes are LOST; unpushed commits stay only on the local branch)\n`;

      return {
        content: [
          {
            type: 'text',
            text: errorText,
          },
        ],
        isError: true,
      };
    }

    // Step 3: Calculate total disk usage
    const totalDiskUsage = removable.reduce((sum, c) => sum + c.diskUsage, 0);

    // Step 4: Build confirmation message
    let confirmText = `🧹 Sprint Cleanup\n\n`;
    confirmText += `Found ${removable.length} sprint worktree(s) safe to remove:\n`;
    confirmText += formatCandidates(removable);
    if (blocked.length > 0) {
      confirmText += `\n**Kept (not safe to remove):**\n`;
      confirmText += formatBlocked(blocked);
    }
    confirmText += `\n**Total disk space to be freed:** ~${formatBytes(totalDiskUsage)}\n\n`;

    confirmText += `⚠️  **WARNING:** This will permanently remove the worktrees listed above.\n`;
    confirmText += `Sprint planning artifacts in planning/sprint-X/ will be **preserved**.\n\n`;

    if (hasUncommittedChanges && force) {
      confirmText += `⚠️  **FORCE MODE:** Uncommitted changes will be **LOST**!\n\n`;
    }
    if (force && candidates.some((c) => !c.removable)) {
      confirmText += `⚠️  **FORCE MODE:** Safety checks are overridden for: ${candidates
        .filter((c) => !c.removable)
        .map((c) => `${c.sprintId} (${c.blockers.join('; ')})`)
        .join(', ')}\n\n`;
    }

    confirmText += `**What will be deleted:**\n`;
    confirmText += `✗ Git worktree in .worktrees/sprint-X/\n\n`;

    confirmText += `**What will be preserved:**\n`;
    confirmText += `✓ Sprint planning artifacts in planning/sprint-X/\n`;
    confirmText += `✓ Sprint index entry\n\n`;

    confirmText += `**To proceed with cleanup**, call this tool again with a confirmation parameter,\n`;
    confirmText += `or use the npm script: \`npm run sprint:cleanup -- --yes\`\n`;

    // Build protocol citations
    const citations: ProtocolCitation[] = [
      {
        ref: '§2.9',
        description: 'Post-completion cleanup - worktrees removed after sprint completion to free disk space',
        satisfied: true,
      },
    ];

    confirmText += `\n---\n\n`;
    confirmText += formatProtocolCitationsSection(citations);

    return {
      content: [
        {
          type: 'text',
          text: confirmText,
        },
      ],
    };
  } catch (error) {
    logger.error(`Cleanup sprint tool failed`, error);

    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: `❌ Cleanup failed\n\nError: ${errorMessage}`,
        },
      ],
      isError: true,
    };
  }
}

/**
 * Execute cleanup after confirmation
 *
 * This is a separate function that actually performs the cleanup.
 * It should only be called after the user has confirmed via the preview.
 */
export async function executeCleanupSprintTool(
  args?: Record<string, unknown>
): Promise<CleanupSprintResult> {
  const sprintArgs: CleanupSprintArgs = {
    sprintId: args?.sprintId as string | undefined,
    force: (args?.force as boolean) || false,
  };

  const { sprintId, force } = sprintArgs;

  logger.info(`Executing cleanup sprint`, { sprintId, force });

  try {
    // Step 1: Find cleanup candidates
    const candidates = await getCleanupCandidates(sprintId);

    if (candidates.length === 0) {
      return {
        content: [
          {
            type: 'text',
            text: `✅ No worktrees to cleanup`,
          },
        ],
      };
    }

    // Step 2: Perform cleanup for each candidate. A batch run (no sprintId)
    // skips worktrees that are not safe to remove; naming the sprint reports
    // why it was refused.
    let successCount = 0;
    let totalFreed = 0;
    const errors: Array<{ sprintId: string; errors: string[] }> = [];
    const skipped = !sprintId && !force ? candidates.filter((c) => !c.removable) : [];
    const toClean = candidates.filter((c) => !skipped.includes(c));

    for (const candidate of toClean) {
      logger.info(`Cleaning up ${candidate.sprintId}...`);

      // Execute pre-worktree-remove hook (BLOCKING)
      logger.info('Executing pre-worktree-remove hook...');
      const worktreePath = getWorktreePath(candidate.sprintId);
      const planningDir = join(worktreePath, 'planning', candidate.sprintId);

      const hookResult = await executeHook('pre-worktree-remove', {
        sprintId: candidate.sprintId,
        worktreePath,
        planningDir,
        branch: candidate.branch,
      });

      if (hookResult.executed && hookResult.exitCode !== 0) {
        // PRE hook failed - BLOCK cleanup for this sprint
        logger.error(`pre-worktree-remove hook failed for ${candidate.sprintId} - skipping cleanup`, {
          exitCode: hookResult.exitCode,
          stderr: hookResult.stderr,
        });
        errors.push({
          sprintId: candidate.sprintId,
          errors: [
            `pre-worktree-remove hook failed (exit code ${hookResult.exitCode})`,
            hookResult.stderr || hookResult.error || 'Hook returned non-zero exit code',
          ],
        });
        continue; // Skip this sprint, move to next
      }

      if (hookResult.executed && hookResult.exitCode === 0) {
        logger.info(`pre-worktree-remove hook passed for ${candidate.sprintId}`);
      }

      // Hook passed or not found - proceed with cleanup
      const result = await cleanupSprint(candidate.sprintId, { force });

      if (result.success) {
        successCount++;
        totalFreed += result.diskFreed;
        logger.info(`✓ Cleaned up ${candidate.sprintId}`);
      } else {
        errors.push({
          sprintId: candidate.sprintId,
          errors: result.errors,
        });
        logger.error(`✗ Failed to cleanup ${candidate.sprintId}`, result.errors);
      }
    }

    // Step 3: Build summary
    let summaryText = `✅ Cleanup complete!\n\n`;
    summaryText += `**Summary:**\n`;
    summaryText += `- Successfully cleaned: ${successCount} sprint(s)\n`;
    summaryText += `- Disk space freed: ~${formatBytes(totalFreed)}\n`;

    if (skipped.length > 0) {
      summaryText += `- Kept (not safe to remove): ${skipped.length} sprint(s)\n`;
      summaryText += formatBlocked(skipped);
    }

    if (errors.length > 0) {
      summaryText += `- Failed: ${errors.length} sprint(s)\n\n`;
      summaryText += `**Errors:**\n`;
      errors.forEach((error) => {
        summaryText += `\n${error.sprintId}:\n`;
        error.errors.forEach((msg) => {
          summaryText += `  - ${msg}\n`;
        });
      });
    }

    // Build protocol citations
    const citations: ProtocolCitation[] = [];

    // §2.9: Post-completion cleanup
    if (successCount > 0) {
      citations.push({
        ref: '§2.9',
        description: `Post-completion cleanup - ${successCount} worktree(s) removed, ${formatBytes(totalFreed)} freed`,
        satisfied: true,
      });
    }

    // §2.2.2: Hook blocking (if any cleanup was blocked by hooks)
    const hookBlockedCount = errors.filter(e =>
      e.errors.some(msg => msg.includes('pre-worktree-remove hook failed'))
    ).length;

    if (hookBlockedCount > 0) {
      citations.push({
        ref: '§2.2.2',
        description: `Lifecycle hooks - ${hookBlockedCount} cleanup(s) blocked by pre-worktree-remove hook (PRE-phase is BLOCKING)`,
        satisfied: false,
      });
    }

    if (citations.length > 0) {
      summaryText += `\n---\n\n`;
      summaryText += formatProtocolCitationsSection(citations);
    }

    return {
      content: [
        {
          type: 'text',
          text: summaryText,
        },
      ],
      isError: errors.length > 0,
    };
  } catch (error) {
    logger.error(`Execute cleanup failed`, error);

    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: `❌ Cleanup execution failed\n\nError: ${errorMessage}`,
        },
      ],
      isError: true,
    };
  }
}
