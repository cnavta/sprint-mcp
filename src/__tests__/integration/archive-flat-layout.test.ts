/**
 * Archiving sprints merged into the flat planning/<id>/ layout (BL-003, D1)
 *
 * Sprints run in worktrees and merge into planning/<id>/ on main. Archiving
 * must work from there, refuse sprints that are not merged, and refuse when a
 * remaining worktree holds unmerged work.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'fs/promises';
import { existsSync, realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { archiveSprintTool } from '../../tools/archive-sprint.js';
import { autoArchiveSprintsTool } from '../../tools/auto-archive-sprints.js';
import { regenerateSprintIndex } from '../../common/sprint-index-manager.js';
import { clearProjectRootCache } from '../../common/project-config.js';

describe('Archiving from the flat planning layout', () => {
  let repo: string;
  let originalCwd: string;
  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;

  const manifest = (id: string, status: string, extra: Record<string, string> = {}) =>
    stringifyYaml({
      id,
      title: `Title ${id}`,
      goal: 'g',
      owner: 'o',
      createdAt: '2025-03-01T00:00:00Z',
      status,
      links: { branch: `feature/${id}-work` },
      ...extra,
    });

  /** Write a sprint's planning dir at `dir` (relative to `root`) */
  async function writeSprint(root: string, id: string, status: string, extra: Record<string, string> = {}) {
    const dir = join(root, 'planning', id);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'sprint-manifest.yaml'), manifest(id, status, extra));
    await writeFile(join(dir, 'retro.md'), `# Retro ${id}\n`);
  }

  /** Commit a sprint's planning dir on main, as a merged PR would */
  async function mergeSprint(id: string, status: string, extra: Record<string, string> = {}) {
    await writeSprint(repo, id, status, extra);
    sh(`git add planning/${id} && git commit -q -m "merge ${id}"`);
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'archive-flat-')));
    sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
    await mkdir(join(repo, 'planning'));
    await writeFile(
      join(repo, 'planning', 'archive-config.yaml'),
      stringifyYaml({
        archive: {
          enabled: true,
          autoArchive: { enabled: true, criteria: 'age', ageDays: 30, keepCount: 10, schedule: 'manual' },
          knowledge: { extractOnComplete: false },
        },
      })
    );
    sh('git add -A && git commit -q -m init');
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(repo, { recursive: true, force: true });
  });

  it('archives a complete sprint from planning/<id>/ and updates the index', async () => {
    await mergeSprint('sprint-20-flat00', 'complete', { completedAt: '2025-04-02T00:00:00Z', completionMode: 'normal' });
    await regenerateSprintIndex();

    const dryRun = await archiveSprintTool({ sprintId: 'sprint-20-flat00', dryRun: true });
    expect(dryRun.isError).toBeFalsy();
    expect(text(dryRun)).toContain(join(repo, 'planning', 'sprint-20-flat00'));
    expect(existsSync(join(repo, 'planning', 'sprint-20-flat00'))).toBe(true);

    const result = await archiveSprintTool({ sprintId: 'sprint-20-flat00' });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain('archived successfully');
    expect(text(result)).toContain('Moved sprint from planning/sprint-20-flat00/ to planning/archive/2025/');
    expect(text(result)).toContain('commit it to main');

    expect(existsSync(join(repo, 'planning', 'sprint-20-flat00'))).toBe(false);
    expect(existsSync(join(repo, 'planning', 'archive', '2025', 'sprint-20-flat00', 'retro.md'))).toBe(true);
    const index = parseYaml(await readFile(join(repo, 'planning', 'sprint-index.yaml'), 'utf-8'));
    expect(index.sprints.find((s: { id: string }) => s.id === 'sprint-20-flat00').manifestPath).toBe(
      'planning/archive/2025/sprint-20-flat00/sprint-manifest.yaml'
    );

    const again = await archiveSprintTool({ sprintId: 'sprint-20-flat00' });
    expect(again.isError).toBe(true);
    expect(text(again)).toContain('already archived');
  });

  it('archives a cancelled sprint under the year it was cancelled', async () => {
    await mergeSprint('sprint-21-cncl00', 'cancelled', {
      cancelledAt: '2024-11-30T00:00:00Z',
      cancellationReason: 'superseded',
    });
    await regenerateSprintIndex();

    const result = await archiveSprintTool({ sprintId: 'sprint-21-cncl00' });
    expect(result.isError).toBeFalsy();
    expect(existsSync(join(repo, 'planning', 'archive', '2024', 'sprint-21-cncl00'))).toBe(true);
  });

  it('refuses an active sprint', async () => {
    await mergeSprint('sprint-22-actv00', 'in-progress');
    await regenerateSprintIndex();

    const result = await archiveSprintTool({ sprintId: 'sprint-22-actv00' });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain("must be 'complete' or 'cancelled'");
  });

  it('refuses a complete sprint that exists only in its worktree (not merged)', async () => {
    const wt = join(repo, '.worktrees', 'sprint-23-wt0000');
    sh(`git worktree add -q "${wt}" -b feature/sprint-23-wt0000-work`);
    await writeSprint(wt, 'sprint-23-wt0000', 'complete', { completedAt: '2025-05-01T00:00:00Z' });
    sh('git add -A && git commit -q -m done', wt);
    await regenerateSprintIndex();

    const result = await archiveSprintTool({ sprintId: 'sprint-23-wt0000' });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('not merged into the main checkout yet');
    expect(existsSync(join(wt, 'planning', 'sprint-23-wt0000'))).toBe(true);
  });

  it('refuses while a merged sprint worktree still holds work made after the merge', async () => {
    const id = 'sprint-24-late00';
    const wt = join(repo, '.worktrees', id);
    sh(`git worktree add -q "${wt}" -b feature/${id}-work`);
    await writeSprint(wt, id, 'complete', { completedAt: '2025-06-01T00:00:00Z' });
    sh('git add -A && git commit -q -m done', wt);
    sh(`git merge -q --squash feature/${id}-work && git commit -q -m "Sprint 24 (squash)"`);

    await writeFile(join(wt, 'late.txt'), 'after merge\n');
    sh('git add late.txt && git commit -q -m late', wt);
    await regenerateSprintIndex();

    const blocked = await archiveSprintTool({ sprintId: id });
    expect(blocked.isError).toBe(true);
    expect(text(blocked)).toContain('still holds work that is not merged');
    expect(text(blocked)).toContain('late.txt');

    // Once the extra work is dropped, the merged sprint can be archived
    sh('git reset -q --hard HEAD~1', wt);
    const archived = await archiveSprintTool({ sprintId: id });
    expect(archived.isError).toBeFalsy();
    expect(text(archived)).toContain('cleanup-sprint');
  });

  describe('auto-archive-sprints (BL-004)', () => {
    const old = { completedAt: '2025-01-15T00:00:00Z', completionMode: 'normal' };

    it('considers complete sprints in both layouts and skips worktrees with unmerged work', async () => {
      await mergeSprint('sprint-30-flat00', 'complete', old);

      // Legacy archive-system layout
      const activeDir = join(repo, 'planning', 'active', 'sprint-31-actv00');
      await mkdir(activeDir, { recursive: true });
      await writeFile(join(activeDir, 'sprint-manifest.yaml'), manifest('sprint-31-actv00', 'complete', old));
      sh('git add -A && git commit -q -m "legacy active sprint"');

      // Merged, but its worktree has work made after the merge
      const id = 'sprint-32-late00';
      const wt = join(repo, '.worktrees', id);
      sh(`git worktree add -q "${wt}" -b feature/${id}-work`);
      await writeSprint(wt, id, 'complete', old);
      sh('git add -A && git commit -q -m done', wt);
      sh(`git merge -q --squash feature/${id}-work && git commit -q -m "Sprint 32 (squash)"`);
      await writeFile(join(wt, 'late.txt'), 'after merge\n');
      sh('git add late.txt && git commit -q -m late', wt);

      // Active sprint is never a candidate
      await mergeSprint('sprint-33-actv00', 'in-progress');
      await regenerateSprintIndex();

      const preview = await autoArchiveSprintsTool({ criteria: 'age', ageDays: 30, dryRun: true });
      const previewText = text(preview);
      expect(preview.isError).toBeFalsy();
      expect(previewText).toContain('Would archive 2 sprints');
      expect(previewText).toContain('sprint-30-flat00 (completed: 2025-01-15, from planning/sprint-30-flat00/)');
      expect(previewText).toContain('sprint-31-actv00 (completed: 2025-01-15, from planning/active/sprint-31-actv00/)');
      expect(previewText).not.toContain('sprint-32-late00');
      expect(previewText).not.toContain('sprint-33-actv00');

      const result = await autoArchiveSprintsTool({ criteria: 'age', ageDays: 30 });
      expect(result.isError).toBeFalsy();
      expect(existsSync(join(repo, 'planning', 'archive', '2025', 'sprint-30-flat00'))).toBe(true);
      expect(existsSync(join(repo, 'planning', 'archive', '2025', 'sprint-31-actv00'))).toBe(true);
      expect(existsSync(join(repo, 'planning', id))).toBe(true);
    });
  });
});
