/**
 * Overlap acknowledgement at the start of implementation (sprint-27-iicxrj BL-012, D5)
 *
 * Overlap between active sprints is reported by start-sprint and
 * check-sprint-status. Before a sprint moves from `planning` to
 * `in-progress`, its implementation plan must name every active sprint it
 * overlaps with, and every hot file they share, in its "Concurrent Sprints"
 * section. Naming them is enough: the check doesn't judge how the plan
 * handles the overlap.
 */

import { dirname, join } from 'path';
import { existsSync, readFileSync } from 'fs';
import { logger } from './logger.js';
import { detectSprintOverlaps, type SprintOverlap } from './sprint-overlap.js';
import { isActiveStatus } from './sprint-status.js';
import type { SprintIndex, SprintIndexEntry } from '../types/sprint-index.js';

export const CONCURRENT_SPRINTS_HEADING = 'Concurrent Sprints';

/**
 * The text of the plan's "Concurrent Sprints" section (any heading level),
 * up to the next heading of the same or a higher level. null when absent.
 */
export function concurrentSprintsSection(plan: string): string | null {
  const lines = plan.split('\n');
  const start = lines.findIndex((l) => /^#{1,6}\s+Concurrent Sprints\b/i.test(l.trim()));
  if (start === -1) {
    return null;
  }
  const level = lines[start].trim().match(/^#+/)![0].length;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const m = lines[i].match(/^(#{1,6})\s/);
    if (m && m[1].length <= level) {
      end = i;
      break;
    }
  }
  return lines.slice(start + 1, end).join('\n');
}

export interface MissingAcknowledgement {
  /** The other active sprint */
  sprintId: string;
  /** Whether the section names that sprint */
  sprintNamed: boolean;
  /** Shared hot files the section doesn't name */
  hotFiles: string[];
  overlap: SprintOverlap;
}

export interface AcknowledgementCheck {
  /** Overlaps between this sprint and other active sprints */
  overlaps: SprintOverlap[];
  /** Path of the plan that was read */
  planPath: string;
  planFound: boolean;
  sectionFound: boolean;
  missing: MissingAcknowledgement[];
}

/**
 * Overlaps of `sprintId` that the section doesn't acknowledge
 */
export function findMissingAcknowledgements(
  sprintId: string,
  overlaps: SprintOverlap[],
  section: string | null
): MissingAcknowledgement[] {
  const text = section ?? '';
  const missing: MissingAcknowledgement[] = [];
  for (const overlap of overlaps) {
    const other = overlap.sprints[0] === sprintId ? overlap.sprints[1] : overlap.sprints[0];
    const sprintNamed = text.includes(other);
    const hotFiles = overlap.hotFiles.filter((f) => !text.includes(f));
    if (!sprintNamed || hotFiles.length > 0) {
      missing.push({ sprintId: other, sprintNamed, hotFiles, overlap });
    }
  }
  return missing;
}

/**
 * Check a sprint about to start implementation against the other active
 * sprints. `entry` should carry the sprint's current touches, baseCommit and
 * worktree. The plan is read from the manifest's directory.
 */
export function checkOverlapAcknowledgement(
  entry: SprintIndexEntry,
  index: SprintIndex,
  manifestPath: string,
  root?: string
): AcknowledgementCheck {
  const planPath = join(dirname(manifestPath), 'implementation-plan.md');
  const others = index.sprints.filter((s) => s.id !== entry.id && isActiveStatus(s.status));
  const result: AcknowledgementCheck = {
    overlaps: [],
    planPath,
    planFound: false,
    sectionFound: false,
    missing: [],
  };
  if (others.length === 0) {
    return result;
  }

  const { overlaps } = detectSprintOverlaps([entry, ...others], root);
  result.overlaps = overlaps.filter((o) => o.sprints.includes(entry.id));
  if (result.overlaps.length === 0) {
    return result;
  }

  let section: string | null = null;
  if (existsSync(planPath)) {
    result.planFound = true;
    try {
      section = concurrentSprintsSection(readFileSync(planPath, 'utf-8'));
    } catch (error) {
      logger.warn(`Could not read ${planPath}`, error);
    }
  }
  result.sectionFound = section !== null;
  result.missing = findMissingAcknowledgements(entry.id, result.overlaps, section);
  return result;
}

/** Refusal text for update-sprint-status */
export function formatMissingAcknowledgements(sprintId: string, check: AcknowledgementCheck): string {
  let text = `❌ Sprint ${sprintId}: cannot start implementation until the plan acknowledges its overlap with other active sprints.\n\n`;
  if (!check.planFound) {
    text += `No implementation plan at ${check.planPath}.\n\n`;
  } else if (!check.sectionFound) {
    text += `The plan has no "## ${CONCURRENT_SPRINTS_HEADING}" section.\n\n`;
  }
  text += '**Overlaps to name in the plan\'s Concurrent Sprints section**:\n';
  for (const m of check.missing) {
    const parts: string[] = [];
    if (!m.sprintNamed) parts.push(`the sprint ID ${m.sprintId}`);
    if (m.hotFiles.length > 0) parts.push(`hot file(s) ${m.hotFiles.join(', ')}`);
    text += `- ${m.sprintId}: add ${parts.join(' and ')}`;
    if (m.overlap.files.length > 0) {
      text += ` (both change: ${m.overlap.files.slice(0, 8).join(', ')}${m.overlap.files.length > 8 ? ', …' : ''})`;
    } else if (m.overlap.possible.length > 0) {
      text += ` (declared globs may overlap: ${m.overlap.possible
        .slice(0, 4)
        .map(([a, b]) => `${a} ~ ${b}`)
        .join(', ')})`;
    }
    text += '\n';
  }
  text +=
    '\nSay how the overlap will be handled (who changes what, who merges first). ' +
    'Naming the sprint and the shared hot files is what this check requires; the human approves the handling with the plan.';
  return text;
}
