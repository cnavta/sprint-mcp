/**
 * Overlap detection between active sprints (BL-008)
 *
 * A sprint's footprint is what it has changed plus what it says it will
 * change:
 * - files: `git diff --name-only <baseCommit>...<branch>` plus uncommitted
 *   changes in its worktree
 * - touches: the manifest's declared globs (BL-007)
 *
 * Two footprints overlap when a file of one is a file of the other or
 * matches one of the other's globs (a definite overlap), or when two globs
 * share a literal directory prefix (a possible overlap: the globs may or may
 * not select the same files). Overlaps on hot files — files every sprint
 * tends to edit, such as the protocol and the changelog — are named
 * separately because they nearly always conflict on merge.
 *
 * Detection only warns. It never blocks a sprint.
 */

import { execFileSync } from 'child_process';
import { existsSync } from 'fs';
import { isAbsolute, join } from 'path';
import { minimatch } from 'minimatch';
import { logger } from './logger.js';
import { getProjectRoot } from './project-config.js';
import { touchesOf } from './sprint-touches.js';
import type { SprintIndexEntry } from '../types/sprint-index.js';

/**
 * Files that nearly every sprint changes and that conflict on merge. For
 * package.json the concern is the version field. Must equal
 * llm_guidance.hot_file_policy.hot_files in architecture.yaml (tested).
 */
export const HOT_FILES: readonly string[] = [
  'AGENTS-uncompressed.md',
  'AGENTS.md',
  'architecture.yaml',
  'CHANGELOG.md',
  'package.json',
];

export interface SprintFootprint {
  sprintId: string;
  /** Files the branch changed since baseCommit, plus uncommitted worktree changes */
  files: string[];
  /** Declared globs from the manifest's touches */
  touches: string[];
  /** Why the footprint may be incomplete (e.g. no baseCommit) */
  notes: string[];
}

export interface SprintOverlap {
  sprints: [string, string];
  /** Files both sprints change or declare (definite overlap) */
  files: string[];
  /** Pairs of globs that may select the same files (possible overlap) */
  possible: Array<[string, string]>;
  /** The subset of `files` that are hot files */
  hotFiles: string[];
}

const GLOB_CHARS = /[*?[\]{}!()]/;

function isGlob(pattern: string): boolean {
  return GLOB_CHARS.test(pattern);
}

function git(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 15_000,
    });
  } catch {
    return null;
  }
}

function lines(output: string | null): string[] {
  return (output ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

/** The first ref of the sprint branch that exists: local, then origin */
function resolveBranch(branch: string, root: string): string | null {
  for (const ref of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
    if (git(['rev-parse', '--verify', '--quiet', ref], root) !== null) {
      return ref;
    }
  }
  return null;
}

/** Paths with uncommitted changes in a worktree (tracked and untracked) */
function uncommittedFiles(worktreePath: string): string[] {
  const output = git(['status', '--porcelain', '--untracked-files=all'], worktreePath);
  return lines(output).map((line) => {
    const path = line.slice(3);
    // Renames are "old -> new"; the new path is what the sprint changes
    const arrow = path.indexOf(' -> ');
    return arrow === -1 ? path : path.slice(arrow + 4);
  });
}

/**
 * Compute one sprint's footprint
 *
 * Without a baseCommit or an existing branch the footprint falls back to the
 * declared touches, with a note saying so.
 */
export function sprintFootprint(entry: SprintIndexEntry, root: string = getProjectRoot()): SprintFootprint {
  const footprint: SprintFootprint = {
    sprintId: entry.id,
    files: [],
    touches: touchesOf(entry.touches),
    notes: [],
  };
  const files = new Set<string>();

  const branchRef = entry.branch ? resolveBranch(entry.branch, root) : null;
  if (!entry.baseCommit) {
    footprint.notes.push('no baseCommit in the manifest: committed changes not checked, using touches only');
  } else if (!branchRef) {
    footprint.notes.push(`branch ${entry.branch || '(none)'} not found: committed changes not checked, using touches only`);
  } else {
    const diff = git(['diff', '--name-only', `${entry.baseCommit}...${branchRef}`], root);
    if (diff === null) {
      footprint.notes.push(`could not diff ${entry.baseCommit.slice(0, 7)}...${entry.branch}: using touches only`);
    } else {
      lines(diff).forEach((f) => files.add(f));
    }
  }

  const worktreePath = entry.worktreePath
    ? isAbsolute(entry.worktreePath)
      ? entry.worktreePath
      : join(root, entry.worktreePath)
    : null;
  if (worktreePath && existsSync(worktreePath)) {
    uncommittedFiles(worktreePath).forEach((f) => files.add(f));
  }

  // A sprint's own planning directory never overlaps with another sprint's
  footprint.files = [...files].filter((f) => !f.startsWith(`planning/${entry.id}/`)).sort();
  logger.debug(`Footprint of ${entry.id}`, {
    files: footprint.files.length,
    touches: footprint.touches.length,
    notes: footprint.notes,
  });
  return footprint;
}

/** Directory part of a glob before its first segment with glob characters */
function literalPrefix(pattern: string): string {
  const segments = pattern.split('/');
  const literal: string[] = [];
  for (const segment of segments) {
    if (isGlob(segment)) {
      break;
    }
    literal.push(segment);
  }
  return literal.join('/');
}

/** True when one prefix contains the other ('' contains everything) */
function prefixesOverlap(a: string, b: string): boolean {
  return a === '' || b === '' || a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function matches(path: string, pattern: string): boolean {
  return minimatch(path, pattern, { dot: true });
}

/** Compare two footprints */
export function compareFootprints(a: SprintFootprint, b: SprintFootprint): SprintOverlap | null {
  // Literal touches entries are declared files
  const pathsA = new Set([...a.files, ...a.touches.filter((t) => !isGlob(t))]);
  const pathsB = new Set([...b.files, ...b.touches.filter((t) => !isGlob(t))]);
  const globsA = a.touches.filter(isGlob);
  const globsB = b.touches.filter(isGlob);

  const shared = new Set<string>();
  for (const path of pathsA) {
    if (pathsB.has(path) || globsB.some((g) => matches(path, g))) {
      shared.add(path);
    }
  }
  for (const path of pathsB) {
    if (globsA.some((g) => matches(path, g))) {
      shared.add(path);
    }
  }

  const possible: Array<[string, string]> = [];
  for (const ga of globsA) {
    for (const gb of globsB) {
      if (prefixesOverlap(literalPrefix(ga), literalPrefix(gb))) {
        possible.push([ga, gb]);
      }
    }
  }

  if (shared.size === 0 && possible.length === 0) {
    return null;
  }
  const files = [...shared].sort();
  return {
    sprints: [a.sprintId, b.sprintId],
    files,
    possible,
    hotFiles: files.filter((f) => HOT_FILES.includes(f)),
  };
}

/** Every overlapping pair among the given footprints */
export function findOverlaps(footprints: SprintFootprint[]): SprintOverlap[] {
  const overlaps: SprintOverlap[] = [];
  for (let i = 0; i < footprints.length; i++) {
    for (let j = i + 1; j < footprints.length; j++) {
      const overlap = compareFootprints(footprints[i], footprints[j]);
      if (overlap) {
        overlaps.push(overlap);
      }
    }
  }
  return overlaps;
}

/** Footprints and overlaps of the given (active) sprints */
export function detectSprintOverlaps(
  sprints: SprintIndexEntry[],
  root: string = getProjectRoot()
): { footprints: SprintFootprint[]; overlaps: SprintOverlap[] } {
  const footprints = sprints.map((s) => sprintFootprint(s, root));
  return { footprints, overlaps: findOverlaps(footprints) };
}

/** List at most `max` items, then "… and N more" */
function capped(items: string[], max: number): string {
  if (items.length <= max) {
    return items.join(', ');
  }
  return `${items.slice(0, max).join(', ')} … and ${items.length - max} more`;
}

/** One sprint's footprint for a status listing (BL-009) */
export function formatFootprint(footprint: SprintFootprint, maxFiles = 8): string {
  let text = `- ${footprint.sprintId}: `;
  text += footprint.files.length > 0 ? `changes ${footprint.files.length} file(s): ${capped(footprint.files, maxFiles)}` : 'no changes yet';
  if (footprint.touches.length > 0) {
    text += `; declares touches ${footprint.touches.join(', ')}`;
  }
  text += '\n';
  for (const note of footprint.notes) {
    text += `  (${note})\n`;
  }
  return text;
}

/** Overlap warnings for a status listing (BL-009); empty when there are none */
export function formatOverlaps(overlaps: SprintOverlap[], maxFiles = 8): string {
  if (overlaps.length === 0) {
    return '';
  }
  let text = `⚠️  Possible merge conflicts between active sprints (${overlaps.length} pair(s)):\n`;
  for (const o of overlaps) {
    text += `- ${o.sprints[0]} ↔ ${o.sprints[1]}`;
    text += o.hotFiles.length > 0 ? ` — includes hot file(s): ${o.hotFiles.join(', ')}\n` : '\n';
    if (o.files.length > 0) {
      text += `  Both change: ${capped(o.files, maxFiles)}\n`;
    }
    if (o.possible.length > 0) {
      text += `  Declared globs may overlap: ${capped(
        o.possible.map(([a, b]) => `${a} ~ ${b}`),
        maxFiles
      )}\n`;
    }
  }
  text += 'ℹ️  Coordinate these sprints: the first to merge wins; the other rebases and resolves conflicts before handoff.\n';
  return text;
}
