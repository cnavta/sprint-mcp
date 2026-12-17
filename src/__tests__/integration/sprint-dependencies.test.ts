/**
 * Dependency state and stacked sprints in a real git repo (sprint-27-iicxrj BL-007)
 *
 * Sprint A works on its branch; sprint B is stacked on A's branch. A is
 * squash-merged into main, then B is rebased with `git rebase --onto main
 * <baseCommit>`, the command the report gives.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { stringify as stringifyYaml } from 'yaml';
import { assessSprintDependencies, formatDependencyReport } from '../../common/sprint-dependencies.js';
import { clearProjectRootCache } from '../../common/project-config.js';
import type { SprintIndex, SprintIndexEntry } from '../../types/sprint-index.js';

const A = 'sprint-1-aaa111';
const B = 'sprint-2-bbb222';
const BRANCH_A = `feature/${A}-base`;
const BRANCH_B = `feature/${B}-stacked`;

describe('Sprint dependency state', () => {
  let repo: string;
  let originalCwd: string;
  let baseCommitOfB: string;
  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();

  const entry = (id: string, status: string, extra: Partial<SprintIndexEntry> = {}): SprintIndexEntry =>
    ({
      id,
      title: id,
      status,
      owner: 'o',
      createdAt: '2026-01-01T00:00:00Z',
      manifestPath: `planning/${id}/sprint-manifest.yaml`,
      ...extra,
    }) as SprintIndexEntry;

  const stacked = () =>
    entry(B, 'in-progress', {
      branch: BRANCH_B,
      dependsOn: [A],
      baseSprint: A,
      baseBranch: BRANCH_A,
      baseCommit: baseCommitOfB,
    });

  const index = (aStatus: string, ...more: SprintIndexEntry[]): SprintIndex =>
    ({ sprints: [entry(A, aStatus, { branch: BRANCH_A }), stacked(), ...more] }) as unknown as SprintIndex;

  async function writeManifest(id: string, status: string) {
    await mkdir(join(repo, 'planning', id), { recursive: true });
    await writeFile(join(repo, 'planning', id, 'sprint-manifest.yaml'), stringifyYaml({ id, status }));
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'sprint-deps-')));
    sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
    await writeFile(join(repo, 'README.md'), 'init\n');
    sh('git add -A && git commit -q -m init');

    // Sprint A on its branch
    sh(`git checkout -q -b ${BRANCH_A}`);
    await writeManifest(A, 'in-progress');
    await writeFile(join(repo, 'a.txt'), 'a\n');
    sh('git add -A && git commit -q -m "A work"');

    // Sprint B stacked on A's tip
    baseCommitOfB = sh('git rev-parse HEAD');
    sh(`git checkout -q -b ${BRANCH_B}`);
    await writeManifest(B, 'in-progress');
    await writeFile(join(repo, 'b.txt'), 'b\n');
    sh('git add -A && git commit -q -m "B work"');
    sh('git checkout -q main');

    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(repo, { recursive: true, force: true });
  });

  it('reports an unmerged base sprint as unmet, without a rebase command yet', () => {
    const report = assessSprintDependencies(stacked(), index('in-progress'));
    expect(report.mainRef).toBe('main');
    expect(report.dependencies).toEqual([{ sprintId: A, state: 'active', status: 'in-progress', isBase: true }]);
    expect(report.stack?.baseMerged).toBe(false);
    expect(report.stack?.rebaseCommand).toBeUndefined();
    expect(report.unmet).toEqual([`${A} is still in progress`]);
    expect(formatDependencyReport(report)).toContain(`Stacked on: ${A} (branch ${BRANCH_A})`);
  });

  it('after a squash merge of the base, asks for rebase --onto, then passes once rebased', async () => {
    // A completes on its branch and is squash-merged into main
    sh(`git checkout -q ${BRANCH_A}`);
    await writeManifest(A, 'complete');
    sh('git add -A && git commit -q -m "A complete"');
    sh('git checkout -q main');
    sh(`git merge -q --squash ${BRANCH_A} && git commit -q -m "Sprint A (squash)"`);

    const before = assessSprintDependencies(stacked(), index('complete'));
    expect(before.dependencies[0].state).toBe('merged');
    expect(before.stack?.baseMerged).toBe(true);
    expect(before.stack?.rebasedOntoMain).toBe(false);
    expect(before.stack?.rebaseCommand).toBe(`git rebase --onto main ${baseCommitOfB}`);
    expect(before.unmet).toHaveLength(1);
    expect(before.unmet[0]).toContain(`git rebase --onto main ${baseCommitOfB}`);
    expect(formatDependencyReport(before)).toContain('Base sprint merged: rebase onto main');

    // The command from the report replays only B's own commit onto main
    sh(`git checkout -q ${BRANCH_B}`);
    sh(before.stack!.rebaseCommand!);
    expect(sh('git log --format=%s main..HEAD')).toBe('B work');
    sh('git checkout -q main');

    const after = assessSprintDependencies(stacked(), index('complete'));
    expect(after.stack?.rebasedOntoMain).toBe(true);
    expect(after.unmet).toEqual([]);
    expect(formatDependencyReport(after)).toContain('Dependencies met');
  });

  it('classifies complete-not-merged, cancelled and unknown dependencies', () => {
    const c = entry('sprint-3-ccc333', 'in-progress', {
      branch: 'feature/sprint-3-ccc333-x',
      dependsOn: [A, 'sprint-4-ddd444', 'sprint-9-zzz999'],
    });
    const report = assessSprintDependencies(
      c,
      { sprints: [entry(A, 'complete'), entry('sprint-4-ddd444', 'cancelled'), c] } as unknown as SprintIndex
    );
    expect(report.dependencies.map((d) => `${d.sprintId}:${d.state}`)).toEqual([
      `${A}:complete-not-merged`,
      'sprint-4-ddd444:cancelled',
      'sprint-9-zzz999:unknown',
    ]);
    expect(report.unmet).toHaveLength(3);
    expect(report.stack).toBeNull();
  });

  it('gives an empty report for a sprint without dependencies', () => {
    const solo = entry('sprint-5-eee555', 'in-progress');
    const report = assessSprintDependencies(solo, { sprints: [solo] } as unknown as SprintIndex);
    expect(report).toEqual({ sprintId: 'sprint-5-eee555', mainRef: null, dependencies: [], stack: null, unmet: [] });
    expect(formatDependencyReport(report)).toBe('');
  });
});
