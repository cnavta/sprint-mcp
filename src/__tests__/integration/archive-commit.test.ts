/**
 * Committing the archive move (sprint-27-iicxrj BL-005, D4)
 *
 * With commit: true, archive-sprint and auto-archive-sprints commit exactly
 * the moved paths on the main checkout's current branch, never push, and
 * refuse before moving anything when other changes are already staged.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { existsSync, realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { stringify as stringifyYaml } from 'yaml';
import { archiveSprintTool } from '../../tools/archive-sprint.js';
import { autoArchiveSprintsTool } from '../../tools/auto-archive-sprints.js';
import { regenerateSprintIndex } from '../../common/sprint-index-manager.js';
import { clearProjectRootCache } from '../../common/project-config.js';

describe('Archive commit option', () => {
  let repo: string;
  let originalCwd: string;
  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;
  const commitCount = () => Number(sh('git rev-list --count HEAD'));

  async function mergeSprint(id: string, completedAt: string) {
    const dir = join(repo, 'planning', id);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'sprint-manifest.yaml'),
      stringifyYaml({
        id,
        title: `Title ${id}`,
        goal: 'g',
        owner: 'o',
        createdAt: '2025-03-01T00:00:00Z',
        status: 'complete',
        completedAt,
        completionMode: 'normal',
        links: { branch: `feature/${id}-work` },
      })
    );
    await writeFile(join(dir, 'retro.md'), `# Retro ${id}\n`);
    sh(`git add planning/${id} && git commit -q -m "merge ${id}"`);
  }

  beforeEach(async () => {
    originalCwd = process.cwd();
    repo = realpathSync(await mkdtemp(join(tmpdir(), 'archive-commit-')));
    sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
    await mkdir(join(repo, 'planning'));
    await writeFile(join(repo, '.gitignore'), 'planning/sprint-index.yaml\nplanning/sprint-index.yaml.backup\n');
    await writeFile(
      join(repo, 'planning', 'archive-config.yaml'),
      stringifyYaml({
        archive: {
          enabled: true,
          autoArchive: { enabled: true, criteria: 'age', ageDays: 30, keepCount: 0, schedule: 'manual' },
          knowledge: { extractOnComplete: false },
        },
      })
    );
    await writeFile(join(repo, 'notes.txt'), 'unrelated\n');
    sh('git add -A && git commit -q -m init');
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(repo, { recursive: true, force: true });
  });

  it('commits exactly the moved paths and leaves unrelated changes alone', async () => {
    await mergeSprint('sprint-30-cmt000', '2025-04-02T00:00:00Z');
    await regenerateSprintIndex();
    await writeFile(join(repo, 'notes.txt'), 'edited, not staged\n');
    const before = commitCount();

    const result = await archiveSprintTool({ sprintId: 'sprint-30-cmt000', commit: true });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toMatch(/Committed the move as [0-9a-f]+ on main/);
    expect(text(result)).toContain('not pushed');

    expect(commitCount()).toBe(before + 1);
    const files = sh('git show --no-renames --name-status --format= HEAD').split('\n').sort();
    expect(files).toEqual(
      [
        'A\tplanning/archive/2025/sprint-30-cmt000/retro.md',
        'A\tplanning/archive/2025/sprint-30-cmt000/sprint-manifest.yaml',
        'D\tplanning/sprint-30-cmt000/retro.md',
        'D\tplanning/sprint-30-cmt000/sprint-manifest.yaml',
      ].sort()
    );
    expect(sh('git log -1 --format=%s')).toBe('Archive sprint-30-cmt000 to planning/archive/2025/');
    // The unrelated edit is still an unstaged change
    expect(sh('git status --porcelain')).toBe('M notes.txt');
  });

  it('refuses before moving anything when changes are already staged', async () => {
    await mergeSprint('sprint-31-stg000', '2025-04-02T00:00:00Z');
    await regenerateSprintIndex();
    await writeFile(join(repo, 'notes.txt'), 'staged change\n');
    sh('git add notes.txt');
    const before = commitCount();

    const result = await archiveSprintTool({ sprintId: 'sprint-31-stg000', commit: true });
    expect(result.isError).toBe(true);
    expect(text(result)).toContain('already has staged changes');
    expect(text(result)).toContain('notes.txt');
    expect(existsSync(join(repo, 'planning', 'sprint-31-stg000'))).toBe(true);
    expect(commitCount()).toBe(before);
  });

  it('leaves the move uncommitted without commit (default unchanged)', async () => {
    await mergeSprint('sprint-32-dflt00', '2025-04-02T00:00:00Z');
    await regenerateSprintIndex();
    const before = commitCount();

    const result = await archiveSprintTool({ sprintId: 'sprint-32-dflt00' });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain('commit it to main');
    expect(commitCount()).toBe(before);
    expect(sh('git status --porcelain -- planning/sprint-32-dflt00')).toContain('D ');
  });

  it('auto-archive with commit makes one commit for the whole batch', async () => {
    await mergeSprint('sprint-33-bat000', '2025-01-02T00:00:00Z');
    await mergeSprint('sprint-34-bat000', '2025-02-02T00:00:00Z');
    await regenerateSprintIndex();
    const before = commitCount();

    const result = await autoArchiveSprintsTool({ criteria: 'age', ageDays: 30, commit: true });
    expect(result.isError).toBeFalsy();
    expect(text(result)).toContain('Auto-archived 2 sprints');
    expect(text(result)).toMatch(/Committed the move as [0-9a-f]+ on main/);
    expect(commitCount()).toBe(before + 1);
    expect(sh('git log -1 --format=%s')).toBe('Archive 2 sprint(s): sprint-33-bat000, sprint-34-bat000');
    expect(sh('git status --porcelain')).toBe('');
  });
});
