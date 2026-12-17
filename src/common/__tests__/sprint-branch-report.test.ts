/**
 * Tests for the read-only sprint branch report (BL-019)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { reportSprintBranches, formatBranchReport } from '../sprint-branch-report.js';
import { clearProjectRootCache } from '../project-config.js';
import type { SprintIndexEntry } from '../../types/sprint-index.js';

describe('reportSprintBranches', () => {
  let root: string;
  let repo: string;
  let originalCwd: string;
  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const entry = (id: string, status: string): SprintIndexEntry =>
    ({ id, title: id, status, owner: 'o', createdAt: '2026-01-01T00:00:00Z', manifestPath: '', branch: `feature/${id}-x` }) as SprintIndexEntry;

  /** Create a sprint branch with its manifest and one file, without checking it out in the main checkout */
  async function sprintBranch(id: string): Promise<void> {
    const wt = join(root, `wt-${id}`);
    sh(`git worktree add -q "${wt}" -b feature/${id}-x main`);
    await mkdir(join(wt, 'planning', id), { recursive: true });
    await writeFile(join(wt, 'planning', id, 'sprint-manifest.yaml'), `id: ${id}\n`);
    await writeFile(join(wt, `${id}.txt`), 'work\n');
    sh('git add -A && git commit -q -m work', wt);
    sh(`git worktree remove "${wt}"`);
  }

  function squashMerge(id: string): void {
    sh(`git merge -q --squash feature/${id}-x && git commit -q -m "merge ${id}"`);
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    root = realpathSync(await mkdtemp(join(tmpdir(), 'branch-report-')));
    repo = join(root, 'repo');
    sh(`git init -q --bare -b main ${join(root, 'origin.git')}`, root);
    sh(`git init -q -b main ${repo}`, root);
    sh('git config user.email t@e.com && git config user.name T && git commit -q --allow-empty -m init');
    sh(`git remote add origin ${join(root, 'origin.git')}`);
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(root, { recursive: true, force: true });
  });

  it('marks only merged, fully-contained, not-checked-out branches as deletable, and deletes nothing', async () => {
    await sprintBranch('sprint-1-merged');
    await sprintBranch('sprint-2-extra0');
    await sprintBranch('sprint-3-unmrgd');
    await sprintBranch('sprint-4-cancel');
    await sprintBranch('sprint-5-active');
    await sprintBranch('sprint-6-wtree0');
    squashMerge('sprint-1-merged');
    squashMerge('sprint-2-extra0');
    squashMerge('sprint-6-wtree0');
    sh('git push -q origin main feature/sprint-1-merged-x');

    // Work added to sprint 2 after its merge
    sh('git worktree add -q ../wt2 feature/sprint-2-extra0-x');
    await writeFile(join(root, 'wt2', 'late.txt'), 'late\n');
    sh('git add late.txt && git commit -q -m late', join(root, 'wt2'));
    sh('git worktree remove ../wt2');
    // Sprint 6 is still checked out in a worktree
    sh('git worktree add -q ../wt6 feature/sprint-6-wtree0-x');
    sh('git fetch -q origin');

    const sprints = [
      entry('sprint-1-merged', 'complete'),
      entry('sprint-2-extra0', 'complete'),
      entry('sprint-3-unmrgd', 'complete'),
      entry('sprint-4-cancel', 'cancelled'),
      entry('sprint-5-active', 'in-progress'),
      entry('sprint-6-wtree0', 'complete'),
    ];
    const branchesBefore = sh("git for-each-ref --format='%(refname)'");
    const verdicts = reportSprintBranches(sprints, 'origin/main', repo);
    const byRef = Object.fromEntries(verdicts.map((v) => [v.ref, v]));

    expect(verdicts.filter((v) => v.deletable).map((v) => v.ref)).toEqual([
      'feature/sprint-1-merged-x',
      'origin/feature/sprint-1-merged-x',
    ]);
    expect(byRef['feature/sprint-1-merged-x'].command).toBe('git branch -D feature/sprint-1-merged-x');
    expect(byRef['origin/feature/sprint-1-merged-x'].command).toBe('git push origin --delete feature/sprint-1-merged-x');
    expect(byRef['feature/sprint-2-extra0-x'].reason).toContain('has changes not in the merge');
    expect(byRef['feature/sprint-2-extra0-x'].reason).toContain('late.txt');
    expect(byRef['feature/sprint-3-unmrgd-x'].reason).toBe('complete, not merged into origin/main');
    expect(byRef['feature/sprint-4-cancel-x'].reason).toContain('cancelled');
    expect(byRef['feature/sprint-5-active-x'].reason).toBe('sprint is active');
    expect(byRef['feature/sprint-6-wtree0-x'].reason).toContain('checked out in a worktree');

    const text = formatBranchReport(verdicts, 'origin/main');
    expect(text).toContain('Nothing is deleted');
    expect(text).toContain('Safe to delete (2)');
    expect(text).toContain('Kept (5)');
    expect(sh("git for-each-ref --format='%(refname)'")).toBe(branchesBefore);
  });

  it('reports a branch whose sprint is not in the index as kept', async () => {
    await sprintBranch('sprint-9-ghost0');
    const [verdict] = reportSprintBranches([], 'main', repo);
    expect(verdict).toMatchObject({ ref: 'feature/sprint-9-ghost0-x', deletable: false, reason: 'not in the sprint index' });
  });
});
