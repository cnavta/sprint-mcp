/**
 * Tests for sprint context resolution (BL-011, Rule S3a)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { stringify as stringifyYaml } from 'yaml';
import { resolveSprintId, sprintIdFromPath, formatActiveSprintList } from '../sprint-context.js';

describe('sprint-context', () => {
  let testDir: string;
  let originalCwd: string;

  beforeEach(async () => {
    originalCwd = process.cwd();
    testDir = realpathSync(await mkdtemp(join(tmpdir(), 'sprint-context-test-')));
    await mkdir(join(testDir, 'planning'));
    process.chdir(testDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(testDir, { recursive: true, force: true });
  });

  async function addSprint(id: string, status: string) {
    const dir = join(testDir, '.worktrees', id, 'planning', id);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'sprint-manifest.yaml'),
      stringifyYaml({ id, title: `T ${id}`, goal: 'g', owner: 'o', createdAt: '2026-12-01T00:00:00Z', status, links: { branch: `feature/${id}` } })
    );
  }

  describe('sprintIdFromPath', () => {
    it.each([
      ['/repo/.worktrees/sprint-7-abc123', 'sprint-7-abc123'],
      ['/repo/.worktrees/sprint-7-abc123/src/tools', 'sprint-7-abc123'],
      ['C:\\repo\\.worktrees\\sprint-12-x9y8z7\\src', 'sprint-12-x9y8z7'],
      ['/repo', null],
      ['/repo/planning/sprint-7-abc123', null],
      ['/repo/.worktrees/not-a-sprint', null],
      [undefined, null],
    ])('%s → %s', (path, expected) => {
      expect(sprintIdFromPath(path as string | undefined)).toBe(expected);
    });
  });

  describe('resolveSprintId', () => {
    it('uses an explicit sprintId even when other sources exist', async () => {
      await addSprint('sprint-1-aaa111', 'in-progress');
      const r = await resolveSprintId({ sprintId: 'sprint-9-zzz999', cwd: '/r/.worktrees/sprint-1-aaa111' });
      expect(r).toEqual({ ok: true, sprintId: 'sprint-9-zzz999', source: 'explicit' });
    });

    it('infers from the caller cwd inside a sprint worktree', async () => {
      await addSprint('sprint-1-aaa111', 'in-progress');
      await addSprint('sprint-2-bbb222', 'in-progress');
      const r = await resolveSprintId({ cwd: join(testDir, '.worktrees', 'sprint-2-bbb222', 'src') });
      expect(r).toEqual({ ok: true, sprintId: 'sprint-2-bbb222', source: 'cwd' });
    });

    it('infers from the server cwd when it is inside a sprint worktree', async () => {
      await addSprint('sprint-3-ccc333', 'in-progress');
      process.chdir(join(testDir, '.worktrees', 'sprint-3-ccc333'));
      const r = await resolveSprintId({});
      expect(r).toEqual({ ok: true, sprintId: 'sprint-3-ccc333', source: 'server-cwd' });
    });

    it('uses the only active sprint when exactly one is active', async () => {
      await addSprint('sprint-1-aaa111', 'complete');
      await addSprint('sprint-2-bbb222', 'in-progress');
      const r = await resolveSprintId(undefined);
      expect(r).toEqual({ ok: true, sprintId: 'sprint-2-bbb222', source: 'single-active' });
    });

    it('refuses to guess when several sprints are active, listing them', async () => {
      await addSprint('sprint-1-aaa111', 'in-progress');
      await addSprint('sprint-2-bbb222', 'planning');
      const r = await resolveSprintId({ cwd: testDir });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.reason).toContain('2 sprints are active');
        expect(r.active.map((s) => s.id).sort()).toEqual(['sprint-1-aaa111', 'sprint-2-bbb222']);
        expect(formatActiveSprintList(r.active)).toContain('sprint-2-bbb222');
      }
    });

    it('reports when no sprint is active', async () => {
      const r = await resolveSprintId({});
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.reason).toContain('no active sprint');
      }
    });
  });
});
