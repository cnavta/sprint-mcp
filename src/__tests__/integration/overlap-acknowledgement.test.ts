/**
 * Overlap acknowledgement before implementation starts (sprint-27-iicxrj BL-012, D5)
 *
 * update-sprint-status refuses planning → in-progress while another active
 * sprint overlaps and the plan's Concurrent Sprints section doesn't name it
 * and the shared hot files.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, readFile, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { startSprintTool } from '../../tools/start-sprint.js';
import { updateSprintStatusTool } from '../../tools/update-sprint-status.js';
import { clearProjectRootCache } from '../../common/project-config.js';
import type { SprintManifest } from '../../types/sprint.js';

type ToolResult = { content: Array<{ text: string }>; isError?: boolean };

describe('Overlap acknowledgement', () => {
  let root: string;
  let repo: string;
  let originalCwd: string;

  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const text = (r: ToolResult) => r.content[0].text;
  const ids = (r: ToolResult) => [...text(r).matchAll(/sprint-\d+-[a-z0-9]+/g)].map((m) => m[0]);
  const worktree = (id: string) => join(repo, '.worktrees', id);
  const planDir = (id: string) => join(worktree(id), 'planning', id);
  const start = async (title: string) =>
    ids((await startSprintTool({ title, goal: 'g', owner: 'tester' })) as ToolResult)[0];
  const toInProgress = (sprintId: string) =>
    updateSprintStatusTool({ sprintId, status: 'in-progress' }) as Promise<ToolResult>;

  async function declareTouches(id: string, touches: string[]) {
    const path = join(planDir(id), 'sprint-manifest.yaml');
    const m = parseYaml(await readFile(path, 'utf-8')) as SprintManifest;
    m.touches = touches;
    await writeFile(path, stringifyYaml(m));
  }

  const writePlan = (id: string, concurrent: string) =>
    writeFile(join(planDir(id), 'implementation-plan.md'), `# Plan\n\n## Scope\n- work\n\n## Concurrent Sprints\n${concurrent}\n\n## Testing\n- tests\n`);

  beforeEach(async () => {
    originalCwd = process.cwd();
    root = realpathSync(await mkdtemp(join(tmpdir(), 'overlap-ack-')));
    repo = join(root, 'repo');
    sh(`git init -q -b main ${repo}`, root);
    sh('git config user.email t@example.com && git config user.name Tester');
    await writeFile(join(repo, '.gitignore'), '.worktrees/\nplanning/sprint-index.yaml\nplanning/sprint-index.yaml.backup\nplanning/.sprint.lock\n');
    sh('git add -A && git commit -q -m init');
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(root, { recursive: true, force: true });
  });

  it('refuses until the plan names the overlapping sprint and shared hot file, then allows it', async () => {
    const a = await start('First');
    await declareTouches(a, ['src/tools/**', 'AGENTS-uncompressed.md']);
    const b = await start('Second');
    await declareTouches(b, ['src/tools/start-sprint.ts', 'AGENTS-uncompressed.md']);

    // No plan yet
    const noPlan = await toInProgress(b);
    expect(noPlan.isError).toBe(true);
    expect(text(noPlan)).toContain('No implementation plan at');
    expect(text(noPlan)).toContain(`${a}: add the sprint ID ${a} and hot file(s) AGENTS-uncompressed.md`);

    // Plan names the sprint but not the hot file
    await writePlan(b, `- Overlaps ${a} in src/tools.`);
    const partial = await toInProgress(b);
    expect(partial.isError).toBe(true);
    expect(text(partial)).toContain(`${a}: add hot file(s) AGENTS-uncompressed.md`);

    // Fully acknowledged
    await writePlan(b, `- Overlaps ${a} in src/tools and AGENTS-uncompressed.md; ${a} merges first, we rebase.`);
    const ok = await toInProgress(b);
    expect(ok.isError).toBeFalsy();
    expect((parseYaml(await readFile(join(planDir(b), 'sprint-manifest.yaml'), 'utf-8')) as SprintManifest).status).toBe(
      'in-progress'
    );
  });

  it('does not require anything when sprints do not overlap', async () => {
    const a = await start('First');
    await declareTouches(a, ['src/tools/**']);
    const b = await start('Second');
    await declareTouches(b, ['documentation/**']);
    expect((await toInProgress(b)).isError).toBeFalsy();
  });

  it('only applies to planning → in-progress', async () => {
    const a = await start('First');
    await declareTouches(a, ['src/**']);
    const b = await start('Second');
    await declareTouches(b, ['src/**']);
    // Moving the first sprint (also planning) is checked too: it overlaps b
    expect((await toInProgress(a)).isError).toBe(true);
    // Other transitions are not gated by acknowledgement
    expect((await updateSprintStatusTool({ sprintId: a, status: 'validating' }) as ToolResult).isError).toBeFalsy();
  });
});
