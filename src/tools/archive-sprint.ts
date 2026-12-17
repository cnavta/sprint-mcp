/**
 * Archive Sprint Tool
 *
 * Manual archival of completed sprints from active/ to archive/{year}/.
 * Supports dry-run mode for preview and integrates with knowledge extraction.
 */

import { join, dirname } from 'path';
import { existsSync } from 'fs';
import { logger } from '../common/logger.js';
import { getPlanningDir, getProjectRoot } from '../common/path-utils.js';
import { isTerminalStatus } from '../common/sprint-status.js';
import { withRepoLock } from '../common/repo-lock.js';
import { worktreeExists } from '../common/git-utils.js';
import { resolveMainRef, assessSprintWorktree } from '../common/sprint-merge-status.js';
import { fileExists, readFile } from '../common/file-utils.js';
import { parse as parseYaml } from 'yaml';
import { executeHook } from '../common/hook-manager.js';
import { getWorktreePath } from '../common/git-utils.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import type {
  ArchiveSprintArgs,
  ArchiveSprintResult,
  ArchiveDestination,
  ArchiveValidationResult,
} from '../types/archive.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';
import type { ArchiveConfig } from '../types/archive-config.js';
import {
  loadSprintIndex,
  updateSprintIndexPath,
} from '../common/sprint-index-manager.js';
import { extractKnowledge } from '../common/knowledge/extractor.js';
import { deduplicateKnowledge } from '../common/knowledge/deduplicator.js';
import { aggregateKnowledge, KNOWLEDGE_BASE_PATH } from '../common/knowledge/aggregator.js';
import { relative } from 'path';
import {
  archiveCommitBlocker,
  commitArchivePaths,
  formatArchiveCommit,
  type ArchiveCommitResult,
} from '../common/archive-commit.js';

/**
 * Load archive configuration
 */
async function loadArchiveConfig(): Promise<ArchiveConfig | null> {
  const planningDir = getPlanningDir();
  const configPath = join(planningDir, 'archive-config.yaml');

  if (!(await fileExists(configPath))) {
    return null;
  }

  try {
    const configContent = await readFile(configPath);
    const config = parseYaml(configContent) as { archive: ArchiveConfig };
    return config.archive || null;
  } catch (err) {
    logger.warn('Failed to read archive-config.yaml', err);
    return null;
  }
}

/**
 * Check if archive system is enabled
 */
async function isArchiveEnabled(): Promise<boolean> {
  const config = await loadArchiveConfig();
  return config?.enabled === true;
}

/**
 * Load sprint from index
 */
async function loadSprintFromIndex(
  sprintId: string
): Promise<SprintIndexEntry | null> {
  const index = await loadSprintIndex();

  const sprint = index.sprints.find((s) => s.id === sprintId);

  if (!sprint) {
    logger.error(`Sprint ${sprintId} not found in index`);
    return null;
  }

  logger.debug(`Loaded sprint from index: ${sprintId}`, {
    status: sprint.status,
    completedAt: sprint.completedAt,
  });

  return sprint;
}

/**
 * Determine archive destination for a sprint
 */
function determineArchiveDestination(
  sprintId: string,
  sprint: SprintIndexEntry
): ArchiveDestination {
  const planningDir = getPlanningDir();

  // Determine archive year from completedAt, cancelledAt, or createdAt
  const dateString = sprint.completedAt || sprint.cancelledAt || sprint.createdAt;
  const date = new Date(dateString);
  const year = date.getFullYear();

  logger.debug(`Archive year for ${sprintId}: ${year}`, {
    completedAt: sprint.completedAt,
    createdAt: sprint.createdAt,
  });

  // Source is wherever the merged copy lives in the main checkout:
  // planning/<id>/ (sprints merged from worktrees) or planning/active/<id>/
  const sourcePath = join(getProjectRoot(), dirname(sprint.manifestPath));
  const destinationPath = join(planningDir, 'archive', String(year), sprintId);
  const manifestPath = `planning/archive/${year}/${sprintId}/sprint-manifest.yaml`;

  return {
    year,
    sourcePath,
    destinationPath,
    manifestPath,
  };
}

/**
 * Validate sprint can be archived
 */
async function validateArchival(
  sprintId: string,
  dryRun: boolean
): Promise<ArchiveValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  logger.info(`Validating archival for ${sprintId}`, { dryRun });

  // Check 1: Archive system enabled
  const archiveEnabled = await isArchiveEnabled();
  if (!archiveEnabled) {
    errors.push('Archive system is not enabled');
    errors.push(
      'Run migration script first: npm run migrate:archive'
    );
    return { valid: false, errors, warnings };
  }

  // Check 2: Sprint exists in index
  const sprint = await loadSprintFromIndex(sprintId);
  if (!sprint) {
    errors.push(`Sprint not found in index: ${sprintId}`);
    errors.push('Sprint must exist in sprint-index.yaml');
    return { valid: false, errors, warnings };
  }

  // Check 3: Sprint is complete or cancelled
  if (!isTerminalStatus(sprint.status)) {
    errors.push(`Sprint status is '${sprint.status}', must be 'complete' or 'cancelled'`);
    errors.push('Only finished sprints can be archived');
    return { valid: false, errors, warnings };
  }

  // Check 4: Sprint is merged into the main checkout (planning/<id>/ or
  // planning/active/<id>/), not only in its worktree or on its branch
  const manifestPath = sprint.manifestPath;
  const inMainCheckout =
    manifestPath === `planning/${sprintId}/sprint-manifest.yaml` ||
    manifestPath === `planning/active/${sprintId}/sprint-manifest.yaml`;

  if (!inMainCheckout) {
    if (manifestPath.startsWith('planning/archive/')) {
      errors.push(`Sprint is already archived: ${manifestPath}`);
    } else {
      errors.push(`Sprint is not merged into the main checkout yet (manifest: ${manifestPath})`);
      errors.push(
        'Merge its branch into main, update the main checkout, and run regenerate-sprint-index; then archive'
      );
    }
    return { valid: false, errors, warnings };
  }

  const sourcePath = join(getProjectRoot(), dirname(manifestPath));
  if (!(await fileExists(sourcePath))) {
    errors.push(`Sprint directory not found: ${sourcePath}`);
    errors.push('Run regenerate-sprint-index to refresh the index');
    return { valid: false, errors, warnings };
  }

  // Check 4b: A remaining worktree must not hold unmerged work (R10)
  const worktreePath = getWorktreePath(sprintId);
  if (existsSync(worktreePath) && worktreeExists(worktreePath)) {
    const main = resolveMainRef({ fetch: true });
    const assessment = assessSprintWorktree(sprintId, worktreePath, sprint, main?.ref ?? null);
    if (!assessment.removable) {
      errors.push(`Sprint worktree still holds work that is not merged: ${worktreePath}`);
      errors.push(...assessment.reasons);
      errors.push('Merge or discard that work first (cleanup-sprint shows the same checks)');
      return { valid: false, errors, warnings };
    }
    warnings.push(`Worktree ${worktreePath} is merged and clean; remove it with cleanup-sprint`);
  }

  // Check 5: Destination doesn't already exist
  const destination = determineArchiveDestination(sprintId, sprint);

  if (await fileExists(destination.destinationPath)) {
    errors.push(`Archive destination already exists: ${destination.destinationPath}`);
    errors.push('Cannot overwrite existing archived sprint');
    return { valid: false, errors, warnings, destination };
  }

  // All checks passed
  const valid = errors.length === 0;

  logger.info(
    `Validation ${valid ? 'PASSED' : 'FAILED'}: ${errors.length} errors, ${warnings.length} warnings`
  );

  return {
    valid,
    errors,
    warnings,
    destination,
  };
}

/**
 * Move sprint directory to archive
 */
async function moveSprintToArchive(
  destination: ArchiveDestination,
  dryRun: boolean
): Promise<void> {
  const { rename, mkdir } = await import('fs/promises');

  logger.info(`Moving sprint to archive`, {
    source: destination.sourcePath,
    dest: destination.destinationPath,
    dryRun,
  });

  if (dryRun) {
    logger.info('[DRY-RUN] Would create archive directory and move sprint');
    return;
  }

  // Create archive year directory if needed
  const archiveYearDir = join(getPlanningDir(), 'archive', String(destination.year));

  if (!(await fileExists(archiveYearDir))) {
    logger.debug(`Creating archive year directory: ${archiveYearDir}`);
    await mkdir(archiveYearDir, { recursive: true });
  }

  // Move sprint directory
  logger.debug(`Moving ${destination.sourcePath} to ${destination.destinationPath}`);
  await rename(destination.sourcePath, destination.destinationPath);

  logger.info('Sprint directory moved successfully');
}

/**
 * Update sprint index with new archive path
 */
async function updateIndexForArchive(
  sprintId: string,
  destination: ArchiveDestination,
  dryRun: boolean
): Promise<void> {
  logger.info(`Updating sprint index for ${sprintId}`, {
    manifestPath: destination.manifestPath,
    dryRun,
  });

  if (dryRun) {
    logger.info('[DRY-RUN] Would update sprint-index.yaml with new path');
    return;
  }

  await updateSprintIndexPath(sprintId, destination.manifestPath);

  logger.info('Sprint index updated successfully');
}

/**
 * Archive sprint MCP tool handler
 *
 * Moves a finished sprint from its merged location (planning/<id>/, or legacy
 * planning/active/<id>/) to planning/archive/{year}/. Updates the sprint index
 * with the new path. Supports dry-run mode for preview.
 *
 * **Prerequisites:**
 * - Archive system must be enabled (archive-config.yaml exists with enabled: true)
 * - Sprint is merged into the main checkout (planning/<id>/ or planning/active/<id>/)
 * - Sprint status is 'complete' or 'cancelled'
 * - Any remaining sprint worktree holds no unmerged work
 * - Archive destination must not already exist
 *
 * **What this tool does:**
 * 1. Validates sprint can be archived
 * 2. Determines archive year from completedAt or createdAt
 * 3. Creates archive/{year}/ directory if needed
 * 4. Moves sprint directory from active/ to archive/{year}/
 * 5. Updates sprint-index.yaml with new manifest path
 * 6. (Future) Triggers knowledge extraction if configured
 *
 * **Dry-Run Mode:**
 * Set dryRun: true to preview archival without making changes.
 * Shows validation results and destination without moving files.
 *
 * @param args - Tool arguments object from MCP client
 * @param args.sprintId - Sprint ID to archive (e.g., 'sprint-12-sdwpw0')
 * @param args.dryRun - Preview archival without making changes (default: false)
 * @returns Promise resolving to MCP result with archival summary or validation errors
 * @throws Error if required arguments (sprintId) are missing
 *
 * @example
 * ```typescript
 * // Dry-run to preview archival
 * const result = await archiveSprintTool({
 *   sprintId: 'sprint-12-sdwpw0',
 *   dryRun: true
 * });
 *
 * // Actually archive the sprint
 * const result = await archiveSprintTool({
 *   sprintId: 'sprint-12-sdwpw0',
 *   dryRun: false
 * });
 * ```
 */
export async function archiveSprintTool(
  args?: Record<string, unknown>
): Promise<ArchiveSprintResult> {
  // Validate required arguments
  if (!args || !args.sprintId) {
    throw new Error('Missing required argument: sprintId');
  }

  const sprintArgs: ArchiveSprintArgs = {
    sprintId: args.sprintId as string,
    dryRun: (args.dryRun as boolean) || false,
    commit: args.commit === true,
  };

  const { sprintId, dryRun, commit } = sprintArgs;

  logger.info(`${dryRun ? '[DRY-RUN] ' : ''}Archiving sprint ${sprintId}`, {
    dryRun,
  });

  // Step 1: Validate sprint can be archived
  const validation = await validateArchival(sprintId, dryRun || false);

  if (!validation.valid || !validation.destination) {
    // Validation failed - return errors
    const errorText = [
      `❌ Cannot archive sprint ${sprintId}`,
      '',
      '**Validation Errors**:',
      ...validation.errors.map((e) => `- ${e}`),
    ];

    if (validation.warnings.length > 0) {
      errorText.push('', '**Warnings**:');
      errorText.push(...validation.warnings.map((w) => `- ${w}`));
    }

    errorText.push(
      '',
      '**Prerequisites**:',
      '1. Archive system must be enabled',
      '2. Sprint status must be "complete" or "cancelled"',
      '3. Sprint must be merged into the main checkout (planning/<id>/ or planning/active/<id>/)',
      '4. Any remaining sprint worktree must hold no unmerged work',
      '5. Archive destination must not exist'
    );

    return {
      content: [
        {
          type: 'text',
          text: errorText.join('\n'),
        },
      ],
      isError: true,
    };
  }

  const destination = validation.destination;

  // Load sprint entry for hook context
  const sprint = await loadSprintFromIndex(sprintId);
  if (!sprint) {
    // This shouldn't happen since validation passed, but handle defensively
    return {
      content: [
        {
          type: 'text',
          text: `❌ Sprint ${sprintId} not found in index after validation`,
        },
      ],
      isError: true,
    };
  }

  // commit: true is checked before anything moves (BL-005, D4)
  if (commit) {
    const blocker = archiveCommitBlocker(getProjectRoot());
    if (blocker) {
      return {
        content: [
          {
            type: 'text',
            text: `❌ Cannot archive sprint ${sprintId} with commit: ${blocker}`,
          },
        ],
        isError: true,
      };
    }
  }

  // Dry-run mode - show what would happen
  if (dryRun) {
    let resultText = `🔍 Dry-run: Archive preview for ${sprintId}\n\n`;

    resultText += `**Would archive sprint**:\n`;
    resultText += `- Sprint: ${sprintId}\n`;
    resultText += `- Status: ${sprint.status}\n`;
    resultText += `- Archive Year: ${destination.year}\n`;
    resultText += `- Source: ${destination.sourcePath}\n`;
    resultText += `- Destination: ${destination.destinationPath}\n`;
    resultText += `- Index Path: ${destination.manifestPath}\n`;

    // Check if knowledge extraction would happen
    const archiveConfig = await loadArchiveConfig();
    const wouldExtractKnowledge =
      archiveConfig?.knowledge?.extractOnComplete === true;

    resultText += `\n**Operations that would be performed**:\n`;
    resultText += `1. Create archive year directory: planning/archive/${destination.year}/\n`;
    resultText += `2. Move sprint directory\n`;
    resultText += `3. Update sprint-index.yaml with new path\n`;

    if (wouldExtractKnowledge) {
      resultText += `4. Extract knowledge from sprint artifacts\n`;
      if (archiveConfig?.knowledge?.aggregateOnExtraction) {
        resultText += `5. Aggregate knowledge into planning/knowledge/knowledge-base.yaml\n`;
      }
    } else {
      resultText += `4. Skip knowledge extraction (disabled in archive-config.yaml)\n`;
    }

    if (commit) {
      resultText += `- Then commit only the moved paths on the main checkout's current branch (not pushed)\n`;
    }

    resultText += `\n**To execute archival**:\n`;
    resultText += `Run without dry-run flag: archive-sprint ${sprintId}\n`;

    // Build protocol citations for dry-run
    const dryRunCitations: ProtocolCitation[] = [
      {
        ref: '§2.9.1',
        description: 'Post-completion archival - completed sprints moved to archive/{year}/ for organization',
        satisfied: true,
      },
    ];

    if (wouldExtractKnowledge) {
      dryRunCitations.push({
        ref: '§2.9.1',
        description: 'Knowledge extraction - lessons, patterns, and anti-patterns extracted during archival',
        satisfied: true,
      });
    }

    resultText += `\n---\n\n`;
    resultText += formatProtocolCitationsSection(dryRunCitations);

    return {
      content: [
        {
          type: 'text',
          text: resultText,
        },
      ],
    };
  }

  // Step 2: Execute pre-archive hook (BLOCKING)
  logger.info('Executing pre-archive hook...');
  const worktreePath = getWorktreePath(sprintId);
  const planningDir = destination.sourcePath; // Use active dir for hook context
  const branch = sprint.branch || '';

  const preHookResult = await executeHook('pre-archive', {
    sprintId,
    worktreePath,
    planningDir,
    branch,
  });

  if (preHookResult.executed && preHookResult.exitCode !== 0) {
    // PRE hook failed - BLOCK archival
    logger.error('pre-archive hook failed - aborting archival', {
      exitCode: preHookResult.exitCode,
      stderr: preHookResult.stderr,
    });

    // Build blocking hook citations
    const blockingCitations: ProtocolCitation[] = [
      {
        ref: '§2.2.2',
        description: 'Lifecycle hooks - pre-archive hook blocked archival (PRE-phase is BLOCKING)',
        satisfied: false,
      },
    ];

    let blockText = `❌ Sprint ${sprintId}: Archival blocked by pre-archive hook\n\n`;
    blockText += `**Sprint**: ${sprintId}\n\n`;
    blockText += `**Hook Error**:\n${preHookResult.stderr || preHookResult.error}\n\n`;
    blockText += `Fix the issues reported by the hook and try again.\n\n`;
    blockText += `---\n\n`;
    blockText += formatProtocolCitationsSection(blockingCitations);

    return {
      content: [{
        type: 'text',
        text: blockText,
      }],
      isError: true,
    };
  }

  if (preHookResult.executed && preHookResult.exitCode === 0) {
    logger.info('pre-archive hook passed');
  }

  // Steps 3-4 change repo-level state (planning/ and the index): hold the
  // repo lock so concurrent sessions cannot interleave (Rule S3c)
  const lockedFailure = await withRepoLock(
    `archive-sprint ${sprintId}`,
    async (): Promise<ArchiveSprintResult | null> => {
      // Step 3: Move sprint to archive
      try {
        await moveSprintToArchive(destination, false);
      } catch (error) {
        logger.error(`Failed to move sprint to archive`, error);

        const errorMessage = error instanceof Error ? error.message : String(error);

        return {
          content: [
            {
              type: 'text',
              text: `❌ Sprint ${sprintId}: Failed to move sprint to archive\n\nError: ${errorMessage}\n\nThe sprint directory could not be moved. Please check file system permissions.`,
            },
          ],
          isError: true,
        };
      }

      // Step 4: Update sprint index
      try {
        await updateIndexForArchive(sprintId, destination, false);
      } catch (error) {
        logger.error(`Failed to update sprint index`, error);

        const errorMessage = error instanceof Error ? error.message : String(error);

        return {
          content: [
            {
              type: 'text',
              text: `⚠️  Sprint ${sprintId} moved but index update failed\n\nError: ${errorMessage}\n\nThe sprint was moved to archive but sprint-index.yaml was not updated.\nRun: npm run sprint:index:regenerate`,
            },
          ],
          isError: true,
        };
      }
      return null;
    }
  );
  if (lockedFailure) {
    return lockedFailure;
  }

  // Step 5: Execute post-archive hook (NON-BLOCKING)
  logger.info('Executing post-archive hook...');
  const postHookResult = await executeHook('post-archive', {
    sprintId,
    worktreePath,
    planningDir: destination.destinationPath, // Now in archive location
    branch,
  });

  if (postHookResult.executed && postHookResult.exitCode !== 0) {
    // POST hook failed - NON-BLOCKING (just log warning)
    logger.warn('post-archive hook failed (non-blocking)', {
      exitCode: postHookResult.exitCode,
      stderr: postHookResult.stderr,
    });
  }

  if (postHookResult.executed && postHookResult.exitCode === 0) {
    logger.info('post-archive hook completed successfully');
  }

  // Step 6: Knowledge extraction (if enabled)
  let knowledgeExtracted = false;
  let knowledgeStats = { lessons: 0, patterns: 0, antiPatterns: 0 };

  try {
    const archiveConfig = await loadArchiveConfig();

    if (archiveConfig?.knowledge?.extractOnComplete) {
      logger.info(`Extracting knowledge from ${sprintId}...`);

      // Load sprint entry with updated manifestPath
      const index = await loadSprintIndex();
      const sprint = index.sprints.find((s) => s.id === sprintId);

      if (sprint) {
        // Extract knowledge
        const extracted = await extractKnowledge(sprint);

        // Deduplicate within sprint
        const deduplicated = deduplicateKnowledge(extracted);

        knowledgeStats = {
          lessons: deduplicated.lessons.length,
          patterns: deduplicated.patterns.length,
          antiPatterns: deduplicated.antiPatterns.length,
        };

        // Aggregate into knowledge base if configured
        if (archiveConfig.knowledge.aggregateOnExtraction) {
          await aggregateKnowledge(deduplicated);
          logger.info(
            `Aggregated knowledge: ${knowledgeStats.lessons} lessons, ${knowledgeStats.patterns} patterns, ${knowledgeStats.antiPatterns} anti-patterns`
          );
        }

        knowledgeExtracted = true;
      } else {
        logger.warn(
          `Sprint ${sprintId} not found in index after archive, skipping knowledge extraction`
        );
      }
    } else {
      logger.debug(
        'Knowledge extraction disabled in archive-config.yaml or config not found'
      );
    }
  } catch (error) {
    logger.error(`Knowledge extraction failed for ${sprintId}`, error);
    // Don't fail the whole archival if knowledge extraction fails
  }

  // Paths this archival changed, for the optional commit (BL-005)
  const root = getProjectRoot();
  const archivedPaths = [
    relative(root, destination.sourcePath),
    relative(root, destination.destinationPath),
  ];
  if (knowledgeExtracted && existsSync(join(root, KNOWLEDGE_BASE_PATH))) {
    archivedPaths.push(KNOWLEDGE_BASE_PATH);
  }

  let commitResult: ArchiveCommitResult | null = null;
  if (commit) {
    commitResult = await withRepoLock(`archive-sprint ${sprintId} commit`, async () =>
      commitArchivePaths(root, archivedPaths, `Archive ${sprintId} to planning/archive/${destination.year}/`)
    );
  }

  // Success - build summary
  let resultText = `✅ Sprint ${sprintId} archived successfully!\n\n`;

  resultText += `**Archive Details**:\n`;
  resultText += `- Sprint: ${sprintId}\n`;
  resultText += `- Archive Year: ${destination.year}\n`;
  resultText += `- Location: ${destination.destinationPath}\n`;
  resultText += `- Index Path: ${destination.manifestPath}\n`;

  resultText += `\n**Completed Operations**:\n`;
  resultText += `✅ Created archive year directory\n`;
  resultText += `✅ Moved sprint from ${destination.sourcePath.replace(getProjectRoot() + '/', '')}/ to planning/archive/${destination.year}/\n`;
  resultText += `✅ Updated sprint-index.yaml\n`;

  if (knowledgeExtracted) {
    resultText += `✅ Extracted knowledge: ${knowledgeStats.lessons} lessons, ${knowledgeStats.patterns} patterns, ${knowledgeStats.antiPatterns} anti-patterns\n`;
  } else {
    resultText += `⏭️  Knowledge extraction skipped (disabled in archive-config.yaml)\n`;
  }

  if (commitResult) {
    resultText += `${formatArchiveCommit(commitResult)}\n`;
  }

  resultText += `\n**Sprint is now archived**:\n`;
  resultText += `- No longer appears in check-sprint-status (active sprints only)\n`;
  resultText += `- Still included in sprint-index.yaml for history\n`;
  resultText += `- Still regenerated when running sprint:index:regenerate\n`;

  resultText += `\n**Next Steps**:\n`;
  resultText += `1. Review archived sprint: ${destination.destinationPath}\n`;
  if (commitResult?.committed) {
    resultText += `2. Push the commit (${commitResult.sha}) when ready; the tool does not push\n`;
  } else {
    resultText += `2. The move is an uncommitted change in the main checkout: commit it to main (it is not part of any sprint branch), or archive with \`commit: true\` next time\n`;
  }
  resultText += `3. Remove a remaining worktree with \`cleanup-sprint\` (only allowed once it is merged and clean)\n`;
  resultText += `4. Archive older sprints as needed\n`;

  // Build protocol citations
  const citations: ProtocolCitation[] = [
    {
      ref: '§2.9.1',
      description: `Post-completion archival - sprint moved to archive/${destination.year}/ for organization`,
      satisfied: true,
    },
  ];

  if (knowledgeExtracted) {
    citations.push({
      ref: '§2.9.1',
      description: `Knowledge extraction - ${knowledgeStats.lessons} lessons, ${knowledgeStats.patterns} patterns, ${knowledgeStats.antiPatterns} anti-patterns extracted`,
      satisfied: true,
    });
  }

  resultText += `\n---\n\n`;
  resultText += formatProtocolCitationsSection(citations);

  logger.info(`Sprint ${sprintId} archived successfully to ${destination.destinationPath}`);

  return {
    content: [
      {
        type: 'text',
        text: resultText,
      },
    ],
    archivedPaths,
  };
}
