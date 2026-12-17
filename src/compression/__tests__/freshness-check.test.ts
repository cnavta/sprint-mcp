/**
 * Tests for the key-free AGENTS.md freshness check (BL-012)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  numberedSections,
  definedRuleIds,
  checkCompressed,
  checkAgentsFreshness,
  writeSourceHash,
  sha256,
  SOURCE_HASH_FILE,
} from '../freshness-check.js';

const SOURCE = [
  '# AGENTS.md — Protocol',
  '## 🧱 0. Precedence & Scope',
  '# 🌀 2. Protocol',
  '## 🧭 2.1 Sprint Control Rules',
  '- **S1**: start gate',
  '- **S3a**: one sprint per session',
  '## 2.2.1 Working Directory',
  '```bash',
  '# 9.9 not a section inside a code fence',
  '```',
  '### 2.10 Force Completion Override',
  'See documentation/reference/retro-template.md',
].join('\n');

const COMPRESSED = [
  '## 🧱 0. Precedence',
  '# 🌀 2. Protocol',
  '## 🧭 2.1 Control — S1 start gate; S3a one sprint per session',
  '## 2.2.1 Working Directory',
  '### 2.10 Force Completion Override',
  'Read documentation/reference/retro-template.md',
].join('\n');

describe('parsing', () => {
  it('finds numbered headings outside code fences', () => {
    expect(numberedSections(SOURCE)).toEqual(['0', '2', '2.1', '2.2.1', '2.10']);
  });

  it('finds bold rule IDs', () => {
    expect(definedRuleIds(SOURCE)).toEqual(['S1', 'S3a']);
  });
});

describe('checkCompressed', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'freshness-'));
    mkdirSync(join(root, 'documentation', 'reference'), { recursive: true });
    writeFileSync(join(root, 'documentation', 'reference', 'retro-template.md'), '# retro\n');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('passes when structure is kept and the hash matches', () => {
    const result = checkCompressed(SOURCE, COMPRESSED, sha256(SOURCE), root);
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.checked).toEqual({ sections: 5, rules: 2, references: 1 });
  });

  it('fails when the source changed after compression, or no hash is recorded', () => {
    const edited = checkCompressed(`${SOURCE}\nnew rule text`, COMPRESSED, sha256(SOURCE), root);
    expect(edited.ok).toBe(false);
    expect(edited.problems[0]).toContain('changed since AGENTS.md was compressed');

    const missing = checkCompressed(SOURCE, COMPRESSED, null, root);
    expect(missing.problems[0]).toContain(`${SOURCE_HASH_FILE} is missing`);
  });

  it('names missing sections, rule IDs, and references', () => {
    const broken = COMPRESSED.replace('### 2.10 Force Completion Override', '')
      .replace('S3a one sprint', 'one sprint')
      .replace('retro-template.md', 'gone.md');
    const result = checkCompressed(SOURCE, broken, sha256(SOURCE), root);
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([
      'Sections missing from AGENTS.md: 2.10',
      'Rule IDs missing from AGENTS.md: S3a',
      'AGENTS.md cites missing files: documentation/reference/gone.md',
    ]);
  });

  it('does not take S3 in the compressed text as S3a', () => {
    const result = checkCompressed(SOURCE, COMPRESSED.replace('S3a', 'S3'), sha256(SOURCE), root);
    expect(result.problems).toEqual(['Rule IDs missing from AGENTS.md: S3a']);
  });

  it('writeSourceHash records the hash that checkAgentsFreshness then accepts', () => {
    writeFileSync(join(root, 'AGENTS-uncompressed.md'), SOURCE);
    writeFileSync(join(root, 'AGENTS.md'), COMPRESSED);
    expect(checkAgentsFreshness(root).ok).toBe(false);

    const hash = writeSourceHash(root);
    expect(readFileSync(join(root, SOURCE_HASH_FILE), 'utf-8')).toBe(`${hash}  AGENTS-uncompressed.md\n`);
    expect(checkAgentsFreshness(root).ok).toBe(true);

    // Editing the source without recompressing fails the check
    writeFileSync(join(root, 'AGENTS-uncompressed.md'), `${SOURCE}\n- **S14**: new rule\n`);
    const after = checkAgentsFreshness(root);
    expect(after.ok).toBe(false);
    expect(after.problems.join('\n')).toContain('changed since AGENTS.md was compressed');
    expect(after.problems.join('\n')).toContain('Rule IDs missing from AGENTS.md: S14');
  });
});
