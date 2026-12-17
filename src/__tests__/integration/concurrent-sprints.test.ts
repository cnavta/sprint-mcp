/**
 * End-to-end: several sprints active at once in separate worktrees (BL-014)
 *
 * Real git repository with a bare `origin`. The main checkout is deliberately
 * left on an unrelated branch to prove sprints always branch from main.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, readFile, writeFile, readdir } from 'fs/promises';
import { mkdirSync, writeFileSync } from 'fs';
import { existsSync, realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { parse as parseYaml } from 'yaml';
import { startSprintTool } from '../../tools/start-sprint.js';
import { updateSprintStatusTool } from '../../tools/update-sprint-status.js';
import { checkSprintStatusTool } from '../../tools/check-sprint-status.js';
import { regenerateSprintIndex } from '../../common/sprint-index-manager.js';
import { clearProjectRootCache } from '../../common/project-config.js';
import type { SprintManifest } from '../../types/sprint.js';

type ToolResult = { content: Array<{ text: string }>; isError?: boolean };

describe('Concurrent sprints end to end', () => {
  let root: string;
  let repo: string;
  let origin: string;
  let originalCwd: string;
  let originMainSha: string;

  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const text = (r: ToolResult) => r.content[0].text;
  const idOf = (r: ToolResult) => text(r).match(/sprint-\d+-[a-z0-9]+/)![0];
  const worktree = (id: string) => join(repo, '.worktrees', id);
  const manifestOf = async (id: string) =>
    parseYaml(await readFile(join(worktree(id), 'planning', id, 'sprint-manifest.yaml'), 'utf-8')) as SprintManifest;
  const start = (title: string) => startSprintTool({ title, goal: `Goal for ${title}`, owner: 'tester' });

  beforeEach(async () => {
    originalCwd = process.cwd();
    root = realpathSync(await mkdtemp(join(tmpdir(), 'concurrent-sprints-')));
    origin = join(root, 'origin.git');
    repo = join(root, 'repo');

    sh(`git init -q --bare -b main ${origin}`, root);
    sh(`git init -q -b main ${repo}`, root);
    sh('git config user.email t@example.com && git config user.name Tester');
    await writeFile(join(repo, 'README.md'), '# project\n');
    sh('git add README.md && git commit -q -m init');
    sh(`git remote add origin ${origin} && git push -q -u origin main`);
    originMainSha = sh('git rev-parse origin/main');

    // Main checkout sits on an unrelated branch with its own commit
    sh('git checkout -q -b feature/unrelated');
    await writeFile(join(repo, 'unrelated.txt'), 'not main\n');
    sh('git add unrelated.txt && git commit -q -m unrelated');

    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(root, { recursive: true, force: true });
  });

  it('runs three sprints side by side, refuses a fourth, and keeps state consistent', async () => {
    // --- Three sprints start, each from origin/main --------------------------
    const results = [await start('Alpha'), await start('Beta'), await start('Gamma')];
    expect(results.map((r) => r.isError ?? false)).toEqual([false, false, false]);
    const ids = results.map(idOf);
    expect(new Set(ids).size).toBe(3);

    for (const id of ids) {
      expect((await manifestOf(id)).baseCommit).toBe(originMainSha);
      expect(sh('git rev-parse HEAD', worktree(id))).toBe(originMainSha);
      expect(sh('git branch --show-current', worktree(id))).toMatch(new RegExp(`^feature/${id}-`));
    }
    // Main checkout untouched
    expect(sh('git branch --show-current')).toBe('feature/unrelated');

    // --- A fourth is refused at the default limit of 3 -----------------------
    const fourth = await start('Delta');
    expect(fourth.isError).toBe(true);
    expect(text(fourth)).toContain('limit of 3');
    expect((await readdir(join(repo, '.worktrees'))).sort()).toEqual([...ids].sort());

    // --- Index: one entry per sprint, all active; lives only in main checkout -
    const { index } = await regenerateSprintIndex();
    expect(index.sprints.map((s) => s.id).sort()).toEqual([...ids].sort());
    expect(index.activeSprints).toBe(3);
    expect(existsSync(join(repo, 'planning', 'sprint-index.yaml'))).toBe(true);
    for (const id of ids) {
      expect(existsSync(join(worktree(id), 'planning', 'sprint-index.yaml'))).toBe(false);
      const changed = sh('git status --porcelain --untracked-files=all', worktree(id));
      expect(changed).not.toMatch(/sprint-index/);
      expect(changed).not.toMatch(/\.sprint\.lock/);
    }

    // --- Status updates from inside two different worktrees ------------------
    // (a) server cwd inside worktree A, no sprintId
    process.chdir(join(worktree(ids[0]), 'planning'));
    clearProjectRootCache();
    const updA = await updateSprintStatusTool({ status: 'in-progress' });
    expect(updA.isError).toBeFalsy();
    expect(text(updA)).toContain(ids[0]);

    // (b) server cwd in main checkout, caller passes cwd of worktree B
    process.chdir(repo);
    clearProjectRootCache();
    const updB = await updateSprintStatusTool({ status: 'validating', cwd: join(worktree(ids[1]), 'src') });
    expect(updB.isError).toBeFalsy();
    expect(text(updB)).toContain(ids[1]);

    // (c) neither: ambiguous with three active sprints → refused
    await expect(updateSprintStatusTool({ status: 'in-progress' })).rejects.toThrow('3 sprints are active');

    expect((await manifestOf(ids[0])).status).toBe('in-progress');
    expect((await manifestOf(ids[1])).status).toBe('validating');
    expect((await manifestOf(ids[2])).status).toBe('planning');

    // --- Status report shows all three, at capacity ---------------------------
    const status = text(await checkSprintStatusTool({}));
    expect(status).toContain('3 of 3 allowed');
    expect(status).toContain('At capacity');
    for (const id of ids) {
      expect(status).toContain(id);
    }

    // --- Completing one frees capacity ----------------------------------------
    await updateSprintStatusTool({ sprintId: ids[2], status: 'complete', completionMode: 'normal' });
    const delta = await start('Delta');
    expect(delta.isError).toBeFalsy();
    expect(text(delta)).toContain('3 of 3 active including this one');
    expect((await manifestOf(idOf(delta))).baseCommit).toBe(originMainSha);
  });

  it('allocates distinct numbers to parallel starts racing on the lock', async () => {
    const results = await Promise.all(['R1', 'R2', 'R3'].map(start));

    expect(results.map((r) => r.isError ?? false)).toEqual([false, false, false]);
    const numbers = results.map((r) => parseInt(idOf(r).split('-')[1], 10)).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3]);
    expect(existsSync(join(repo, 'planning', '.sprint.lock'))).toBe(false);
  });

  it('frees a slot when a sprint is cancelled with a reason (BL-001)', async () => {
    sh('mkdir -p planning');
    await writeFile(join(repo, 'planning', 'sprint-config.yaml'), 'concurrency:\n  maxActiveSprints: 1\n');

    const first = await start('Only');
    expect(first.isError ?? false).toBe(false);
    const firstId = idOf(first);

    const blocked = await start('Blocked');
    expect(blocked.isError).toBe(true);
    expect(text(blocked)).toContain('limit of 1');

    const cancelled = (await updateSprintStatusTool({
      sprintId: firstId,
      status: 'cancelled',
      reason: 'Scope moved elsewhere',
    })) as ToolResult;
    expect(cancelled.isError).toBeUndefined();
    expect((await manifestOf(firstId)).cancellationReason).toBe('Scope moved elsewhere');

    const next = await start('Next');
    expect(next.isError ?? false).toBe(false);
    expect(idOf(next)).not.toBe(firstId);
  });


  it('warns about file overlap between active sprints and shows footprints at start (BL-009)', async () => {
    const commitIn = (id: string, files: Record<string, string>) => {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(worktree(id), path)), { recursive: true });
        writeFileSync(join(worktree(id), path), content);
      }
      sh('git add -A && git commit -q -m work', worktree(id));
    };

    const a = idOf(await start('Alpha'));
    const b = idOf(await start('Beta'));
    commitIn(a, { 'src/shared.ts': 'a\n', 'docs/a.md': 'a\n' });
    commitIn(b, { 'src/b-only.ts': 'b\n' });

    // Disjoint changes: no warning
    let status = text(await checkSprintStatusTool({}));
    expect(status).toContain('No file overlap between active sprints');
    expect(status).not.toContain('Possible merge conflicts');

    // Overlap, including a hot file
    commitIn(b, { 'src/shared.ts': 'b\n', 'AGENTS-uncompressed.md': 'b\n' });
    commitIn(a, { 'AGENTS-uncompressed.md': 'a\n' });
    status = text(await checkSprintStatusTool({}));
    expect(status).toContain('Possible merge conflicts between active sprints (1 pair(s))');
    expect(status).toContain(`${a} ↔ ${b} — includes hot file(s): AGENTS-uncompressed.md`);
    expect(status).toContain('Both change: AGENTS-uncompressed.md, src/shared.ts');

    // A new sprint sees what the others change
    const started = text(await start('Gamma'));
    expect(started).toContain('Files the other active sprints change');
    expect(started).toContain(`- ${a}: changes 3 file(s): AGENTS-uncompressed.md, docs/a.md, src/shared.ts`);
    expect(started).toContain(`- ${b}: changes 3 file(s)`);
  });
});
