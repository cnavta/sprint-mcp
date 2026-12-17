/**
 * Sprint dependencies and stacked sprints end to end (sprint-27-iicxrj R7)
 *
 * BL-008: start-sprint records dependsOn and, only with the human's approval
 * (stackApproved), starts a sprint from another active sprint's branch.
 *
 * Real git repository with a bare origin, as in concurrent-sprints.test.ts.
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, readFile, writeFile } from 'fs/promises';
import { realpathSync } from 'fs';
import { execSync } from 'child_process';
import { tmpdir } from 'os';
import { join } from 'path';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { startSprintTool } from '../../tools/start-sprint.js';
import { checkSprintStatusTool } from '../../tools/check-sprint-status.js';
import { updateSprintStatusTool } from '../../tools/update-sprint-status.js';
import { completeSprintTool } from '../../tools/complete-sprint.js';
import { regenerateSprintIndex } from '../../common/sprint-index-manager.js';
import { clearProjectRootCache } from '../../common/project-config.js';
import type { SprintManifest } from '../../types/sprint.js';

type ToolResult = { content: Array<{ text: string }>; isError?: boolean };

describe('Stacked sprints and dependencies', () => {
  let root: string;
  let repo: string;
  let originalCwd: string;

  const sh = (cmd: string, cwd = repo) => execSync(cmd, { cwd, encoding: 'utf-8', stdio: 'pipe' }).trim();
  const text = (r: ToolResult) => r.content[0].text;
  const idOf = (r: ToolResult) => text(r).match(/sprint-\d+-[a-z0-9]+/)![0];
  /** The first sprint ID in a response that isn't `known` */
  const otherId = (r: ToolResult, known: string) =>
    [...text(r).matchAll(/sprint-\d+-[a-z0-9]+/g)].map((x) => x[0]).find((id) => id !== known)!;
  const worktree = (id: string) => join(repo, '.worktrees', id);
  const manifestPath = (id: string) => join(worktree(id), 'planning', id, 'sprint-manifest.yaml');
  const manifestOf = async (id: string) => parseYaml(await readFile(manifestPath(id), 'utf-8')) as SprintManifest;
  const start = (title: string, extra: Record<string, unknown> = {}) =>
    startSprintTool({ title, goal: `Goal for ${title}`, owner: 'tester', ...extra }) as Promise<ToolResult>;

  /** Commit a file in a sprint's worktree */
  async function work(id: string, file: string) {
    await writeFile(join(worktree(id), file), `${file}\n`);
    sh(`git add -A && git commit -q -m "work ${file}"`, worktree(id));
  }

  /** Set a sprint's manifest status in its worktree and commit it */
  async function setStatus(id: string, status: string) {
    const m = await manifestOf(id);
    m.status = status as SprintManifest['status'];
    await writeFile(manifestPath(id), stringifyYaml(m));
    sh('git add -A && git commit -q -m status', worktree(id));
    await regenerateSprintIndex();
  }

  /** Complete a sprint on its branch and squash-merge it into main (pushed), as a merged PR would */
  async function completeAndSquashMerge(id: string) {
    await setStatus(id, 'complete');
    const branch = sh('git branch --show-current', worktree(id));
    sh(`git merge -q --squash ${branch} && git commit -q -m "Sprint ${id} (squash)" && git push -q origin main`);
    await regenerateSprintIndex();
  }

  /** Start A, commit work in it, and start B stacked on A */
  async function stackedPair() {
    const a = idOf(await start('Base'));
    await work(a, 'a.txt');
    const b = otherId(await start('Stacked', { stackOn: a, stackApproved: true }), a);
    await work(b, 'b.txt');
    return { a, b, baseCommit: (await manifestOf(b)).baseCommit! };
  }

  const status = async () => text((await checkSprintStatusTool()) as ToolResult);

  beforeEach(async () => {
    originalCwd = process.cwd();
    root = realpathSync(await mkdtemp(join(tmpdir(), 'stacked-sprints-')));
    const origin = join(root, 'origin.git');
    repo = join(root, 'repo');
    sh(`git init -q --bare -b main ${origin}`, root);
    sh(`git init -q -b main ${repo}`, root);
    sh('git config user.email t@example.com && git config user.name Tester');
    await writeFile(join(repo, 'README.md'), '# project\n');
    await writeFile(join(repo, '.gitignore'), '.worktrees/\nplanning/sprint-index.yaml\nplanning/sprint-index.yaml.backup\nplanning/.sprint.lock\n');
    sh('git add -A && git commit -q -m init');
    sh(`git remote add origin ${origin} && git push -q -u origin main`);
    process.chdir(repo);
    clearProjectRootCache();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    clearProjectRootCache();
    await rm(root, { recursive: true, force: true });
  });

  describe('start-sprint (BL-008)', () => {
    it('refuses stackOn without the human approval flag, and creates nothing', async () => {
      const a = idOf(await start('Base'));
      const refused = await start('Stacked', { stackOn: a });
      expect(refused.isError).toBe(true);
      expect(text(refused)).toContain("without the human's approval");
      expect(text(refused)).toContain('stackApproved: true');
      expect(sh('git worktree list').split('\n')).toHaveLength(2);
    });

    it('stacks on the base sprint branch tip and records the base', async () => {
      const a = idOf(await start('Base'));
      await work(a, 'a.txt');
      const aTip = sh('git rev-parse HEAD', worktree(a));
      const aBranch = sh('git branch --show-current', worktree(a));

      const result = await start('Stacked', { stackOn: a, stackApproved: true });
      expect(result.isError).toBeFalsy();
      const b = otherId(result, a);
      expect(text(result)).toContain(`Stacked on: ${a} (branch ${aBranch})`);
      expect(text(result)).toContain(`git rebase --onto origin/main ${aTip.substring(0, 7)}`);

      expect(sh('git rev-parse HEAD', worktree(b))).toBe(aTip);
      const m = await manifestOf(b);
      expect(m.baseCommit).toBe(aTip);
      expect(m.baseSprint).toBe(a);
      expect(m.baseBranch).toBe(aBranch);
      expect(m.dependsOn).toEqual([a]);
      const log = await readFile(join(worktree(b), 'planning', b, 'request-log.md'), 'utf-8');
      expect(log).toContain(`Stacked on: ${a}`);
      expect(log).toContain('stacking approved by the human');

      // The base sprint's branch and worktree are untouched (S3b)
      expect(sh('git rev-parse HEAD', worktree(a))).toBe(aTip);
      expect(sh('git status --porcelain', worktree(a))).toBe('');
    });

    it('records dependsOn while still starting from main', async () => {
      const a = idOf(await start('Base'));
      await work(a, 'a.txt');
      const result = await start('Dependent', { dependsOn: [a] });
      expect(result.isError).toBeFalsy();
      const b = otherId(result, a);
      const m = await manifestOf(b);
      expect(m.dependsOn).toEqual([a]);
      expect(m.baseSprint).toBeUndefined();
      expect(m.baseCommit).toBe(sh('git rev-parse origin/main'));
      expect(text(result)).toContain(`Depends on: ${a}`);
    });

    it('refuses unknown dependencies, malformed IDs, and finished stack targets', async () => {
      const unknown = await start('X', { dependsOn: ['sprint-99-nope00'] });
      expect(unknown.isError).toBe(true);
      expect(text(unknown)).toContain('not in the sprint index: sprint-99-nope00');

      const malformed = await start('X', { dependsOn: ['nope'] });
      expect(malformed.isError).toBe(true);
      expect(text(malformed)).toContain('must be a list of sprint IDs');

      const a = idOf(await start('Base'));
      await setStatus(a, 'complete');
      const finished = await start('Stacked', { stackOn: a, stackApproved: true });
      expect(finished.isError).toBe(true);
      expect(text(finished)).toContain(`Cannot stack on ${a}: it is complete`);
      expect(text(finished)).toContain('list');
    });
  });

  describe('check-sprint-status (BL-009)', () => {
    it('shows the stack and dependencies, and measures drift against the base branch', async () => {
      const { a, b } = await stackedPair();
      await work(a, 'a2.txt');
      const out = await status();
      const section = out.slice(out.indexOf(`**${b}**`));
      expect(section).toContain(`Stacked on: ${a}`);
      expect(section).toMatch(new RegExp(`- ${a} \\(planning\\): 🔄 in progress \\[base\\]`));
      expect(section).toMatch(/Behind base feature\/sprint-\d+-[a-z0-9]+-base: 1 commit\(s\)/);
      expect(section).toContain('Handoff waits for: 1 unmet dependency');
    });

    it('gives the rebase --onto command once the base is squash-merged, then reports it met', async () => {
      const { a, b, baseCommit } = await stackedPair();
      await completeAndSquashMerge(a);

      const before = await status();
      expect(before).toContain(`git rebase --onto origin/main ${baseCommit}`);
      expect(before).toContain(`${a} (complete): ✅ merged into main [base]`);

      sh(`git rebase -q --onto origin/main ${baseCommit}`, worktree(b));
      expect(sh('git log --format=%s origin/main..HEAD', worktree(b))).toBe('work b.txt');

      const after = await status();
      const section = after.slice(after.indexOf(`**${b}**`));
      expect(section).toContain('Rebased onto main after the base sprint merged');
      expect(section).toContain('Dependencies met: can be handed off');
      expect(section).toContain('Behind main: 0 commit(s)');
    });
  });

  describe('handoff gate (BL-010)', () => {
    const toStatus = (sprintId: string, status: string, extra: Record<string, unknown> = {}) =>
      updateSprintStatusTool({ sprintId, status, ...extra }) as Promise<ToolResult>;

    async function writeCompletionArtifacts(id: string) {
      for (const f of ['verification-report.md', 'retro.md', 'key-learnings.md']) {
        await writeFile(join(worktree(id), 'planning', id, f), `# ${f}\n`);
      }
    }

    it('refuses verifying and normal completion while the base is unmerged; forced completes and lists it', async () => {
      const { a, b } = await stackedPair();
      expect((await toStatus(b, 'in-progress')).isError).toBeFalsy();

      const verifying = await toStatus(b, 'verifying');
      expect(verifying.isError).toBe(true);
      expect(text(verifying)).toContain(`cannot move to verifying while its dependencies are unmet`);
      expect(text(verifying)).toContain(`${a} is still in progress`);
      expect((await manifestOf(b)).status).toBe('in-progress');

      await writeCompletionArtifacts(b);
      const normal = (await completeSprintTool({ sprintId: b, completionMode: 'normal' })) as ToolResult;
      expect(normal.isError).toBe(true);
      expect(text(normal)).toContain('cannot complete while its dependencies are unmet');

      const forced = (await completeSprintTool({ sprintId: b, completionMode: 'forced' })) as ToolResult;
      expect(forced.isError).toBeFalsy();
      expect(text(forced)).toContain('Completed with unmet dependencies (forced)');
      expect(text(forced)).toContain(`${a} is still in progress`);
      expect((await manifestOf(b)).status).toBe('complete');
    });

    it('allows the handoff once the base is squash-merged and the branch rebased', async () => {
      const { a, b, baseCommit } = await stackedPair();
      await completeAndSquashMerge(a);

      const notRebased = await toStatus(b, 'verifying');
      expect(notRebased.isError).toBe(true);
      expect(text(notRebased)).toContain(`git rebase --onto origin/main ${baseCommit}`);

      sh(`git rebase -q --onto origin/main ${baseCommit}`, worktree(b));
      const ok = await toStatus(b, 'verifying');
      expect(ok.isError).toBeFalsy();
      expect((await manifestOf(b)).status).toBe('verifying');
    });

    it('blocks on a cancelled dependency with guidance, and leaves sprints without dependencies alone', async () => {
      const a = idOf(await start('Doomed'));
      expect((await toStatus(a, 'cancelled', { reason: 'superseded' })).isError).toBeFalsy();
      await regenerateSprintIndex();
      const c = otherId(await start('Dependent', { dependsOn: [a] }), a);

      const blocked = await toStatus(c, 'verifying');
      expect(blocked.isError).toBe(true);
      expect(text(blocked)).toContain(`${a} was cancelled`);
      expect(text(blocked)).toContain('remove it from dependsOn');

      const solo = otherId(await start('Solo'), c);
      expect((await toStatus(solo, 'verifying')).isError).toBeFalsy();
    });
  });
});
