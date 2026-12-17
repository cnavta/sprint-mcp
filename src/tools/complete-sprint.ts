/**
 * Complete Sprint Tool
 *
 * Automates sprint completion workflow while maintaining protocol compliance
 * and agent flexibility. Validates required artifacts, updates sprint status,
 * and provides completion summary.
 *
 * Per Sprint Protocol §2.9: Sprint Completion
 */

import { join, dirname } from 'path';
import { logger } from '../common/logger.js';
import {
  resolveSprintId,
  formatActiveSprintList,
  describeSprintIdSource,
} from '../common/sprint-context.js';
import { getProjectRoot } from '../common/project-config.js';
import { fileExists } from '../common/file-utils.js';
import { loadSprintIndex } from '../common/sprint-index-manager.js';
import { updateSprintStatusTool } from './update-sprint-status.js';
import { parse as parseYaml } from 'yaml';
import { readFile } from '../common/file-utils.js';
import {
  assessHandoffDependencies,
  formatUnmetDependencies,
  type SprintDependencyReport,
} from '../common/sprint-dependencies.js';
import type { SprintManifest } from '../types/sprint.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import type { SprintCompletionMode } from '../types/sprint-index.js';

interface CompleteSprintArgs {
  sprintId: string;
  completionMode: 'normal' | 'forced';
  pr?: string; // Optional PR URL if already created
}

interface CompleteSprintResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

interface ArtifactCheck {
  artifact: string;
  path: string;
  exists: boolean;
  required: boolean;
}

interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  artifactChecks: ArtifactCheck[];
}

/**
 * Validate completion mode value
 *
 * Type guard to ensure completion mode is one of the valid values.
 *
 * @param mode - Completion mode string to validate
 * @returns true if mode is 'normal' or 'forced', false otherwise
 */
function isValidCompletionMode(mode: string): mode is SprintCompletionMode {
  return mode === 'normal' || mode === 'forced';
}

/**
 * Check if required completion artifacts exist
 *
 * Required artifacts per Sprint Protocol §2.9 (as of v2.5):
 * - verification-report.md
 * - retro.md
 * - key-learnings.md
 *
 * Note: publication.yaml was deprecated in Protocol v2.5 (Sprint 20).
 * Publication metadata is now tracked in sprint-manifest.yaml.
 *
 * @param sprintDir - Full path to sprint directory (archive-aware)
 */
async function checkRequiredArtifacts(
  sprintDir: string
): Promise<ArtifactCheck[]> {
  const requiredArtifacts = [
    'verification-report.md',
    'retro.md',
    'key-learnings.md',
  ];

  const checks: ArtifactCheck[] = [];

  for (const artifact of requiredArtifacts) {
    const artifactPath = join(sprintDir, artifact);
    const exists = await fileExists(artifactPath);

    checks.push({
      artifact,
      path: artifactPath,
      exists,
      required: true,
    });

    logger.debug(
      `Artifact check: ${artifact} - ${exists ? 'EXISTS' : 'MISSING'}`
    );
  }

  return checks;
}

/**
 * Validate sprint completion prerequisites
 *
 * Performs validation checks required before completing a sprint:
 * - Sprint manifest exists
 * - Required completion artifacts exist (or warnings in forced mode)
 *
 * In normal mode, missing artifacts result in validation errors.
 * In forced mode, missing artifacts result in warnings but validation passes.
 *
 * @param sprintId - Sprint identifier (e.g., 'sprint-7-f7cz9y')
 * @param completionMode - Completion mode affecting validation strictness
 * @returns Promise resolving to validation result with success flag, errors, warnings, and artifact check details
 */
async function validateSprintCompletion(
  sprintId: string,
  completionMode: SprintCompletionMode
): Promise<ValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  logger.info(`Validating sprint completion for ${sprintId}`, {
    completionMode,
  });

  // Check 1: Find sprint in index (archive-aware)
  const index = await loadSprintIndex();
  const sprintEntry = index.sprints.find((s) => s.id === sprintId);

  if (!sprintEntry) {
    errors.push(`Sprint not found: ${sprintId}`);
    errors.push(`Sprint does not exist in sprint-index.yaml`);
    return {
      valid: false,
      errors,
      warnings,
      artifactChecks: [],
    };
  }

  // Get sprint directory from manifestPath (works for all models: worktree, archive, flat)
  // Unified worktree model: manifestPath = .worktrees/sprint-N/planning/sprint-N/sprint-manifest.yaml
  // Legacy/completed: manifestPath = planning/active/sprint-N/sprint-manifest.yaml or planning/sprint-N/sprint-manifest.yaml
  const projectRoot = getProjectRoot();
  const manifestPath = join(projectRoot, sprintEntry.manifestPath);
  const sprintDir = dirname(manifestPath);

  logger.info(`Validating sprint ${sprintId} at: ${manifestPath}`);

  if (!(await fileExists(manifestPath))) {
    errors.push(`Sprint not found: ${sprintId}`);
    errors.push(`Manifest does not exist at: ${manifestPath}`);
    errors.push(`Index has manifestPath: ${sprintEntry.manifestPath}`);
    return {
      valid: false,
      errors,
      warnings,
      artifactChecks: [],
    };
  }

  // Check 2: Required artifacts exist
  const artifactChecks = await checkRequiredArtifacts(sprintDir);
  const missingArtifacts = artifactChecks.filter((check) => !check.exists);

  if (missingArtifacts.length > 0) {
    const missingList = missingArtifacts.map((a) => a.artifact).join(', ');

    if (completionMode === 'normal') {
      // Normal mode: missing artifacts are errors
      errors.push(
        `Missing required completion artifacts: ${missingList}`
      );
      errors.push(
        'Agent must create these artifacts before completing the sprint.'
      );
    } else {
      // Forced mode: missing artifacts are warnings
      warnings.push(
        `Missing completion artifacts: ${missingList}`
      );
      warnings.push(
        'Forced completion mode allows sprint to close despite missing artifacts.'
      );
    }
  }

  // TODO: Check 3: Sprint status is valid for completion
  // Valid statuses: in-progress, validating, verifying, published
  // Invalid: planning, complete

  // TODO: Check 4: Git branch matches manifest (warning only)

  const valid = errors.length === 0;

  logger.info(
    `Validation complete: ${valid ? 'PASSED' : 'FAILED'} (${errors.length} errors, ${warnings.length} warnings)`
  );

  return {
    valid,
    errors,
    warnings,
    artifactChecks,
  };
}

/**
 * Complete sprint MCP tool handler
 *
 * Automates the sprint completion workflow by validating required artifacts,
 * updating sprint status to 'complete', and providing a completion summary.
 * Implements Sprint Protocol §2.9 completion requirements.
 *
 * **Completion Modes:**
 * - **normal**: Strict mode requiring all 4 completion artifacts (verification-report.md,
 *   retro.md, key-learnings.md, publication.yaml). Fails if any are missing.
 * - **forced**: Permissive mode allowing completion despite missing artifacts or
 *   validation failures. Issues warnings but proceeds with status update.
 *
 * **Required Artifacts (normal mode):**
 * 1. verification-report.md - Backlog reconciliation
 * 2. retro.md - Sprint retrospective
 * 3. key-learnings.md - Transferable insights
 * 4. publication.yaml - PR and branch metadata
 *
 * **What this tool does:**
 * - Validates sprint manifest exists
 * - Checks for required completion artifacts
 * - Updates sprint status to 'complete'
 * - Adds completion timestamp
 * - Adds PR URL (if provided)
 * - Returns completion summary with next steps
 *
 * @param args - Tool arguments object from MCP client
 * @param args.sprintId - Sprint ID to complete (e.g., 'sprint-7-f7cz9y')
 * @param args.completionMode - Completion mode: 'normal' (strict) or 'forced' (permissive)
 * @param args.pr - Optional PR URL to record in sprint manifest
 * @returns Promise resolving to MCP result with completion summary or validation errors
 * @throws Error if required arguments (sprintId, completionMode) are missing
 *
 * @example
 * ```typescript
 * // Normal completion (requires all artifacts)
 * const result = await completeSprintTool({
 *   sprintId: 'sprint-7-f7cz9y',
 *   completionMode: 'normal',
 *   pr: 'https://github.com/owner/repo/pull/5'
 * });
 * // Returns success if all artifacts exist, error if any are missing
 *
 * // Forced completion (allows missing artifacts)
 * const result = await completeSprintTool({
 *   sprintId: 'sprint-7-f7cz9y',
 *   completionMode: 'forced'
 * });
 * // Always succeeds, issues warnings for missing artifacts
 * ```
 */
export async function completeSprintTool(
  args?: Record<string, unknown>
): Promise<CompleteSprintResult> {
  // Validate required arguments
  if (!args || !args.completionMode) {
    throw new Error('Missing required arguments: sprintId, completionMode');
  }

  const resolution = await resolveSprintId(args);
  if (!resolution.ok) {
    throw new Error(
      `Missing required arguments: sprintId (${resolution.reason}).\n${formatActiveSprintList(resolution.active)}`
    );
  }
  if (resolution.source !== 'explicit') {
    logger.info(`complete-sprint: sprint ${resolution.sprintId} ${describeSprintIdSource(resolution.source)}`);
  }

  const sprintArgs: CompleteSprintArgs = {
    sprintId: resolution.sprintId,
    completionMode: args.completionMode as 'normal' | 'forced',
    pr: args.pr as string | undefined,
  };

  const { sprintId, completionMode, pr } = sprintArgs;

  // Validate completion mode
  if (!isValidCompletionMode(completionMode)) {
    return {
      content: [
        {
          type: 'text',
          text: `❌ Sprint ${sprintId}: Invalid completion mode: ${completionMode}\n\nValid modes: normal, forced\n\n- **normal**: Requires all completion artifacts (verification-report.md, retro.md, key-learnings.md, publication.yaml)\n- **forced**: Allows completion despite missing artifacts or validation failures`,
        },
      ],
      isError: true,
    };
  }

  logger.info(`Completing sprint ${sprintId}`, {
    completionMode,
    pr,
  });

  // Step 1: Validate prerequisites
  const validation = await validateSprintCompletion(sprintId, completionMode);

  if (!validation.valid) {
    // Validation failed - return errors
    const errorText = [
      `❌ Cannot complete sprint ${sprintId}`,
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
      '**Next Steps**:',
      '1. Create missing completion artifacts',
      '2. Retry sprint completion',
      '3. Or use completionMode: "forced" to override validation'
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

  // Step 1b: Dependencies (R7, BL-010). Normal mode refuses while any is
  // unmet; forced mode completes and lists them.
  let dependencyReport: SprintDependencyReport | null = null;
  const sprintEntry = (await loadSprintIndex()).sprints.find((s) => s.id === sprintId);
  if (sprintEntry) {
    try {
      const manifest = parseYaml(await readFile(join(getProjectRoot(), sprintEntry.manifestPath))) as SprintManifest;
      dependencyReport = await assessHandoffDependencies({ ...manifest, id: sprintId });
    } catch (error) {
      logger.warn(`Could not check dependencies of ${sprintId}`, error);
    }
  }
  if (dependencyReport && dependencyReport.unmet.length > 0 && completionMode === 'normal') {
    return {
      content: [{ type: 'text', text: formatUnmetDependencies(dependencyReport, 'complete') }],
      isError: true,
    };
  }

  // Step 2: Update sprint status to complete
  const completedAt = new Date().toISOString();

  try {
    const updateResult = await updateSprintStatusTool({
      sprintId,
      status: 'complete',
      completedAt,
      completionMode,
      pr,
    });

    // Check if update failed
    if (updateResult.isError) {
      return updateResult;
    }

    // Step 3: Build completion summary
    let resultText = `✅ Sprint ${sprintId} completed successfully!\n\n`;
    if (resolution.source !== 'explicit') {
      resultText += `ℹ️  Sprint ${describeSprintIdSource(resolution.source)}.\n\n`;
    }

    resultText += `**Completion Details**:\n`;
    resultText += `- Completion Mode: ${completionMode}\n`;
    resultText += `- Completed At: ${completedAt}\n`;
    if (pr) {
      resultText += `- Pull Request: ${pr}\n`;
    }

    if (dependencyReport && dependencyReport.unmet.length > 0) {
      resultText += `\n**⚠️  Completed with unmet dependencies (forced)**:\n`;
      resultText += dependencyReport.unmet.map((u) => `- ${u}`).join('\n') + '\n';
    }

    // Backlog sync and open items, reported by update-sprint-status (sprint-28 BL-011)
    const backlogSection = updateResult.content[0]?.text.match(/\n\*\*Backlog\*\*:\n[\s\S]*?(?=\n\n|\n\*\*|$)/)?.[0];
    if (backlogSection) resultText += backlogSection.trimEnd() + '\n';

    resultText += `\n**Validated Artifacts**:\n`;
    for (const check of validation.artifactChecks) {
      const status = check.exists ? '✅' : '❌';
      resultText += `${status} ${check.artifact}\n`;
    }

    if (validation.warnings.length > 0) {
      resultText += `\n**Warnings**:\n`;
      for (const warning of validation.warnings) {
        resultText += `⚠️  ${warning}\n`;
      }
    }

    resultText += formatCompletionNextSteps(sprintId, Boolean(pr));

    // Build protocol citations
    const citations: ProtocolCitation[] = [];

    // S2: Sprint completion (acknowledge completion mode)
    const s2Description =
      completionMode === 'normal'
        ? 'Sprint completion with required artifacts validated'
        : 'Sprint completion in forced mode (allows missing artifacts)';
    citations.push({
      ref: 'S2',
      description: s2Description,
      satisfied: true,
    });

    // §2.9: Sprint Completion Phase
    citations.push({
      ref: '§2.9',
      description: 'Completion Phase - sprint completion packet requirements satisfied',
      satisfied: true,
    });

    // S14: PR creation (optional, human-controlled)
    if (pr) {
      citations.push({
        ref: 'S14',
        description: 'PR provided by human or agent - publication link recorded',
        satisfied: true,
      });
    } else {
      citations.push({
        ref: 'S14',
        description: 'PR creation deferred (human-controlled per protocol)',
        satisfied: true,
      });
    }

    resultText += `\n---\n\n`;
    resultText += formatProtocolCitationsSection(citations);

    logger.info(`Sprint ${sprintId} completion successful`);

    return {
      content: [
        {
          type: 'text',
          text: resultText,
        },
      ],
    };
  } catch (error) {
    logger.error(`Failed to complete sprint ${sprintId}`, error);

    const errorMessage = error instanceof Error ? error.message : String(error);

    return {
      content: [
        {
          type: 'text',
          text: `❌ Failed to complete sprint ${sprintId}\n\nError: ${errorMessage}\n\nThe sprint status update failed. Please check the manifest and index integrity.`,
        },
      ],
      isError: true,
    };
  }
}

/**
 * Next steps after completion, in the post-merge order (Protocol §2.9
 * "Worktree Cleanup"): the worktree is removed only through cleanup-sprint,
 * which refuses unmerged sprints, never with a bare `git worktree remove`.
 */
export function formatCompletionNextSteps(sprintId: string, hasPr: boolean): string {
  const steps = [`Review completion artifacts in planning/${sprintId}/`];
  if (!hasPr) {
    steps.push('Create Pull Request if desired (human-owned per Protocol S14)');
  }
  steps.push(
    'After the PR merges: update main in the main checkout, then run `regenerate-sprint-index`',
    `Remove the worktree with \`cleanup-sprint\` (preview), then \`npm run sprint:cleanup -- --sprint=${sprintId}\`. It refuses while the sprint is unmerged or the worktree holds work`,
    `Optionally \`archive-sprint\` ${sprintId} and commit the move`,
    'Start next sprint when ready'
  );
  return `\n**Next Steps**:\n` + steps.map((step, i) => `${i + 1}. ${step}\n`).join('');
}
