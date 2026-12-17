/**
 * Building the index when the project root is itself inside a .worktrees/
 * directory (found by sprint-27-iicxrj's validation, BL-018)
 *
 * The index builder used to treat every sprint directory whose path contained
 * '.worktrees' as a sprint worktree. With the root at .worktrees/<id>/, every
 * merged sprint then got the root sprint's manifest path.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { stringify as stringifyYaml } from 'yaml';
import { buildSprintIndex } from '../../common/sprint-index-manager.js';
import { clearProjectRootCache } from '../../common/project-config.js';

describe('Index built from a root inside .worktrees/', () => {
  let outer: string;
  let root: string;
  let originalCwd: string;

  async function sprintDir(id: string, status: string) {
    const dir = join(root, 'planning', id);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'sprint-manifest.yaml'),
      stringifyYaml({ id, title: id, goal: 'g', owner: 'o', createdAt: '2026-01-01T00:00:00Z', status, completedAt: '2026-01-02T00:00:00Z', completionMode: 'normal', links: { branch: `feature/${id}-x` } })
    );
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    outer = realpathSync(await mkdtemp(join(tmpdir(), 'root-in-worktree-')));
    root = join(outer, '.worktrees', 'sprint-9-root00');
    await mkdir(root, { recursive: true });
    execSync('git init -q -b main && git config user.email t@e.com && git config user.name T', { cwd: root });
    await sprintDir('sprint-3-aaa111', 'complete');
    await sprintDir('sprint-4-bbb222', 'complete');
    await sprintDir('sprint-9-root00', 'in-progress');
    execSync('git add -A && git commit -q -m init', { cwd: root });
    process.chdir(root);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(outer, { recursive: true, force: true });
  });

  it('gives each sprint its own planning/ manifest path', async () => {
    const { index } = await buildSprintIndex();
    const paths = Object.fromEntries(index.sprints.map((s) => [s.id, s.manifestPath]));
    expect(paths).toEqual({
      'sprint-3-aaa111': 'planning/sprint-3-aaa111/sprint-manifest.yaml',
      'sprint-4-bbb222': 'planning/sprint-4-bbb222/sprint-manifest.yaml',
      'sprint-9-root00': 'planning/sprint-9-root00/sprint-manifest.yaml',
    });
  });
});
