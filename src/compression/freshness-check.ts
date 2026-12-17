/**
 * Key-free freshness check for AGENTS.md (BL-012)
 *
 * The full validation (compress:validate) asks an LLM whether AGENTS.md keeps
 * every semantic requirement of AGENTS-uncompressed.md. That needs an API key,
 * so it cannot run in CI or for every contributor. This check needs none:
 *
 * 1. Source hash: config/agents-source.sha256 records the SHA-256 of the
 *    AGENTS-uncompressed.md that AGENTS.md was compressed from. The compress
 *    step writes it. A different hash means the source changed without
 *    recompressing.
 * 2. Numbered sections: every numbered heading in the source (0, 1, 2.1,
 *    2.2.1, …) is a heading in AGENTS.md.
 * 3. Rule IDs: every rule defined in bold in the source (**S1**, **S3a**, …)
 *    appears in AGENTS.md.
 * 4. References: every documentation/ path AGENTS.md cites exists.
 *
 * It cannot tell whether the meaning was kept; compress:validate does that.
 */

import { createHash } from 'crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, join } from 'path';
import { findMissingReferences } from './reference-files.js';

export const SOURCE_FILE = 'AGENTS-uncompressed.md';
export const COMPRESSED_FILE = 'AGENTS.md';
export const SOURCE_HASH_FILE = 'config/agents-source.sha256';

export interface FreshnessResult {
  ok: boolean;
  problems: string[];
  checked: { sections: number; rules: number; references: number };
}

export function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf-8').digest('hex');
}

/** Record the hash of the source AGENTS.md was just compressed from */
export function writeSourceHash(rootDir: string = process.cwd()): string {
  const hash = sha256(readFileSync(join(rootDir, SOURCE_FILE), 'utf-8'));
  const path = join(rootDir, SOURCE_HASH_FILE);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${hash}  ${SOURCE_FILE}\n`);
  return hash;
}

/** Markdown lines outside fenced code blocks */
function linesOutsideFences(document: string): string[] {
  const result: string[] = [];
  let inFence = false;
  for (const line of document.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) {
      result.push(line);
    }
  }
  return result;
}

/**
 * Section numbers of the numbered headings, e.g. "## 🧭 2.1 Sprint Control
 * Rules" → "2.1" and "## 🧱 0. Precedence & Scope" → "0"
 */
export function numberedSections(document: string): string[] {
  const numbers: string[] = [];
  for (const line of linesOutsideFences(document)) {
    const match = line.match(/^#{1,6}\s+(?:[^\s\w]+\s+)?(\d+(?:\.\d+)*)\.?\s/u);
    if (match && !numbers.includes(match[1])) {
      numbers.push(match[1]);
    }
  }
  return numbers;
}

/** Rule IDs defined in bold, e.g. **S3a** → "S3a" */
export function definedRuleIds(document: string): string[] {
  const ids = new Set<string>();
  for (const match of document.matchAll(/\*\*([A-Z]{1,2}\d+[a-z]?)\*\*/g)) {
    ids.add(match[1]);
  }
  return [...ids];
}

/** Compare a source and its compressed form (no file system access except references) */
export function checkCompressed(
  source: string,
  compressed: string,
  recordedHash: string | null,
  rootDir: string = process.cwd()
): FreshnessResult {
  const problems: string[] = [];

  const actual = sha256(source);
  if (recordedHash === null) {
    problems.push(
      `${SOURCE_HASH_FILE} is missing: recompress (npm run compress:all) so the source hash is recorded`
    );
  } else if (recordedHash !== actual) {
    problems.push(
      `${SOURCE_FILE} changed since ${COMPRESSED_FILE} was compressed (hash ${actual.slice(0, 12)} ≠ recorded ${recordedHash.slice(0, 12)}): recompress with npm run compress:all`
    );
  }

  const sourceSections = numberedSections(source);
  const compressedSections = new Set(numberedSections(compressed));
  const missingSections = sourceSections.filter((s) => !compressedSections.has(s));
  if (missingSections.length > 0) {
    problems.push(`Sections missing from ${COMPRESSED_FILE}: ${missingSections.join(', ')}`);
  }

  const rules = definedRuleIds(source);
  const missingRules = rules.filter((id) => !new RegExp(`\\b${id}\\b`).test(compressed));
  if (missingRules.length > 0) {
    problems.push(`Rule IDs missing from ${COMPRESSED_FILE}: ${missingRules.join(', ')}`);
  }

  const missingReferences = findMissingReferences(compressed, rootDir);
  if (missingReferences.length > 0) {
    problems.push(`${COMPRESSED_FILE} cites missing files: ${missingReferences.join(', ')}`);
  }
  const references = new Set(compressed.match(/documentation\/[A-Za-z0-9_./-]+/g) ?? []).size;

  return {
    ok: problems.length === 0,
    problems,
    checked: { sections: sourceSections.length, rules: rules.length, references },
  };
}

/** Run the check on the files in rootDir */
export function checkAgentsFreshness(rootDir: string = process.cwd()): FreshnessResult {
  const source = readFileSync(join(rootDir, SOURCE_FILE), 'utf-8');
  const compressed = readFileSync(join(rootDir, COMPRESSED_FILE), 'utf-8');
  const hashPath = join(rootDir, SOURCE_HASH_FILE);
  const recorded = existsSync(hashPath) ? readFileSync(hashPath, 'utf-8').trim().split(/\s+/)[0] || null : null;
  return checkCompressed(source, compressed, recorded, rootDir);
}
