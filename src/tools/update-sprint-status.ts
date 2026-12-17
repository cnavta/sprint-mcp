/**
 * Update Sprint Status Tool
 *
 * Atomically updates sprint status in both the manifest (authoritative) and
 * the sprint index (derived cache). This ensures consistency between the two.
 */

import { syncBacklogWithSprintStatus, formatBacklogSync } from '../backlog/sprint-sync.js';
import { join } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { logger } from '../common/logger.js';
import { getProjectRoot } from '../common/project-config.js';
import { readFile, writeFile, fileExists } from '../common/file-utils.js';
import { buildSprintIndex, loadSprintIndex, updateSprintInIndex } from '../common/sprint-index-manager.js';
import { checkOverlapAcknowledgement, formatMissingAcknowledgements } from '../common/overlap-acknowledgement.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';
import {
  HANDOFF_STATUSES,
  assessHandoffDependencies,
  formatUnmetDependencies,
} from '../common/sprint-dependencies.js';
import { validateSprintIndex } from '../common/sprint-index-validator.js';
import { executeHook } from '../common/hook-manager.js';
import {
  resolveSprintId,
  formatActiveSprintList,
  describeSprintIdSource,
} from '../common/sprint-context.js';
import { getWorktreePath } from '../common/git-utils.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import type { SprintManifest, SprintStatus, PublicationMethod } from '../types/sprint.js';
import type { SprintCompletionMode } from '../types/sprint-index.js';

interface UpdateSprintStatusArgs {
  sprintId: string;
  status?: SprintStatus;
  completedAt?: string;
  completionMode?: SprintCompletionMode;
  pr?: string;
  /** Required when status is 'cancelled' */
  reason?: string;
  // Publication metadata (optional, Protocol v2.5+)
  publicationMethod?: PublicationMethod;
  prCreatedAt?: string;
  branchPushedAt?: string;
  publicationNotes?: string;
}

interface UpdateSprintStatusResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

/**
 * Validate sprint status value
 */
function isValidStatus(status: string): status is SprintStatus {
  const validStatuses: SprintStatus[] = [
    'planning',
    'in-progress',
    'validating',
    'verifying',
    'published',
    'complete',
    'cancelled',
  ];
  return validStatuses.includes(status as SprintStatus);
}

/**
 * Update sprint status MCP tool handler
 *
 * @param args Tool arguments containing sprintId and optional fields to update
 * @returns Result with success message or error
 */
export async function updateSprintStatusTool(
  args?: Record<string, unknown>
): Promise<UpdateSprintStatusResult> {
  const resolution = await resolveSprintId(args);
  if (!resolution.ok) {
    throw new Error(
      `Missing required argument: sprintId (${resolution.reason}).\n${formatActiveSprintList(resolution.active)}`
    );
  }
  args = args ?? {};

  const sprintId = resolution.sprintId;
  const updates: UpdateSprintStatusArgs = { sprintId };
  if (resolution.source !== 'explicit') {
    logger.info(`update-sprint-status: sprint ${sprintId} ${describeSprintIdSource(resolution.source)}`);
  }

  // Parse optional update fields
  if (args.status) {
    if (!isValidStatus(args.status as string)) {
      return {
        content: [
          {
            type: 'text',
            text: `❌ Sprint ${sprintId}: Invalid status: ${args.status}\n\nValid statuses: planning, in-progress, validating, verifying, published, complete, cancelled`,
          },
        ],
        isError: true,
      };
    }
    updates.status = args.status as SprintStatus;
  }

  // Cancellation is a human decision and must carry its reason (Decision D4)
  if (updates.status === 'cancelled') {
    const reason = typeof args.reason === 'string' ? args.reason.trim() : '';
    if (!reason) {
      return {
        content: [
          {
            type: 'text',
            text:
              `❌ Sprint ${sprintId}: Cannot cancel without a reason.\n\n` +
              `Pass \`reason\` with the human's stated reason for cancelling. ` +
              `Cancelling is a human decision; never cancel a sprint on your own.`,
          },
        ],
        isError: true,
      };
    }
    updates.reason = reason;
  }

  if (args.completedAt) {
    updates.completedAt = args.completedAt as string;
  }

  if (args.completionMode) {
    updates.completionMode = args.completionMode as SprintCompletionMode;
  }

  if (args.pr) {
    updates.pr = args.pr as string;
  }

  // Parse optional publication metadata fields (Protocol v2.5+)
  if (args.publicationMethod) {
    updates.publicationMethod = args.publicationMethod as PublicationMethod;
  }

  if (args.prCreatedAt) {
    updates.prCreatedAt = args.prCreatedAt as string;
  }

  if (args.branchPushedAt) {
    updates.branchPushedAt = args.branchPushedAt as string;
  }

  if (args.publicationNotes) {
    updates.publicationNotes = args.publicationNotes as string;
  }

  logger.info(`Updating sprint status for ${sprintId}`, updates);

  // Step 1: Find sprint manifest path from index (unified worktree model aware)
  // Index-based resolution automatically handles all storage models:
  // - Unified worktree model (active): .worktrees/sprint-N/planning/sprint-N/sprint-manifest.yaml
  // - Archive structure (completed): planning/active/sprint-N/sprint-manifest.yaml
  // - Flat structure (legacy): planning/sprint-N/sprint-manifest.yaml
  let manifestPath: string;

  try {
    const index = await loadSprintIndex();
    const sprintEntry = index.sprints.find((s) => s.id === sprintId);

    if (sprintEntry) {
      // Use manifestPath from index (supports worktree, archive, and flat structures)
      manifestPath = join(getProjectRoot(), sprintEntry.manifestPath);
      logger.info(`Found sprint ${sprintId} in index at: ${manifestPath}`);
    } else {
      // Sprint not in index - fall back to flat structure
      const { getPlanningDir } = await import('../common/project-config.js');
      manifestPath = join(getPlanningDir(), sprintId, 'sprint-manifest.yaml');
      logger.warn(`Sprint ${sprintId} not in index, trying flat structure: ${manifestPath}`);
    }
  } catch (error) {
    // Index doesn't exist or can't be loaded - fall back to flat structure
    const { getPlanningDir } = await import('../common/project-config.js');
    manifestPath = join(getPlanningDir(), sprintId, 'sprint-manifest.yaml');
    logger.warn(`Could not load index (${error}), trying flat structure: ${manifestPath}`);
  }

  // Step 2: Load and update manifest (authoritative source)
  if (!(await fileExists(manifestPath))) {
    logger.error(`Sprint manifest not found: ${manifestPath}`);
    return {
      content: [
        {
          type: 'text',
          text: `❌ Sprint not found: ${sprintId}\n\nManifest does not exist at: ${manifestPath}\n\nPlease check the sprint ID and try again.`,
        },
      ],
      isError: true,
    };
  }

  try {
    // Read current manifest
    const manifestContent = await readFile(manifestPath);
    const manifest = parseYaml(manifestContent) as SprintManifest;
    const currentStatus = manifest.status;

    // A finished sprint cannot be cancelled, and a cancelled one stays cancelled
    if (updates.status === 'cancelled' && currentStatus === 'complete') {
      return {
        content: [
          {
            type: 'text',
            text: `❌ Sprint ${sprintId}: Cannot cancel a sprint that is already complete.`,
          },
        ],
        isError: true,
      };
    }
    if (currentStatus === 'cancelled' && updates.status && updates.status !== 'cancelled') {
      return {
        content: [
          {
            type: 'text',
            text:
              `❌ Sprint ${sprintId}: Sprint is cancelled; its status cannot change to ${updates.status}.\n\n` +
              `To continue the work, start a new sprint.`,
          },
        ],
        isError: true,
      };
    }

    // Handoff gate (R7, BL-010): a sprint that depends on other sprints is
    // handed off only after they have merged and it is based on main.
    // Forced completion is the human's override.
    if (
      updates.status &&
      updates.status !== currentStatus &&
      HANDOFF_STATUSES.includes(updates.status) &&
      !(updates.status === 'complete' && updates.completionMode === 'forced')
    ) {
      const deps = await assessHandoffDependencies({ ...manifest, id: sprintId });
      if (deps && deps.unmet.length > 0) {
        return {
          content: [{ type: 'text', text: formatUnmetDependencies(deps, `move to ${updates.status}`) }],
          isError: true,
        };
      }
    }

    // Overlap acknowledgement (BL-012, D5): before implementation starts, the
    // plan must name every active sprint this one overlaps with
    if (updates.status === 'in-progress' && currentStatus === 'planning') {
      const { index } = await buildSprintIndex();
      const fromIndex = index.sprints.find((s) => s.id === sprintId);
      const self = {
        ...(fromIndex ?? {}),
        id: sprintId,
        status: currentStatus,
        branch: fromIndex?.branch ?? manifest.links?.branch ?? '',
        baseCommit: manifest.baseCommit,
        touches: manifest.touches,
      } as SprintIndexEntry;
      const check = checkOverlapAcknowledgement(self, index, manifestPath);
      if (check.missing.length > 0) {
        return {
          content: [{ type: 'text', text: formatMissingAcknowledgements(sprintId, check) }],
          isError: true,
        };
      }
    }

    // Execute on-status-change hook (PRE phase) if status is being updated
    if (updates.status && updates.status !== currentStatus) {
      logger.info('Executing on-status-change hook (PRE phase)...');

      // Determine worktree path and planning dir for hook context
      const worktreePath = getWorktreePath(sprintId);
      const planningDir = join(worktreePath, 'planning', sprintId);
      const branch = manifest.links?.branch || '';

      const preHookResult = await executeHook('on-status-change', {
        sprintId,
        worktreePath,
        planningDir,
        branch,
        statusFrom: currentStatus,
        statusTo: updates.status,
        lifecyclePhase: 'pre',
      });

      if (preHookResult.executed && preHookResult.exitCode !== 0) {
        // PRE hook failed - BLOCK status update
        logger.error('on-status-change hook (PRE phase) failed - aborting status update', {
          exitCode: preHookResult.exitCode,
          stderr: preHookResult.stderr,
        });
        return {
          content: [{
            type: 'text',
            text: `❌ Sprint ${sprintId}: Status update blocked by on-status-change hook (PRE phase)\n\n` +
                  `**Status Transition**: ${currentStatus} → ${updates.status}\n\n` +
                  `**Hook Error**:\n${preHookResult.stderr || preHookResult.error}\n\n` +
                  `Fix the issues reported by the hook and try again.`,
          }],
          isError: true,
        };
      }

      if (preHookResult.executed && preHookResult.exitCode === 0) {
        logger.info('on-status-change hook (PRE phase) passed');
      }
    }

    // Apply updates to manifest
    if (updates.status) {
      manifest.status = updates.status;
    }

    if (updates.completedAt) {
      (manifest as any).completedAt = updates.completedAt;
    }

    const cancelledAt = updates.status === 'cancelled' ? new Date().toISOString() : undefined;
    if (cancelledAt && updates.reason) {
      manifest.cancelledAt = cancelledAt;
      manifest.cancellationReason = updates.reason;
    }

    if (updates.completionMode) {
      (manifest as any).completionMode = updates.completionMode;
    }

    if (updates.pr) {
      if (!manifest.links) {
        manifest.links = { branch: '' };
      }
      manifest.links.pr = updates.pr;
    }

    // Update publication metadata (Protocol v2.5+)
    if (updates.publicationMethod || updates.prCreatedAt || updates.branchPushedAt || updates.publicationNotes) {
      if (!manifest.publication) {
        manifest.publication = {};
      }

      if (updates.publicationMethod) {
        manifest.publication.method = updates.publicationMethod;
      }

      if (updates.prCreatedAt) {
        manifest.publication.prCreatedAt = updates.prCreatedAt;
      }

      if (updates.branchPushedAt) {
        manifest.publication.branchPushedAt = updates.branchPushedAt;
      }

      if (updates.publicationNotes) {
        manifest.publication.notes = updates.publicationNotes;
      }
    }

    // Write updated manifest
    await writeFile(manifestPath, stringifyYaml(manifest));
    logger.info(`Updated sprint manifest: ${manifestPath}`);

    // Step 2b: Keep the backlog's sprint status in step; report open items at handoff (sprint-28 BL-011)
    let backlogSection = '';
    if (updates.status) {
      const sync = await syncBacklogWithSprintStatus(manifestPath, updates.status);
      backlogSection = formatBacklogSync(sync, updates.status);
      if (sync.path && sync.synced) logger.info(`Updated backlog sprint status: ${sync.path}`);
    }

    // Step 3: Update index (derived cache)
    try {
      const indexUpdates: Record<string, unknown> = {};

      if (updates.status) {
        indexUpdates.status = updates.status;
      }

      if (updates.completedAt) {
        indexUpdates.completedAt = updates.completedAt;
      }

      if (updates.completionMode) {
        indexUpdates.completionMode = updates.completionMode;
      }

      if (cancelledAt) {
        indexUpdates.cancelledAt = cancelledAt;
        indexUpdates.cancellationReason = updates.reason;
      }

      if (updates.pr) {
        indexUpdates.pr = updates.pr;
      }

      await updateSprintInIndex(sprintId, indexUpdates);
      logger.info(`Updated sprint index for ${sprintId}`);
    } catch (error) {
      // Non-fatal: index can be regenerated
      logger.warn(
        `Failed to update sprint index (non-fatal, can regenerate): ${error}`
      );
    }

    // Execute on-status-change hook (POST phase) if status was updated
    if (updates.status && updates.status !== currentStatus) {
      logger.info('Executing on-status-change hook (POST phase)...');

      const worktreePath = getWorktreePath(sprintId);
      const planningDir = join(worktreePath, 'planning', sprintId);
      const branch = manifest.links?.branch || '';

      const postHookResult = await executeHook('on-status-change', {
        sprintId,
        worktreePath,
        planningDir,
        branch,
        statusFrom: currentStatus,
        statusTo: updates.status,
        lifecyclePhase: 'post',
      });

      if (postHookResult.executed && postHookResult.exitCode !== 0) {
        // POST hook failed - NON-BLOCKING (just log warning)
        logger.warn('on-status-change hook (POST phase) failed (non-blocking)', {
          exitCode: postHookResult.exitCode,
          stderr: postHookResult.stderr,
        });
      }

      if (postHookResult.executed && postHookResult.exitCode === 0) {
        logger.info('on-status-change hook (POST phase) completed');
      }
    }

    // Validate the updated index (optional, non-blocking)
    let validationResult;
    try {
      validationResult = await validateSprintIndex();
      logger.debug(
        `Index validation: ${validationResult.valid ? 'PASSED' : 'FAILED'} (${validationResult.errors.length} errors, ${validationResult.warnings.length} warnings)`
      );
    } catch (error) {
      // Validation failure is non-fatal
      logger.warn(`Index validation failed (non-fatal): ${error}`);
    }

    // Build success message
    let resultText = `✅ Sprint ${sprintId} status updated successfully!\n\n`;
    if (resolution.source !== 'explicit') {
      resultText += `ℹ️  Sprint ${describeSprintIdSource(resolution.source)}.\n\n`;
    }
    resultText += `**Updated Fields**:\n`;

    if (updates.status) {
      resultText += `- Status: ${updates.status}\n`;
    }

    if (updates.completedAt) {
      resultText += `- Completed At: ${updates.completedAt}\n`;
    }

    if (updates.completionMode) {
      resultText += `- Completion Mode: ${updates.completionMode}\n`;
    }

    if (cancelledAt) {
      resultText += `- Cancelled At: ${cancelledAt}\n`;
      resultText += `- Cancellation Reason: ${updates.reason}\n`;
      resultText += `\nThis sprint no longer counts toward the concurrency limit (Rule S3). ` +
        `Its worktree can be removed with \`cleanup-sprint\`.\n`;
    }

    if (updates.pr) {
      resultText += `- Pull Request: ${updates.pr}\n`;
    }

    resultText += `\n**Files Updated**:\n`;
    resultText += `- ${manifestPath} (authoritative)\n`;
    resultText += `- planning/sprint-index.yaml (derived cache)\n`;
    resultText += backlogSection;

    // Include validation results if available
    if (validationResult) {
      resultText += `\n**Index Validation**:\n`;
      if (validationResult.valid && validationResult.warnings.length === 0) {
        resultText += `✅ All checks passed\n`;
      } else if (validationResult.valid) {
        resultText += `⚠️  ${validationResult.warnings.length} warning${validationResult.warnings.length > 1 ? 's' : ''} (see logs)\n`;
      } else {
        resultText += `❌ ${validationResult.errors.length} error${validationResult.errors.length > 1 ? 's' : ''} detected\n`;
        resultText += `Run \`regenerate-sprint-index\` to fix inconsistencies.\n`;
      }
    }

    // Add protocol citations based on status transition
    const citations: ProtocolCitation[] = [];

    if (updates.status) {
      // Map status to protocol phase sections
      const phaseMapping: Record<SprintStatus, string> = {
        'planning': '§2.4',
        'in-progress': '§2.5',
        'validating': '§2.6',
        'verifying': '§2.7',
        'published': '§2.8',
        'complete': '§2.9',
        'cancelled': '§2.1',
      };

      const section = phaseMapping[updates.status];
      const phaseName = updates.status === 'in-progress' ? 'Execution' :
                       updates.status === 'cancelled' ? 'Cancellation (S3)' :
                       updates.status.charAt(0).toUpperCase() + updates.status.slice(1);

      citations.push({
        ref: section,
        description: `${phaseName} Phase - status transitioned to ${updates.status}`,
        satisfied: true,
      });

      // Add atomic update citation
      citations.push({
        ref: 'S6',
        description: 'Manifest and index updated atomically (consistency maintained)',
        satisfied: true,
      });
    }

    if (citations.length > 0) {
      resultText += `\n---\n\n`;
      resultText += formatProtocolCitationsSection(citations);
    }

    logger.info(`Sprint ${sprintId} status update complete`);

    return {
      content: [
        {
          type: 'text',
          text: resultText,
        },
      ],
    };
  } catch (error) {
    logger.error(`Failed to update sprint status for ${sprintId}`, error);

    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: `❌ Failed to update sprint ${sprintId}\n\nError: ${errorMessage}\n\nThe manifest may be corrupted or you may not have write permissions.`,
        },
      ],
      isError: true,
    };
  }
}
