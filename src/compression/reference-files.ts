/**
 * Reference-file handling for AGENTS.md compression
 *
 * The compressor may replace inline examples with pointers to files in
 * documentation/reference/. Those pointers must name files that exist;
 * otherwise agents following the protocol are sent to missing documents.
 *
 * @module compression/reference-files
 */

import { existsSync, readdirSync } from 'fs';
import { join } from 'path';

/** Directory (relative to the repo root) holding reference templates */
export const REFERENCE_DIR = 'documentation/reference';

/**
 * List reference files the compressor may cite
 *
 * @param rootDir - Repository root containing documentation/reference
 * @param excluded - Repo-relative paths that must not be offered (e.g. deprecated formats)
 * @returns Repo-relative paths, sorted; empty if the directory is missing
 */
export function listReferenceFiles(rootDir: string = process.cwd(), excluded: string[] = []): string[] {
  const dir = join(rootDir, REFERENCE_DIR);
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => `${REFERENCE_DIR}/${entry.name}`)
    .filter((path) => !excluded.includes(path))
    .sort();
}

/**
 * Find `documentation/...` paths cited in a document that do not exist
 *
 * @param document - Document text (e.g. compressed AGENTS.md)
 * @param rootDir - Repository root to resolve paths against
 * @returns Unique missing paths, sorted
 */
export function findMissingReferences(document: string, rootDir: string = process.cwd()): string[] {
  const cited = new Set<string>();
  for (const match of document.matchAll(/documentation\/[A-Za-z0-9_./-]+/g)) {
    cited.add(match[0].replace(/[.,;:]+$/, ''));
  }
  return [...cited].filter((path) => !existsSync(join(rootDir, path))).sort();
}
