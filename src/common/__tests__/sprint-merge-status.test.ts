/**
 * Tests for sprint merge detection and worktree assessment (BL-005)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { clearProjectRootCache } from '../project-config.js';
import {
  resolveMainRef,
  findMergedManifest,
  inspectWorktree,
  assessSprintWorktree,
  checkMergedContent,
} from '../sprint-merge-status.js';

describe('sprint-merge-status', () => {
  let repo: string;
  let originalCwd: string;
  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();

  async function commitManifest(path: string, status: string) {
    await mkdir(join(repo, path, '..'), { recursive: true });
    await writeFile(join(repo, path), `id: x\nstatus: ${status}\n`);
    sh(`git add "${path}" && git commit -q -m "add ${path}"`);
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'merge-status-')));
    sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
    sh('git commit -q --allow-empty -m init');
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(repo, { recursive: true, force: true });
  });

  it('resolves main when there is no origin, and prefers origin/main when it exists', () => {
    expect(resolveMainRef()).toEqual({ ref: 'main', fetched: false });
    sh('git update-ref refs/remotes/origin/main main');
    expect(resolveMainRef()?.ref).toBe('origin/main');
  });

  it('finds a merged manifest in the flat, active, and archive layouts', async () => {
    await commitManifest('planning/sprint-1-flat00/sprint-manifest.yaml', 'complete');
    await commitManifest('planning/active/sprint-2-actv00/sprint-manifest.yaml', 'complete');
    await commitManifest('planning/archive/2026/sprint-3-arch00/sprint-manifest.yaml', 'cancelled');

    expect(findMergedManifest('sprint-1-flat00', 'main')).toEqual({
      path: 'planning/sprint-1-flat00/sprint-manifest.yaml',
      status: 'complete',
    });
    expect(findMergedManifest('sprint-2-actv00', 'main')?.path).toBe('planning/active/sprint-2-actv00/sprint-manifest.yaml');
    expect(findMergedManifest('sprint-3-arch00', 'main')?.status).toBe('cancelled');
    expect(findMergedManifest('sprint-4-none00', 'main')).toBeNull();
  });

  it('does not match a sprint ID that is a prefix of another', async () => {
    await commitManifest('planning/sprint-1-abc123x/sprint-manifest.yaml', 'complete');
    expect(findMergedManifest('sprint-1-abc123', 'main')).toBeNull();
  });

  it('reports uncommitted changes and commits not on main (no remotes)', async () => {
    const wt = join(repo, '.worktrees', 'sprint-5-wt0000');
    sh(`git worktree add -q "${wt}" -b feature/sprint-5-wt0000-x`);
    expect(inspectWorktree(wt, 'main')).toEqual({ uncommitted: false, unpushedCommits: 0 });

    await writeFile(join(wt, 'scratch.txt'), 'x');
    expect(inspectWorktree(wt, 'main').uncommitted).toBe(true);

    sh('git add scratch.txt && git commit -q -m work', wt);
    expect(inspectWorktree(wt, 'main')).toEqual({ uncommitted: false, unpushedCommits: 1 });
  });

  it('classifies worktrees by status and merge state', async () => {
    const wt = join(repo, '.worktrees', 'sprint-6-cls000');
    sh(`git worktree add -q "${wt}" -b feature/sprint-6-cls000-x`);

    expect(assessSprintWorktree('sprint-6-cls000', wt, undefined, 'main').disposition).toBe('unknown');
    expect(assessSprintWorktree('sprint-6-cls000', wt, { status: 'in-progress' }, 'main')).toMatchObject({
      disposition: 'active',
      removable: false,
    });
    expect(assessSprintWorktree('sprint-6-cls000', wt, { status: 'complete' }, 'main')).toMatchObject({
      disposition: 'complete-unmerged',
      removable: false,
    });
    expect(assessSprintWorktree('sprint-6-cls000', wt, { status: 'cancelled' }, 'main')).toMatchObject({
      disposition: 'cancelled',
      removable: true,
      reasons: [],
    });

    await commitManifest('planning/sprint-6-cls000/sprint-manifest.yaml', 'complete');
    expect(assessSprintWorktree('sprint-6-cls000', wt, { status: 'complete' }, 'main')).toMatchObject({
      disposition: 'merged',
      removable: true,
    });
  });

  describe('checkMergedContent', () => {
    let wt: string;

    beforeEach(async () => {
      wt = join(repo, '.worktrees', 'sprint-7-sq0000');
      sh(`git worktree add -q "${wt}" -b feature/sprint-7-sq0000-x`);
      await mkdir(join(wt, 'planning', 'sprint-7-sq0000'), { recursive: true });
      await writeFile(join(wt, 'planning', 'sprint-7-sq0000', 'sprint-manifest.yaml'), 'id: sprint-7-sq0000\nstatus: complete\n');
      await writeFile(join(wt, 'feature.txt'), 'v1\n');
      sh('git add -A && git commit -q -m one', wt);
      await writeFile(join(wt, 'feature.txt'), 'v2\n');
      sh('git add -A && git commit -q -m two', wt);
      // Squash merge into main
      sh('git merge -q --squash feature/sprint-7-sq0000-x && git commit -q -m "Sprint 7 (squash)"');
    });

    it('accepts a branch whose content is all in the squash merge, even after main moves on', async () => {
      await writeFile(join(repo, 'feature.txt'), 'v3 by a later sprint\n');
      sh('git commit -q -am later');

      const check = checkMergedContent(wt, 'sprint-7-sq0000', 'main');
      expect(check?.differing).toEqual([]);
      expect(assessSprintWorktree('sprint-7-sq0000', wt, { status: 'complete' }, 'main')).toMatchObject({
        disposition: 'merged',
        removable: true,
      });
    });

    it('reports files changed on the branch after the merge', async () => {
      await writeFile(join(wt, 'feature.txt'), 'post-merge edit\n');
      sh('git commit -q -am post-merge', wt);

      expect(checkMergedContent(wt, 'sprint-7-sq0000', 'main')?.differing).toEqual(['feature.txt']);
      const assessment = assessSprintWorktree('sprint-7-sq0000', wt, { status: 'complete' }, 'main');
      expect(assessment.removable).toBe(false);
      expect(assessment.reasons.join(' ')).toContain('not in the merge');
    });

    it('returns null when main never merged the sprint', () => {
      expect(checkMergedContent(wt, 'sprint-8-none00', 'main')).toBeNull();
    });
  });
});
