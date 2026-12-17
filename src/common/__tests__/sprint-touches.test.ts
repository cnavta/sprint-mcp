/**
 * Tests for the optional manifest field `touches` (BL-007)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { isValidTouches, touchesOf } from '../sprint-touches.js';
import { regenerateSprintIndex } from '../sprint-index-manager.js';
import { validateSprintIndex } from '../sprint-index-validator.js';
import { clearProjectRootCache } from '../project-config.js';

describe('touches helpers', () => {
  it('accepts an absent value or a list of non-empty strings', () => {
    expect(isValidTouches(undefined)).toBe(true);
    expect(isValidTouches([])).toBe(true);
    expect(isValidTouches(['src/**', 'AGENTS-uncompressed.md'])).toBe(true);
  });

  it('rejects non-lists and lists with non-string or empty entries', () => {
    expect(isValidTouches('src/**')).toBe(false);
    expect(isValidTouches(null)).toBe(false);
    expect(isValidTouches(['src/**', 3])).toBe(false);
    expect(isValidTouches(['  '])).toBe(false);
  });

  it('touchesOf keeps only usable globs', () => {
    expect(touchesOf(undefined)).toEqual([]);
    expect(touchesOf('src/**')).toEqual([]);
    expect(touchesOf([' src/** ', 7, '', null, 'docs/*.md'])).toEqual(['src/**', 'docs/*.md']);
  });
});

describe('touches in the sprint index', () => {
  let repo: string;
  let originalCwd: string;

  const writeManifest = async (id: string, touches: unknown) => {
    const dir = join(repo, 'planning', id);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'sprint-manifest.yaml'),
      stringifyYaml({
        id,
        title: id,
        goal: 'g',
        owner: 'o',
        createdAt: '2026-01-01T00:00:00Z',
        status: 'complete',
        completedAt: '2026-01-02T00:00:00Z',
        completionMode: 'normal',
        links: { branch: `feature/${id}-x` },
        ...(touches === undefined ? {} : { touches }),
      })
    );
  };

  beforeEach(async () => {
    originalCwd = process.cwd();
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'touches-')));
    execSync('git init -q -b main && git config user.email t@e.com && git config user.name T && git commit -q --allow-empty -m init', {
      cwd: repo,
    });
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(repo, { recursive: true, force: true });
  });

  it('copies touches into the index and warns only about invalid values', async () => {
    await writeManifest('sprint-1-valid0', ['src/tools/**', 'AGENTS-uncompressed.md']);
    await writeManifest('sprint-2-strng0', 'src/**');
    await writeManifest('sprint-3-mixed0', ['src/**', 42]);
    await writeManifest('sprint-4-none00', undefined);
    await regenerateSprintIndex();

    const index = parseYaml(await readFile(join(repo, 'planning', 'sprint-index.yaml'), 'utf-8'));
    const byId = (id: string) => index.sprints.find((s: { id: string }) => s.id === id);
    expect(byId('sprint-1-valid0').touches).toEqual(['src/tools/**', 'AGENTS-uncompressed.md']);
    expect(byId('sprint-4-none00').touches).toBeUndefined();

    const result = await validateSprintIndex();
    const flagged = result.warnings.filter((w) => w.code === 'INVALID_TOUCHES').map((w) => w.sprintId);
    expect(flagged.sort()).toEqual(['sprint-2-strng0', 'sprint-3-mixed0']);
    expect(touchesOf(byId('sprint-3-mixed0').touches)).toEqual(['src/**']);
  });
});
