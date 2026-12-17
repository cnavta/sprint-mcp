/**
 * Tests for sprint overlap detection (BL-008)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';
import { parse as parseYaml } from 'yaml';
import {
  compareFootprints,
  findOverlaps,
  sprintFootprint,
  detectSprintOverlaps,
  HOT_FILES,
  type SprintFootprint,
} from '../sprint-overlap.js';
import type { SprintIndexEntry } from '../../types/sprint-index.js';

const fp = (sprintId: string, files: string[], touches: string[] = []): SprintFootprint => ({
  sprintId,
  files,
  touches,
  notes: [],
});

describe('compareFootprints', () => {
  it('reports files both sprints changed, and hot files among them', () => {
    const o = compareFootprints(
      fp('a', ['src/x.ts', 'AGENTS-uncompressed.md', 'README.md']),
      fp('b', ['src/x.ts', 'AGENTS-uncompressed.md', 'docs/y.md'])
    );
    expect(o?.files).toEqual(['AGENTS-uncompressed.md', 'src/x.ts']);
    expect(o?.hotFiles).toEqual(['AGENTS-uncompressed.md']);
    expect(o?.possible).toEqual([]);
  });

  it('matches a changed file against the other sprint glob in both directions', () => {
    expect(compareFootprints(fp('a', ['src/tools/archive-sprint.ts']), fp('b', [], ['src/tools/archive-*.ts']))?.files).toEqual([
      'src/tools/archive-sprint.ts',
    ]);
    expect(compareFootprints(fp('a', [], ['.github/**']), fp('b', ['.github/workflows/ci.yml']))?.files).toEqual([
      '.github/workflows/ci.yml',
    ]);
  });

  it('treats literal touches entries as declared files', () => {
    const o = compareFootprints(fp('a', [], ['architecture.yaml']), fp('b', ['architecture.yaml']));
    expect(o?.files).toEqual(['architecture.yaml']);
    expect(o?.hotFiles).toEqual(['architecture.yaml']);
  });

  it('reports glob pairs with overlapping literal prefixes as possible overlap', () => {
    const o = compareFootprints(fp('a', [], ['src/tools/**']), fp('b', [], ['src/tools/archive/*.ts', 'docs/**']));
    expect(o?.files).toEqual([]);
    expect(o?.possible).toEqual([['src/tools/**', 'src/tools/archive/*.ts']]);
    expect(compareFootprints(fp('a', [], ['**/*.md']), fp('b', [], ['docs/*.txt']))?.possible).toHaveLength(1);
  });

  it('returns null for disjoint footprints, including sibling directories', () => {
    expect(compareFootprints(fp('a', ['src/a.ts'], ['src/tools/**']), fp('b', ['docs/b.md'], ['src/toolsx/**']))).toBeNull();
  });

  it('findOverlaps checks every pair once', () => {
    const overlaps = findOverlaps([fp('a', ['x']), fp('b', ['x']), fp('c', ['x']), fp('d', ['y'])]);
    expect(overlaps.map((o) => o.sprints)).toEqual([
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
    ]);
  });
});

describe('sprintFootprint (git)', () => {
  let repo: string;
  let base: string;
  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const write = async (root: string, path: string, content = 'x\n') => {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), content);
  };
  const entry = (id: string, extra: Partial<SprintIndexEntry> = {}): SprintIndexEntry =>
    ({
      id,
      title: id,
      status: 'in-progress',
      owner: 'o',
      createdAt: '2026-01-01T00:00:00Z',
      manifestPath: `planning/${id}/sprint-manifest.yaml`,
      branch: `feature/${id}-work`,
      baseCommit: base,
      ...extra,
    }) as SprintIndexEntry;

  /** A sprint worktree with one committed change set */
  async function sprint(id: string, committed: string[]): Promise<string> {
    const wt = join(repo, '.worktrees', id);
    sh(`git worktree add -q "${wt}" -b feature/${id}-work ${base}`);
    await write(wt, `planning/${id}/sprint-manifest.yaml`);
    for (const f of committed) {
      await write(wt, f, `${id}\n`);
    }
    sh('git add -A && git commit -q -m work', wt);
    return wt;
  }

  beforeEach(async () => {
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'overlap-')));
    sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
    await write(repo, 'src/shared.ts');
    await write(repo, 'AGENTS-uncompressed.md');
    sh('git add -A && git commit -q -m init');
    base = sh('git rev-parse HEAD');
  });

  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it('uses the branch diff since baseCommit plus uncommitted worktree changes, without its own planning dir', async () => {
    const wt = await sprint('sprint-1-aaaaaa', ['src/shared.ts', 'src/one.ts']);
    await write(wt, 'docs/draft.md');
    // main moving on does not add main's changes to the sprint footprint
    await write(repo, 'src/main-only.ts');
    sh('git add -A && git commit -q -m main-moves');

    const f = sprintFootprint(entry('sprint-1-aaaaaa', { worktreePath: wt, touches: ['docs/**'] }), repo);
    expect(f.files).toEqual(['docs/draft.md', 'src/one.ts', 'src/shared.ts']);
    expect(f.touches).toEqual(['docs/**']);
    expect(f.notes).toEqual([]);
  });

  it('falls back to touches only, with a note, without baseCommit or branch', () => {
    const noBase = sprintFootprint(entry('sprint-2-bbbbbb', { baseCommit: undefined, touches: ['src/**'] }), repo);
    expect(noBase.files).toEqual([]);
    expect(noBase.notes[0]).toContain('no baseCommit');

    const noBranch = sprintFootprint(entry('sprint-3-cccccc', { touches: ['src/**'] }), repo);
    expect(noBranch.notes[0]).toContain('not found');
    expect(noBranch.touches).toEqual(['src/**']);
  });

  it('detects overlapping sprints and leaves disjoint ones alone', async () => {
    const wtA = await sprint('sprint-4-dddddd', ['src/shared.ts', 'AGENTS-uncompressed.md']);
    const wtB = await sprint('sprint-5-eeeeee', ['src/shared.ts', 'AGENTS-uncompressed.md', 'src/b.ts']);
    const wtC = await sprint('sprint-6-ffffff', ['docs/c.md']);

    const { overlaps } = detectSprintOverlaps(
      [
        entry('sprint-4-dddddd', { worktreePath: wtA }),
        entry('sprint-5-eeeeee', { worktreePath: wtB }),
        entry('sprint-6-ffffff', { worktreePath: wtC }),
      ],
      repo
    );
    expect(overlaps).toHaveLength(1);
    expect(overlaps[0].sprints).toEqual(['sprint-4-dddddd', 'sprint-5-eeeeee']);
    expect(overlaps[0].files).toEqual(['AGENTS-uncompressed.md', 'src/shared.ts']);
    expect(overlaps[0].hotFiles).toEqual(['AGENTS-uncompressed.md']);
  });
});

describe('hot files (BL-010)', () => {
  it('match llm_guidance.hot_file_policy.hot_files in architecture.yaml', () => {
    const architecture = parseYaml(readFileSync(join(process.cwd(), 'architecture.yaml'), 'utf-8'));
    expect([...HOT_FILES]).toEqual(architecture.llm_guidance.hot_file_policy.hot_files);
  });
});
