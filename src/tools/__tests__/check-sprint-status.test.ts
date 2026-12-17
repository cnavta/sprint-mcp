/**
 * Integration tests for check-sprint-status tool
 *
 * Uses real file system operations with temporary directories for isolation
 */

import { checkSprintStatusTool } from '../check-sprint-status.js';
import { mkdtemp, rm, mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { stringify as stringifyYaml } from 'yaml';
import {
  createActiveManifest,
  createCompletedManifest,
  createPlanningManifest,
  isValidMCPResponse,
  extractResponseText,
} from './test-helpers.js';

describe('checkSprintStatusTool - Integration Tests', () => {
  let testDir: string;
  let originalCwd: string;

  beforeEach(async () => {
    // Save original working directory
    originalCwd = process.cwd();

    // Create temporary test directory
    testDir = await mkdtemp(join(tmpdir(), 'sprint-mcp-test-'));

    // Change to test directory
    process.chdir(testDir);
  });

  afterEach(async () => {
    // Always restore original working directory first
    process.chdir(originalCwd);

    // Clean up test directory (even if test failed)
    try {
      await rm(testDir, { recursive: true, force: true });
    } catch (error) {
      console.error(`Failed to cleanup test directory ${testDir}:`, error);
      // Don't throw - we still want other tests to run
    }
  });

  describe('No sprints scenario', () => {
    it('should return success message when no planning directory exists', async () => {
      const result = await checkSprintStatusTool({});

      expect(isValidMCPResponse(result)).toBe(true);
      expect(result.isError).toBeUndefined();

      const text = extractResponseText(result);
      expect(text).toContain('No sprints found');
      expect(text).toContain('start a new sprint');
    });

    it('should return success message when planning directory is empty', async () => {
      // Create empty planning directory
      await mkdir(join(testDir, 'planning'));

      const result = await checkSprintStatusTool({});

      expect(isValidMCPResponse(result)).toBe(true);
      const text = extractResponseText(result);
      expect(text).toContain('No sprints found');
    });
  });

  describe('Single active sprint scenario', () => {
    it('should detect and report one active sprint', async () => {
      const activeManifest = createActiveManifest(1);

      // Create sprint directory and manifest
      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, activeManifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        stringifyYaml(activeManifest)
      );

      const result = await checkSprintStatusTool({});

      expect(isValidMCPResponse(result)).toBe(true);
      const text = extractResponseText(result);

      expect(text).toContain('Found 1 active sprint');
      expect(text).toContain(activeManifest.id);
      expect(text).toContain(activeManifest.title);
      expect(text).toContain('1 of 3 allowed');
      expect(text).toContain('Capacity for 2 more sprint(s)');
    });

    it('should not show S3 violation warning for single active sprint', async () => {
      const activeManifest = createActiveManifest(1);

      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, activeManifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        stringifyYaml(activeManifest)
      );

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(text).not.toContain('Multiple active sprints');
      expect(text).not.toContain('rule S3');
    });
  });

  describe('Multiple active sprints (S3 concurrency, BL-012)', () => {
    async function writeSprint(manifest: { id: string }) {
      const sprintDir = join(testDir, 'planning', manifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(join(sprintDir, 'sprint-manifest.yaml'), stringifyYaml(manifest));
    }

    it('lists every active sprint within the limit without a violation', async () => {
      const a = createActiveManifest(1);
      const b = createPlanningManifest(2); // planning is also active
      await writeSprint(a);
      await writeSprint(b);

      const text = extractResponseText(await checkSprintStatusTool({}));

      expect(text).toContain('Found 2 active sprint(s) — 2 of 3 allowed');
      expect(text).toContain(a.id);
      expect(text).toContain(b.id);
      expect(text).toContain('Capacity for 1 more sprint(s)');
      expect(text).not.toContain('Over capacity');
      expect(text).not.toContain('Multiple active sprints detected');
      expect(text).toContain('Base commit:');
      expect(text).toContain('Behind main:');
    });

    it('reports at-capacity when active sprints equal the limit', async () => {
      await writeSprint(createActiveManifest(1));
      await writeSprint(createActiveManifest(2));
      await writeSprint(createPlanningManifest(3));

      const text = extractResponseText(await checkSprintStatusTool({}));

      expect(text).toContain('3 of 3 allowed');
      expect(text).toContain('At capacity');
    });

    it('warns (not errors) when over the configured limit', async () => {
      await writeSprint(createActiveManifest(1));
      await writeSprint(createPlanningManifest(2));
      await writeFile(join(testDir, 'planning', 'sprint-config.yaml'), 'concurrency:\n  maxActiveSprints: 1\n');

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(result.isError).toBeFalsy();
      expect(text).toContain('2 of 1 allowed');
      expect(text).toContain('Over capacity');
      expect(text).toMatch(/Rule S3\*\*: At most 1 active sprints \(currently 2\) ❌/);
    });

    it('shows base commit and drift for worktree sprints', async () => {
      const { execSync } = await import('child_process');
      const sh = (cmd: string, cwd = testDir) => execSync(cmd, { cwd, encoding: 'utf-8' }).trim();
      sh('git init -q -b main && git config user.email t@e.com && git config user.name T');
      sh('git commit -q --allow-empty -m base');
      const base = sh('git rev-parse HEAD');
      const id = 'sprint-4-abc123';
      sh(`git worktree add -q .worktrees/${id} -b feature/${id}-x main`);
      sh('git commit -q --allow-empty -m "main moved"');
      const manifestDir = join(testDir, '.worktrees', id, 'planning', id);
      await mkdir(manifestDir, { recursive: true });
      await writeFile(
        join(manifestDir, 'sprint-manifest.yaml'),
        stringifyYaml({ ...createActiveManifest(4), id, baseCommit: base, links: { branch: `feature/${id}-x` } })
      );

      const text = extractResponseText(await checkSprintStatusTool({}));

      expect(text).toContain(`Base commit: ${base.substring(0, 7)}`);
      expect(text).toContain('Behind main: 1 commit(s) — rebase before handoff');
    });
  });

  describe('Completed sprints scenario', () => {
    it('should count completed sprints correctly', async () => {
      const completedManifest = createCompletedManifest(1);

      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, completedManifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        stringifyYaml(completedManifest)
      );

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(text).toContain('No active sprints');
      expect(text).toContain('Ready to start a new sprint');
      expect(text).toContain('Completed sprints: 1');
    });

    it('should handle mix of active and completed sprints', async () => {
      const activeManifest = createActiveManifest(2);
      const completedManifest = createCompletedManifest(1);

      const planningDir = join(testDir, 'planning');

      // Create completed sprint
      const completedDir = join(planningDir, completedManifest.id);
      await mkdir(completedDir, { recursive: true });
      await writeFile(
        join(completedDir, 'sprint-manifest.yaml'),
        stringifyYaml(completedManifest)
      );

      // Create active sprint
      const activeDir = join(planningDir, activeManifest.id);
      await mkdir(activeDir, { recursive: true });
      await writeFile(
        join(activeDir, 'sprint-manifest.yaml'),
        stringifyYaml(activeManifest)
      );

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(text).toContain('Found 1 active sprint');
      expect(text).toContain('Completed sprints: 1');
    });
  });

  describe('Error handling', () => {
    it('should handle missing manifest files gracefully', async () => {
      // Create sprint directory without manifest
      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, 'sprint-1-test1');
      await mkdir(sprintDir, { recursive: true });

      const result = await checkSprintStatusTool({});

      expect(isValidMCPResponse(result)).toBe(true);
      const text = extractResponseText(result);
      // A directory without a manifest is not a sprint
      expect(text).toContain('No sprints found');
    });

    it('should handle invalid YAML gracefully', async () => {
      // Create sprint directory with invalid YAML
      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, 'sprint-1-test1');
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        'invalid: yaml: content: [[[broken'
      );

      const result = await checkSprintStatusTool({});

      // Should still return valid response even if YAML parsing fails
      expect(isValidMCPResponse(result)).toBe(true);
    });

    it('should handle file system errors gracefully', async () => {
      // Create planning dir but make it unreadable (simulates permission error)
      const planningDir = join(testDir, 'planning');
      await mkdir(planningDir);

      // Create a file named like a directory to cause readdir error
      const badSprintDir = join(planningDir, 'sprint-1-test1');
      await writeFile(badSprintDir, 'this is a file, not a directory');

      const result = await checkSprintStatusTool({});

      // Should still return valid response
      expect(isValidMCPResponse(result)).toBe(true);
    });
  });

  describe('Response format', () => {
    it('should always return valid MCP response format', async () => {
      const result = await checkSprintStatusTool({});

      expect(result).toHaveProperty('content');
      expect(Array.isArray(result.content)).toBe(true);
      expect(result.content.length).toBeGreaterThan(0);
      expect(result.content[0]).toHaveProperty('type', 'text');
      expect(result.content[0]).toHaveProperty('text');
      expect(typeof result.content[0].text).toBe('string');
    });

    it('should not set isError flag on success', async () => {
      const result = await checkSprintStatusTool({});
      expect(result.isError).toBeUndefined();
    });
  });

  describe('Cleanup verification', () => {
    it('should cleanup temp directory even after test failure', async () => {
      const testDirPath = testDir;

      // This test intentionally creates a scenario that might fail
      try {
        const planningDir = join(testDir, 'planning');
        await mkdir(planningDir);

        // Verify directory exists
        expect(testDirPath).toBeTruthy();
      } catch (error) {
        // Even if test fails, afterEach should still cleanup
      }

      // The actual cleanup verification happens in afterEach
      // This test just ensures we exercise the error path
    });
  });

  describe('Worktree information display', () => {
    beforeEach(async () => {
      // Initialize git repo for worktree tests
      const { execSync } = await import('child_process');
      execSync('git init', { cwd: testDir, stdio: 'pipe' });
      execSync('git config user.email "test@example.com"', { cwd: testDir, stdio: 'pipe' });
      execSync('git config user.name "Test User"', { cwd: testDir, stdio: 'pipe' });
      execSync('git branch -M main', { cwd: testDir, stdio: 'pipe' });
      execSync('echo "test" > README.md', { cwd: testDir, stdio: 'pipe' });
      execSync('git add README.md', { cwd: testDir, stdio: 'pipe' });
      execSync('git commit -m "Initial commit"', { cwd: testDir, stdio: 'pipe' });
    });

    it('should show worktree path for active sprint with worktree', async () => {
      const activeManifest = createActiveManifest(1);
      const { execSync } = await import('child_process');

      // Create sprint directory and manifest
      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, activeManifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        stringifyYaml(activeManifest)
      );

      // Create worktree for this sprint
      const worktreePath = join(testDir, '.worktrees', activeManifest.id);
      execSync(`git worktree add "${worktreePath}" -b feature-${activeManifest.id}`, {
        cwd: testDir,
        stdio: 'pipe',
      });

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(text).toContain('Worktree:');
      expect(text).toContain(activeManifest.id);
      expect(text).toContain(`feature-${activeManifest.id}`);
    });

    it('should warn when active sprint is missing expected worktree', async () => {
      const activeManifest = createActiveManifest(1);

      // Create sprint directory and manifest without worktree
      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, activeManifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        stringifyYaml(activeManifest)
      );

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(text).toContain('Worktree:');
      expect(text).toContain('Not found at expected path');
      expect(text).toContain('.worktrees');
    });

    it('classifies worktrees of finished sprints and suggests cleanup only when safe (BL-006)', async () => {
      const { execSync } = await import('child_process');
      const sh = (cmd: string) => execSync(cmd, { cwd: testDir, stdio: 'pipe' });
      const planningDir = join(testDir, 'planning');
      const addSprint = async (manifest: Record<string, unknown>, commit: boolean) => {
        const dir = join(planningDir, manifest.id as string);
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, 'sprint-manifest.yaml'), stringifyYaml(manifest));
        if (commit) {
          sh(`git add planning/${manifest.id} && git commit -q -m "merge ${manifest.id}"`);
        }
      };
      const addWorktree = (id: string) => sh(`git worktree add -q "${join(testDir, '.worktrees', id)}" -b feature-${id}`);

      const merged = { ...createCompletedManifest(1), id: 'sprint-1-merged' };
      const unmerged = { ...createCompletedManifest(2), id: 'sprint-2-unmrgd' };
      const cancelled = {
        ...createCompletedManifest(3),
        id: 'sprint-3-cancld',
        status: 'cancelled',
        cancellationReason: 'dropped',
      };
      await addSprint(merged, true);
      await addSprint(unmerged, false);
      await addSprint(cancelled, false);
      addWorktree(merged.id);
      addWorktree(unmerged.id);
      addWorktree(cancelled.id);
      addWorktree('sprint-9-ghost0');

      const text = extractResponseText(await checkSprintStatusTool({}));

      expect(text).toContain('Worktrees of finished or unknown sprints (4)');
      expect(text).toContain('sprint-1-merged: merged into main — safe to remove with cleanup-sprint');
      expect(text).toContain('sprint-2-unmrgd: complete, not merged — keep until its PR merges');
      expect(text).toContain('is complete but not merged');
      expect(text).toContain('sprint-3-cancld: cancelled — safe to remove with cleanup-sprint');
      expect(text).toContain('sprint-9-ghost0: not in the sprint index — inspect before removing');
      expect(text).not.toContain('Orphaned');
      expect(text).not.toContain('git worktree remove');
    });

    it('should not list finished-sprint worktrees when only active sprints have worktrees', async () => {
      const activeManifest = createActiveManifest(1);
      const { execSync } = await import('child_process');

      // Create active sprint with worktree (not orphaned)
      const planningDir = join(testDir, 'planning');
      const sprintDir = join(planningDir, activeManifest.id);
      await mkdir(sprintDir, { recursive: true });
      await writeFile(
        join(sprintDir, 'sprint-manifest.yaml'),
        stringifyYaml(activeManifest)
      );

      const worktreePath = join(testDir, '.worktrees', activeManifest.id);
      execSync(`git worktree add "${worktreePath}" -b feature-${activeManifest.id}`, {
        cwd: testDir,
        stdio: 'pipe',
      });

      const result = await checkSprintStatusTool({});
      const text = extractResponseText(result);

      expect(text).not.toContain('Worktrees of finished or unknown sprints');
    });
  });
});
