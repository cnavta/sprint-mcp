/**
 * Tests for compression reference-file handling (BL-018)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { listReferenceFiles, findMissingReferences } from '../reference-files.js';
import { buildCompressionPrompt } from '../compression-engine.js';
import type { CompressionConfig, SemanticInvariants } from '../types.js';

describe('reference-files', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'reference-files-'));
    await mkdir(join(root, 'documentation', 'reference'), { recursive: true });
    await writeFile(join(root, 'documentation', 'reference', 'retro-template.md'), '# retro');
    await writeFile(join(root, 'documentation', 'reference', 'backlog-example.yaml'), 'x: 1');
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('lists existing reference files as repo-relative paths', () => {
    expect(listReferenceFiles(root)).toEqual([
      'documentation/reference/backlog-example.yaml',
      'documentation/reference/retro-template.md',
    ]);
  });

  it('omits excluded files', () => {
    expect(listReferenceFiles(root, ['documentation/reference/backlog-example.yaml'])).toEqual([
      'documentation/reference/retro-template.md',
    ]);
  });

  it('returns [] when the reference directory is missing', async () => {
    await rm(join(root, 'documentation'), { recursive: true });
    expect(listReferenceFiles(root)).toEqual([]);
  });

  it('reports cited paths that do not exist, ignoring trailing punctuation', () => {
    const doc =
      'Read `documentation/reference/retro-template.md`. Then read documentation/reference/backlog-template.md, ' +
      'and documentation/reference/backlog-example.yaml.';
    expect(findMissingReferences(doc, root)).toEqual(['documentation/reference/backlog-template.md']);
  });

  it('constrains the compression prompt to the listed files', () => {
    const invariants = {
      structuralInvariants: { sections: [], rules: [], tables: [], mandatoryKeywords: [] },
      semanticRequirements: [],
      processFlows: [],
      authorityBoundaries: [],
    } as unknown as SemanticInvariants;
    const config = {
      targetTokenReduction: 0.6,
      preserveStructure: true,
      templateReferencePatterns: [],
      sectionOmissionRules: { allowOmission: [], reason: [] },
      llmOptimizations: { preferActiveVoice: true, preferImperativeMood: true, avoidPassiveConstructions: true, maxConsecutiveParagraphs: 3 },
    } as unknown as CompressionConfig;

    const withRefs = buildCompressionPrompt('doc', invariants, config, listReferenceFiles(root));
    expect(withRefs).toContain('`documentation/reference/retro-template.md`');
    expect(withRefs).toContain('NEVER cite any other file path');
    expect(withRefs).not.toContain('[template].md');

    const withoutRefs = buildCompressionPrompt('doc', invariants, config, []);
    expect(withoutRefs).toContain('No reference files exist');
  });
});
