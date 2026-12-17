/**
 * Start Sprint Tool
 *
 * Initialize a new sprint with manifest and directory structure.
 * Implements Sprint Protocol section 2.2: Sprint Start
 */

import { detectSprintOverlaps, formatFootprint } from '../common/sprint-overlap.js';
import { join } from 'path';
import { stringify as stringifyYaml } from 'yaml';
import { parse as parseYaml } from 'yaml';
import { logger } from '../common/logger.js';
import { ensureDir, writeFile, fileExists, readFile } from '../common/file-utils.js';
import { loadBacklogConfigSection } from '../common/sprint-config.js';
import { resolveBacklogConfig } from '../backlog/config.js';
import { createBacklogFile } from '../backlog/document.js';
import { initBacklogText } from '../backlog/operations.js';
import { getPlanningDir } from '../common/project-config.js';
import {
  formatProtocolCitationsSection,
  type ProtocolCitation,
} from '../common/response-composer.js';
import type { SprintManifest } from '../types/sprint.js';
import type { SprintIndex, SprintIndexEntry } from '../types/sprint-index.js';
import type { ArchiveConfig } from '../types/archive-config.js';
import {
  verifyMainBranch,
  createWorktree,
  getWorktreePath,
  resolveSprintBase,
  resolveStackBase,
  listSprintBranchNumbers,
  type SprintBase,
} from '../common/git-utils.js';
import { addSprintToIndex, regenerateSprintIndex } from '../common/sprint-index-manager.js';
import { withRepoLock } from '../common/repo-lock.js';
import { loadSprintConfig } from '../common/sprint-config.js';
import { isActiveStatus } from '../common/sprint-status.js';
import { validateSprintIndex } from '../common/sprint-index-validator.js';
import { executeHook } from '../common/hook-manager.js';
import { SPRINT_ID_PATTERN } from '../common/sprint-dependencies.js';
import { findMergedManifest, resolveMainRef } from '../common/sprint-merge-status.js';

interface StartSprintArgs {
  title: string;
  goal: string;
  owner: string;
  /** Sprint IDs this sprint depends on (R7) */
  dependsOn?: string[];
  /** Sprint whose branch this sprint starts from (stacked sprint, R7) */
  stackOn?: string;
  /** The human explicitly approved stacking (required with stackOn, D6) */
  stackApproved?: boolean;
}

interface StartSprintResult {
  content: Array<{
    type: 'text';
    text: string;
  }>;
  isError?: boolean;
}

/**
 * Generate a short hash for the sprint ID
 */
function generateShortHash(): string {
  return Math.random().toString(36).substring(2, 8);
}

/**
 * Check if archive system is enabled
 */
async function isArchiveEnabled(): Promise<boolean> {
  const planningDir = getPlanningDir();
  const configPath = join(planningDir, 'archive-config.yaml');

  if (!(await fileExists(configPath))) {
    return false;
  }

  try {
    const configContent = await readFile(configPath);
    const config = parseYaml(configContent) as { archive: ArchiveConfig };
    return config.archive?.enabled === true;
  } catch {
    return false;
  }
}

/**
 * Get the next sprint number by checking existing sprints (unified worktree model aware)
 *
 * Scans:
 * 1. Worktrees: .worktrees/sprint-N/ (active sprints)
 * 2. Merged sprints: planning/<id>/ (and legacy planning/active/<id>/)
 * 3. Archived sprints: planning/archive/{year}/
 */
async function getNextSprintNumber(): Promise<number> {
  const planningDir = getPlanningDir();
  const archiveEnabled = await isArchiveEnabled();
  const { readdir } = await import('fs/promises');

  const sprintNumbers: number[] = [];

  try {
    // Step 1: Scan worktrees for active sprints (unified worktree model)
    const worktreesDir = join(planningDir, '..', '.worktrees');
    if (await fileExists(worktreesDir)) {
      const worktreeEntries = await readdir(worktreesDir, { withFileTypes: true });
      worktreeEntries
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('sprint-'))
        .forEach((entry) => {
          const match = entry.name.match(/^sprint-(\d+)-/);
          if (match) {
            sprintNumbers.push(parseInt(match[1], 10));
          }
        });
    }

    // Step 2: Scan main repo for completed/legacy sprints
    if (!archiveEnabled) {
      // Flat structure: scan planning/ directly
      const entries = await readdir(planningDir, { withFileTypes: true });
      entries
        .filter((entry) => entry.isDirectory() && entry.name.startsWith('sprint-'))
        .forEach((entry) => {
          const match = entry.name.match(/^sprint-(\d+)-/);
          if (match) {
            sprintNumbers.push(parseInt(match[1], 10));
          }
        });
    } else {
      // Archive structure: scan active/ and archive/*/
      const activeDir = join(planningDir, 'active');
      if (await fileExists(activeDir)) {
        const activeEntries = await readdir(activeDir, { withFileTypes: true });
        activeEntries
          .filter((entry) => entry.isDirectory() && entry.name.startsWith('sprint-'))
          .forEach((entry) => {
            const match = entry.name.match(/^sprint-(\d+)-/);
            if (match) {
              sprintNumbers.push(parseInt(match[1], 10));
            }
          });
      }

      const archiveDir = join(planningDir, 'archive');
      if (await fileExists(archiveDir)) {
        const yearDirs = await readdir(archiveDir, { withFileTypes: true });
        for (const yearDir of yearDirs.filter(d => d.isDirectory())) {
          const yearPath = join(archiveDir, yearDir.name);
          const archivedEntries = await readdir(yearPath, { withFileTypes: true });
          archivedEntries
            .filter((entry) => entry.isDirectory() && entry.name.startsWith('sprint-'))
            .forEach((entry) => {
              const match = entry.name.match(/^sprint-(\d+)-/);
              if (match) {
                sprintNumbers.push(parseInt(match[1], 10));
              }
            });
        }
      }
    }

    return sprintNumbers.length > 0 ? Math.max(...sprintNumbers) + 1 : 1;
  } catch {
    // Directory doesn't exist yet
    return 1;
  }
}

/**
 * Outcome of the locked reservation phase of start-sprint
 */
type SprintReservation =
  | { kind: 'at-capacity'; active: SprintIndexEntry[]; limit: number }
  | { kind: 'error'; message: string }
  | {
      kind: 'created';
      sprintId: string;
      branchName: string;
      worktreePath: string;
      sprintDir: string;
      manifest: SprintManifest;
      archiveEnabled: boolean;
      base: SprintBase;
      otherActive: SprintIndexEntry[];
      limit: number;
      /** Where the backlog skeleton is, or why it wasn't created */
      backlogNote: string;
    };

/**
 * Format active sprints as a markdown list
 */
function formatActiveSprints(active: SprintIndexEntry[]): string {
  if (active.length === 0) {
    return '- (none)';
  }
  return active
    .map(
      (s) =>
        `- ${s.id}: ${s.title} (${s.status})` +
        (s.worktreePath ? ` — worktree ${s.worktreePath}` : '') +
        ` — branch ${s.branch}`
    )
    .join('\n');
}

/**
 * What the other active sprints change, so the new plan can declare overlap
 * (BL-009). Non-fatal: returns '' when there is nothing to show.
 */
function formatOtherFootprints(otherActive: SprintIndexEntry[]): string {
  if (otherActive.length === 0) {
    return '';
  }
  try {
    const { footprints } = detectSprintOverlaps(otherActive);
    return (
      `\n**Files the other active sprints change** (name any overlap in your implementation plan, and list your own files under \`touches\` in the manifest):\n` +
      footprints.map((f) => formatFootprint(f)).join('')
    );
  } catch (error) {
    logger.warn('Could not compute footprints of other active sprints', error);
    return '';
  }
}

/**
 * Highest sprint number referenced anywhere (directories, index, branches) + 1
 *
 * @param index - Freshly regenerated index
 */
async function allocateSprintNumber(index: SprintIndex): Promise<number> {
  const fromDirectories = (await getNextSprintNumber()) - 1;
  const fromIndex = index.sprints.map((s) => parseInt(s.id.match(/^sprint-(\d+)-/)?.[1] ?? '0', 10));
  const fromBranches = listSprintBranchNumbers();
  const highest = Math.max(0, fromDirectories, ...fromIndex, ...fromBranches);
  logger.info(
    `Sprint number allocation: directories=${fromDirectories}, index max=${Math.max(0, ...fromIndex)}, ` +
      `branches max=${Math.max(0, ...fromBranches)} → next ${highest + 1}`
  );
  return highest + 1;
}

/**
 * Why a sprint can't be stacked on `target`, or null when it can (BL-008).
 * Only an active sprint whose work has not merged can be a base: a finished
 * or merged sprint's work is (or will be) on main, so start from main and
 * list it in dependsOn instead.
 */
function stackTargetProblem(target: SprintIndexEntry | null, stackOn: string): string | null {
  if (!target) {
    return `❌ Cannot stack on ${stackOn}: it is not in the sprint index.`;
  }
  if (target.status === 'complete' || target.status === 'cancelled') {
    return (
      `❌ Cannot stack on ${stackOn}: it is ${target.status}. ` +
      `Start from main instead${target.status === 'complete' ? ` and list ${stackOn} in dependsOn until its PR merges` : ''}.`
    );
  }
  const mainRef = resolveMainRef()?.ref;
  if (mainRef && findMergedManifest(stackOn, mainRef)) {
    return `❌ Cannot stack on ${stackOn}: its work is already merged into ${mainRef}. Start from main.`;
  }
  if (!target.branch) {
    return `❌ Cannot stack on ${stackOn}: the index has no branch for it.`;
  }
  return null;
}

/**
 * Capacity check, ID allocation, worktree + artifact creation, index insert
 *
 * MUST be called while holding the repo lock.
 */
async function reserveSprint(sprintArgs: StartSprintArgs): Promise<SprintReservation> {
  // Step 1: Capacity check (Rule S3) from a fresh, manifest-derived index
  const { index } = await regenerateSprintIndex();
  const config = await loadSprintConfig();
  const limit = config.concurrency.maxActiveSprints;
  const active = index.sprints.filter((s) => isActiveStatus(s.status));

  if (active.length >= limit) {
    return { kind: 'at-capacity', active, limit };
  }

  // Step 1b: Dependencies (R7). Each must be a sprint in the index.
  const dependsOn = [...new Set([...(sprintArgs.dependsOn ?? []), ...(sprintArgs.stackOn ? [sprintArgs.stackOn] : [])])];
  const unknownDeps = dependsOn.filter((id) => !index.sprints.some((s) => s.id === id));
  if (unknownDeps.length > 0) {
    return {
      kind: 'error',
      message:
        `❌ Cannot start sprint: dependsOn names sprints that are not in the sprint index: ${unknownDeps.join(', ')}.\n\n` +
        'Check the IDs with check-sprint-status, or run regenerate-sprint-index if the sprint exists.',
    };
  }

  // Step 2: Resolve the base: main (never the main checkout's HEAD), or for a
  // stacked sprint the other sprint's branch (human-approved, D6)
  let base: SprintBase | null;
  let stackTarget: SprintIndexEntry | null = null;
  if (sprintArgs.stackOn) {
    stackTarget = index.sprints.find((s) => s.id === sprintArgs.stackOn) ?? null;
    const problem = stackTargetProblem(stackTarget, sprintArgs.stackOn);
    if (problem) {
      return { kind: 'error', message: problem };
    }
    base = resolveStackBase(stackTarget!.branch);
    if (!base) {
      return {
        kind: 'error',
        message:
          `❌ Cannot stack on ${sprintArgs.stackOn}: its branch ${stackTarget!.branch} exists neither locally nor on origin.\n\n` +
          'Ask that sprint to commit (and push) its work first, or start from main and list it in dependsOn.',
      };
    }
  } else {
    base = resolveSprintBase();
  }
  if (!base) {
    return {
      kind: 'error',
      message:
        '❌ Cannot start sprint: could not resolve origin/main or main as the sprint base.\n\n' +
        'The main branch must exist with at least one commit before starting a sprint.',
    };
  }

  // Step 3: Allocate the sprint ID
  const sprintNumber = await allocateSprintNumber(index);
  const shortHash = generateShortHash();
  const sprintId = `sprint-${sprintNumber}-${shortHash}`;
  logger.info(`Generated sprint ID: ${sprintId}`);

  // Step 4: Create git worktree with feature branch from the base
  const branchName = `feature/${sprintId}-${sprintArgs.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .substring(0, 30)}`;

  const worktreePath = getWorktreePath(sprintId);
  const worktreeCreated = createWorktree(worktreePath, branchName, base.ref);

  if (!worktreeCreated) {
    logger.error('Failed to create worktree for sprint');
    return {
      kind: 'error',
      message: `❌ Failed to create git worktree for sprint ${sprintId}.\n\nWorktree creation failed at: ${worktreePath}\nBranch: ${branchName}\nBase: ${base.ref} (${base.sha})\n\nPlease check git status and try again.`,
    };
  }
  logger.info(`Created worktree: ${worktreePath} from ${base.ref} @ ${base.sha}`);

  // Step 5: Create sprint directory INSIDE worktree (unified model)
  const archiveEnabled = await isArchiveEnabled();
  const worktreePlanningDir = join(worktreePath, 'planning');
  await ensureDir(worktreePlanningDir);

  // Flat structure in the worktree; after PR merge the artifacts are in the
  // main checkout at planning/<id>/ until archived to planning/archive/{year}/
  const sprintDir = join(worktreePlanningDir, sprintId);
  await ensureDir(sprintDir);
  logger.info(`Created sprint directory in worktree: ${sprintDir}`);

  // Step 6: Create sprint manifest
  const manifest: SprintManifest = {
    id: sprintId,
    title: sprintArgs.title,
    goal: sprintArgs.goal,
    owner: sprintArgs.owner,
    createdAt: new Date().toISOString(),
    status: 'planning',
    baseCommit: base.sha,
    ...(dependsOn.length > 0 ? { dependsOn } : {}),
    ...(stackTarget ? { baseSprint: stackTarget.id, baseBranch: stackTarget.branch } : {}),
    links: {
      branch: branchName,
    },
    notes: 'Sprint initialized via MCP start-sprint tool',
  };

  const manifestPath = join(sprintDir, 'sprint-manifest.yaml');
  await writeFile(manifestPath, stringifyYaml(manifest));
  logger.info(`Created sprint manifest: ${manifestPath}`);

  // Step 6.1: Create initial request log
  const requestLogContent = `# Request Log – ${sprintId}

## Request 1
**Timestamp**: ${new Date().toISOString()}
**Prompt**: Start sprint
**Interpretation**: User initiated sprint via MCP start-sprint tool (unified worktree model)

**Details**:
- Title: ${sprintArgs.title}
- Goal: ${sprintArgs.goal}
- Owner: ${sprintArgs.owner}
- Base: ${base.ref} @ ${base.sha}
- Other active sprints at start: ${active.length === 0 ? 'none' : active.map((s) => s.id).join(', ')}
- Depends on: ${dependsOn.length === 0 ? 'none' : dependsOn.join(', ')}${stackTarget ? `\n- Stacked on: ${stackTarget.id} (branch ${stackTarget.branch}); stacking approved by the human (stackApproved)` : ''}

**Actions**:
- Created git worktree: .worktrees/${sprintId}/
- Created feature branch: ${branchName} (from ${base.ref})
- Created planning directory in worktree: .worktrees/${sprintId}/planning/${sprintId}/
- Created sprint-manifest.yaml in worktree

**Artifacts** (all in worktree, on feature branch):
- .worktrees/${sprintId}/planning/${sprintId}/sprint-manifest.yaml
- .worktrees/${sprintId}/planning/${sprintId}/request-log.md

**Note**: This sprint uses the unified worktree model where ALL sprint work (code + planning artifacts)
happens in the worktree. After PR merge, planning artifacts will be in main repo at planning/${sprintId}/${archiveEnabled ? ` (archive later with archive-sprint → planning/archive/<year>/${sprintId}/)` : ''}
`;

  await writeFile(join(sprintDir, 'request-log.md'), requestLogContent);

  // Step 6.2: Create the empty backlog skeleton (sprint-28-cv773z BL-010; non-fatal)
  let backlogNote = '';
  try {
    const section = await loadBacklogConfigSection();
    const config = resolveBacklogConfig(section);
    const text = initBacklogText(config, { sprintId, goal: sprintArgs.goal, status: manifest.status });
    await createBacklogFile(join(sprintDir, config.file), text);
    backlogNote = `- Backlog: .worktrees/${sprintId}/planning/${sprintId}/${config.file} (empty; add items with \`backlog-write\` or \`npm run backlog -- add\`)`;
    logger.info(`Created backlog skeleton: ${join(sprintDir, config.file)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    backlogNote = `- ⚠️  Backlog skeleton not created (${message}); create it with \`backlog-write\` operation init`;
    logger.error(`Could not create backlog skeleton for ${sprintId}: ${message}`);
  }

  // Step 7: Add sprint to index (non-fatal: the index is a regenerable cache)
  try {
    const indexEntry: SprintIndexEntry = {
      id: sprintId,
      title: sprintArgs.title,
      status: manifest.status,
      owner: sprintArgs.owner,
      createdAt: manifest.createdAt,
      manifestPath: `.worktrees/${sprintId}/planning/${sprintId}/sprint-manifest.yaml`,
      branch: branchName,
      worktreePath: `.worktrees/${sprintId}`,
      baseCommit: base.sha,
      ...(dependsOn.length > 0 ? { dependsOn } : {}),
      ...(stackTarget ? { baseSprint: stackTarget.id, baseBranch: stackTarget.branch } : {}),
    };
    await addSprintToIndex(indexEntry);
    logger.info(`Added sprint ${sprintId} to index with worktree manifestPath`);
  } catch (error) {
    logger.warn(`Failed to add sprint to index (non-fatal): ${error}`);
  }

  return {
    kind: 'created',
    sprintId,
    branchName,
    worktreePath,
    sprintDir,
    manifest,
    archiveEnabled,
    base,
    otherActive: active,
    limit,
    backlogNote,
  };
}

export async function startSprintTool(
  args?: Record<string, unknown>
): Promise<StartSprintResult> {
  if (!args || !args.title || !args.goal || !args.owner) {
    throw new Error('Missing required arguments: title, goal, owner');
  }

  const sprintArgs: StartSprintArgs = {
    title: args.title as string,
    goal: args.goal as string,
    owner: args.owner as string,
    dependsOn: args.dependsOn as string[] | undefined,
    stackOn: typeof args.stackOn === 'string' && args.stackOn.trim() !== '' ? args.stackOn.trim() : undefined,
    stackApproved: args.stackApproved === true,
  };

  // Dependencies and stacking (R7, BL-008), checked before anything changes
  if (
    sprintArgs.dependsOn !== undefined &&
    (!Array.isArray(sprintArgs.dependsOn) ||
      !sprintArgs.dependsOn.every((d) => typeof d === 'string' && SPRINT_ID_PATTERN.test(d)))
  ) {
    return {
      content: [{ type: 'text', text: '❌ Cannot start sprint: dependsOn must be a list of sprint IDs (e.g. ["sprint-26-ea3pin"]).' }],
      isError: true,
    };
  }
  if (sprintArgs.stackOn && !SPRINT_ID_PATTERN.test(sprintArgs.stackOn)) {
    return {
      content: [{ type: 'text', text: `❌ Cannot start sprint: stackOn must be a sprint ID, got "${sprintArgs.stackOn}".` }],
      isError: true,
    };
  }
  if (sprintArgs.stackOn && !sprintArgs.stackApproved) {
    return {
      content: [
        {
          type: 'text',
          text:
            `❌ Cannot stack on ${sprintArgs.stackOn} without the human's approval.\n\n` +
            'A stacked sprint starts from another sprint\'s branch instead of main, so its handoff waits until that sprint merges ' +
            'and the branch is rebased onto main (R7). Ask the human to approve stacking explicitly, then call start-sprint again ' +
            'with stackApproved: true and record the approval in the request log. To depend on a sprint without stacking, use dependsOn.',
        },
      ],
      isError: true,
    };
  }

  logger.info('Starting new sprint...', sprintArgs);

  // Step 0: Verify main branch baseline (FOLLOW-002)
  const baselineCheck = verifyMainBranch();
  if (!baselineCheck.exists || !baselineCheck.hasCommits) {
    logger.error('Main branch baseline verification failed', baselineCheck);
    return {
      content: [
        {
          type: 'text',
          text: `❌ Cannot start sprint: ${baselineCheck.error}\n\nThe main branch must exist with at least one commit before starting a sprint. This ensures a stable baseline for feature branches.`,
        },
      ],
      isError: true,
    };
  }
  logger.info('Main branch baseline verified successfully');

  // Steps 1-7 run under the repo lock so concurrent start-sprint calls from
  // different sessions cannot exceed the limit or allocate the same number
  // (Protocol rules S3, S3c). The post-worktree-create hook (which may run a
  // slow dependency install) runs after the lock is released.
  const reservation = await withRepoLock('start-sprint', () => reserveSprint(sprintArgs));

  if (reservation.kind === 'at-capacity') {
    logger.warn(
      `Cannot start sprint: ${reservation.active.length} active sprint(s), limit ${reservation.limit}`
    );
    return {
      content: [
        {
          type: 'text',
          text:
            `❌ Cannot start a new sprint: ${reservation.active.length} active sprint(s) ` +
            `already at the limit of ${reservation.limit} (Rule S3).\n\n` +
            `**Active sprints**:\n${formatActiveSprints(reservation.active)}\n\n` +
            `Complete or cancel one of these sprints, or raise concurrency.maxActiveSprints ` +
            `in planning/sprint-config.yaml (human decision).`,
        },
      ],
      isError: true,
    };
  }

  if (reservation.kind === 'error') {
    return {
      content: [{ type: 'text', text: reservation.message }],
      isError: true,
    };
  }

  const {
    sprintId,
    branchName,
    worktreePath,
    sprintDir,
    manifest,
    archiveEnabled,
    base,
    otherActive,
    limit,
    backlogNote,
  } = reservation;

  // Step 6.5: Execute post-worktree-create hook (if present)
  logger.info('Checking for post-worktree-create hook...');
  let hookOutput = '';
  const hookResult = await executeHook('post-worktree-create', {
    sprintId,
    worktreePath,
    planningDir: sprintDir,
    branch: branchName,
  });

  if (hookResult.executed) {
    if (hookResult.exitCode === 0) {
      logger.info('Post-worktree-create hook completed successfully');
      hookOutput = '\n✅ Worktree setup automated via post-worktree-create hook';
      if (hookResult.stdout) {
        hookOutput += `\n\n**Hook Output**:\n${hookResult.stdout}`;
      }
    } else {
      logger.warn('Post-worktree-create hook failed (non-blocking)', {
        exitCode: hookResult.exitCode,
        stderr: hookResult.stderr,
      });
      hookOutput = '\n⚠️  Post-worktree-create hook failed (non-blocking)';
      if (hookResult.stderr) {
        hookOutput += `\n\n**Error**:\n${hookResult.stderr}`;
      }
      hookOutput += '\n\n**Note**: Hook failure does not prevent sprint creation. Fix hook and run manually if needed.';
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

  // Build validation status message
  let validationStatus = '';
  if (validationResult) {
    if (validationResult.valid && validationResult.warnings.length === 0) {
      validationStatus = '✅ Index validation: All checks passed';
    } else if (validationResult.valid) {
      validationStatus = `⚠️  Index validation: ${validationResult.warnings.length} warning${validationResult.warnings.length > 1 ? 's' : ''} (see logs)`;
    } else {
      validationStatus = `❌ Index validation: ${validationResult.errors.length} error${validationResult.errors.length > 1 ? 's' : ''} (run regenerate-sprint-index)`;
    }
  }

  // Build "Next Steps" section based on hook execution
  const setupStepPrefix = hookResult.executed && hookResult.exitCode === 0
    ? '✅ Worktree setup automated (post-worktree-create hook ran successfully)'
    : hookResult.executed && hookResult.exitCode !== 0
    ? '⚠️  Post-worktree-create hook failed. Manual setup may be needed: `npm ci && npm run build`'
    : '📦 Manual setup needed: `npm ci && npm run build` (or create a post-worktree-create hook)';

  // Build protocol citations
  const citations: ProtocolCitation[] = [
    {
      ref: 'S1',
      description: 'Sprint started on explicit user request',
      satisfied: true,
    },
    {
      ref: '§2.2',
      description: 'Sprint start procedure followed (worktree created, manifest initialized, index updated)',
      satisfied: true,
    },
    {
      ref: 'S3',
      description: `Concurrency limit respected (${otherActive.length + 1} of ${limit} active sprints, checked under repo lock)`,
      satisfied: true,
    },
    {
      ref: 'S3a',
      description: `Work on this sprint only from its worktree (.worktrees/${sprintId}/)`,
      satisfied: true,
    },
  ];

  // Return success message
  const resultText = `✅ Sprint ${sprintId} initialized successfully (unified worktree model)!

**Sprint Details**:
- ID: ${sprintId}
- Title: ${sprintArgs.title}
- Goal: ${sprintArgs.goal}
- Owner: ${sprintArgs.owner}
- Status: ${manifest.status}
- Worktree: .worktrees/${sprintId}/
- Branch: ${branchName}
- Base: ${base.ref} @ ${base.sha.substring(0, 7)} (recorded as baseCommit)${base.warning ? `\n- ⚠️  ${base.warning}` : ''}${manifest.dependsOn ? `\n- Depends on: ${manifest.dependsOn.join(', ')} (handoff waits until each has merged into main)` : ''}${manifest.baseSprint ? `\n- Stacked on: ${manifest.baseSprint} (branch ${manifest.baseBranch}). After it merges, rebase with \`git rebase --onto origin/main ${base.sha.substring(0, 7)}\` and update baseCommit` : ''}
${hookOutput}

**Other Active Sprints** (${otherActive.length + 1} of ${limit} active including this one):
${formatActiveSprints(otherActive)}
${formatOtherFootprints(otherActive)}
**Sprint Artifacts Location** (in worktree, on feature branch):
- Planning directory: .worktrees/${sprintId}/planning/${sprintId}/
- Manifest: .worktrees/${sprintId}/planning/${sprintId}/sprint-manifest.yaml
- Request log: .worktrees/${sprintId}/planning/${sprintId}/request-log.md
${backlogNote}

**Next Steps**:
1. ⚠️  **IMPORTANT**: Change to sprint worktree: \`cd .worktrees/${sprintId}/\`
2. ${setupStepPrefix}
3. Verify branch: \`git branch --show-current\` (should show: ${branchName})
4. Create implementation-plan.md in \`planning/${sprintId}/\` (relative to worktree) and fill the backlog (\`backlog-write\` add)
5. Get user approval for the plan before implementing
6. Update sprint status to 'in-progress' when ready

**CRITICAL - Unified Worktree Model**:
⚠️  **DO NOT leave the worktree directory during sprint work**
✅ All code changes AND planning artifacts are created in .worktrees/${sprintId}/
✅ Use relative paths: \`src/...\` for code, \`planning/${sprintId}/...\` for planning
✅ Commit captures both code and planning together
✅ PR will merge both code and planning artifacts to main

After PR merge, planning artifacts will be in main repo at: planning/${sprintId}/${archiveEnabled ? `\nArchive them later with \`archive-sprint\` (moves them to planning/archive/<year>/${sprintId}/).` : ''}

${validationStatus ? `\n${validationStatus}\n` : ''}
**Index**: planning/sprint-index.yaml updated (manifestPath points to worktree for active sprint)

---

${formatProtocolCitationsSection(citations)}
`;

  return {
    content: [
      {
        type: 'text',
        text: resultText,
      },
    ],
  };
}
