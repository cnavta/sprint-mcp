/**
 * Branch-only sprints in the index (BL-006)
 *
 * A sprint whose worktree was removed before its PR merged has its manifest
 * only on its branch. The index must still list it (read via git), and an
 * unfinished one must count toward the S3 concurrency limit.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, writeFile, mkdir } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { stringify as stringifyYaml } from 'yaml';
import { buildSprintIndex, regenerateSprintIndex } from '../../common/sprint-index-manager.js';
import { validateSprintIndex } from '../../common/sprint-index-validator.js';
import { clearProjectRootCache } from '../../common/project-config.js';
import { startSprintTool } from '../../tools/start-sprint.js';
import { checkSprintStatusTool } from '../../tools/check-sprint-status.js';

describe('Branch-only sprints', () => {
  let repo: string;
  let originalCwd: string;

  const sh = (cmd: string) => execSync(cmd, { cwd: repo, encoding: 'utf-8', stdio: 'pipe' }).trim();

  const manifest = (id: string, status: string) =>
    stringifyYaml({
      id,
      title: `Title ${id}`,
      goal: 'g',
      owner: 'o',
      createdAt: '2026-12-01T00:00:00Z',
      status,
      baseCommit: 'abc123def',
      links: { branch: `feature/${id}-work` },
    });

  /** Commit a sprint manifest on its own branch, then return to main */
  async function sprintBranch(id: string, status: string | null, branch = `feature/${id}-work`) {
    sh(`git checkout -q -b ${branch} main`);
    if (status) {
      await mkdir(join(repo, 'planning', id), { recursive: true });
      await writeFile(join(repo, 'planning', id, 'sprint-manifest.yaml'), manifest(id, status));
      sh(`git add planning/${id} && git commit -q -m "${id}"`);
    } else {
      sh(`git commit -q --allow-empty -m "${id} without manifest"`);
    }
    sh('git checkout -q main');
    if (status) {
      await rm(join(repo, 'planning', id), { recursive: true, force: true });
    }
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'branch-only-')));
    sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
    sh('git commit -q --allow-empty -m init');
    await mkdir(join(repo, 'planning'));
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(repo, { recursive: true, force: true });
  });

  it('lists a sprint whose manifest exists only on its branch, with its real status', async () => {
    await sprintBranch('sprint-24-abc123', 'validating');

    const { index } = await buildSprintIndex();

    expect(index.sprints).toHaveLength(1);
    const entry = index.sprints[0];
    expect(entry).toMatchObject({
      id: 'sprint-24-abc123',
      status: 'validating',
      location: 'branch-only',
      branch: 'feature/sprint-24-abc123-work',
      baseCommit: 'abc123def',
      manifestPath: 'feature/sprint-24-abc123-work:planning/sprint-24-abc123/sprint-manifest.yaml',
    });
    expect(index.activeSprints).toBe(1);
  });

  it('ignores sprint branches without a manifest', async () => {
    await sprintBranch('sprint-3-nomani', null);
    const { index } = await buildSprintIndex();
    expect(index.sprints).toHaveLength(0);
  });

  it('does not duplicate a sprint whose manifest is already merged into the main checkout', async () => {
    await sprintBranch('sprint-5-merged', 'in-progress');
    await mkdir(join(repo, 'planning', 'sprint-5-merged'), { recursive: true });
    await writeFile(join(repo, 'planning', 'sprint-5-merged', 'sprint-manifest.yaml'), manifest('sprint-5-merged', 'complete'));

    const { index } = await buildSprintIndex();

    expect(index.sprints).toHaveLength(1);
    expect(index.sprints[0].status).toBe('complete');
    expect(index.sprints[0].location).toBeUndefined();
  });

  it('prefers the local branch over a remote-tracking copy', async () => {
    await sprintBranch('sprint-6-pref00', 'planning');
    // A remote-tracking ref for the same sprint pointing at a commit without the manifest
    sh('git update-ref refs/remotes/origin/feature/sprint-6-pref00-work main');

    const { index } = await buildSprintIndex();

    expect(index.sprints).toHaveLength(1);
    expect(index.sprints[0].manifestPath.startsWith('feature/sprint-6-pref00-work:')).toBe(true);
  });

  it('reads remote-only sprint branches', async () => {
    await sprintBranch('sprint-7-remote', 'in-progress');
    sh('git update-ref refs/remotes/origin/feature/sprint-7-remote-work feature/sprint-7-remote-work');
    sh('git branch -q -D feature/sprint-7-remote-work');

    const { index } = await buildSprintIndex();

    expect(index.sprints[0]).toMatchObject({ id: 'sprint-7-remote', location: 'branch-only' });
    expect(index.sprints[0].manifestPath.startsWith('origin/feature/sprint-7-remote-work:')).toBe(true);
  });

  it('passes index validation without missing-manifest errors', async () => {
    await sprintBranch('sprint-8-valid0', 'in-progress');
    await regenerateSprintIndex();

    const result = await validateSprintIndex();

    expect(result.errors.filter((e) => e.code === 'MANIFEST_NOT_FOUND')).toEqual([]);
  });

  it('counts unfinished branch-only sprints toward the concurrency limit', async () => {
    await writeFile(join(repo, 'planning', 'sprint-config.yaml'), 'concurrency:\n  maxActiveSprints: 1\n');
    await sprintBranch('sprint-9-open00', 'in-progress');

    const result = await startSprintTool({ title: 'Blocked', goal: 'g', owner: 'o' });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain('limit of 1');
    expect(result.content[0].text).toContain('sprint-9-open00');
  });

  it('does not count complete branch-only sprints toward the limit', async () => {
    await writeFile(join(repo, 'planning', 'sprint-config.yaml'), 'concurrency:\n  maxActiveSprints: 1\n');
    await sprintBranch('sprint-9-done00', 'complete');

    const result = await startSprintTool({ title: 'Allowed', goal: 'g', owner: 'o' });

    expect(result.isError).toBeFalsy();
    expect(result.content[0].text).toMatch(/sprint-10-[a-z0-9]+/);
  });

  it('shows branch-only sprints in check-sprint-status without a missing-worktree warning', async () => {
    await sprintBranch('sprint-11-show00', 'in-progress');

    const text = (await checkSprintStatusTool({})).content[0].text;

    expect(text).toContain('sprint-11-show00');
    expect(text).toContain('branch only (feature/sprint-11-show00-work)');
    expect(text).not.toContain('Not found at expected path');
  });
});
