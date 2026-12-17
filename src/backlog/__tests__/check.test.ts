/**
 * backlog:check on the configurable tool (sprint-28-cv773z BL-007)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import { readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { backlogFromText } from '../document.js';
import { checkLoadedBacklog } from '../check.js';
import { makeCrossSprintLookup, resolveBacklogPath, findSprintBacklog } from '../resolve.js';

const FIXTURES = join(process.cwd(), 'src', 'backlog', '__tests__', 'fixtures');

describe('checkLoadedBacklog', () => {
  it('runs the strict §2.3.1 contract check for the default layout', () => {
    const lb = backlogFromText(readFileSync(join(FIXTURES, 'contract.yaml'), 'utf-8'), 'contract.yaml');
    const r = checkLoadedBacklog(lb);
    expect(r.mode).toBe('contract');
    expect(r.output).toBe('✅ contract.yaml follows the backlog contract (§2.3.1)\n');
  });

  it('runs the configurable rules for another layout, naming the profile', () => {
    const section = {
      profiles: {
        legacy: {
          itemsPath: 'tasks',
          metaPath: null,
          fields: { dependencies: 'deps', history: 'log', approval: null, evidence: null, blockedReason: null, updatedAt: null, owner: null, acceptance: 'acceptance_criteria' },
          statuses: ['not_started', 'in_progress', 'blocked', 'complete'],
          initialStatus: 'not_started',
          activeStatuses: ['in_progress'],
          doneStatuses: ['complete'],
          closedStatuses: ['complete'],
        },
      },
    };
    const text = readFileSync(join(FIXTURES, 'legacy-tasks.yaml'), 'utf-8');
    const r = checkLoadedBacklog(backlogFromText(text, 'legacy.yaml', { section, profile: 'legacy' }));
    expect(r.mode).toBe('rules');
    expect(r.output).toBe('⚠️  legacy.yaml: 0 error(s), 1 warning(s) [profile legacy]\n  warning TASK-377-003: no acceptance_criteria\n');
    expect(r.issues.every((i) => i.severity === 'warning')).toBe(true);
  });
});

describe('resolve and cross-sprint lookup', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'backlog-resolve-'));
    await mkdir(join(root, 'planning', 'sprint-1-aaa111'), { recursive: true });
    await mkdir(join(root, '.worktrees', 'sprint-2-bbb222', 'planning', 'sprint-2-bbb222'), { recursive: true });
    await writeFile(
      join(root, 'planning', 'sprint-1-aaa111', 'backlog.yaml'),
      'items:\n  - id: BL-001\n    status: done\n  - id: BL-002\n    status: in-progress\n'
    );
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('finds backlogs by sprint ID, worktree and path', () => {
    expect(findSprintBacklog(root, 'sprint-1-aaa111')).toBe(join(root, 'planning', 'sprint-1-aaa111', 'backlog.yaml'));
    // Not created yet: its home is the sprint's worktree
    expect(resolveBacklogPath({ sprintId: 'sprint-2-bbb222' }, root).path).toBe(join(root, '.worktrees', 'sprint-2-bbb222', 'planning', 'sprint-2-bbb222', 'backlog.yaml'));
    const cwd = join(root, '.worktrees', 'sprint-2-bbb222', 'planning');
    expect(resolveBacklogPath({ cwd }, root)).toEqual({ path: join(root, '.worktrees', 'sprint-2-bbb222', 'planning', 'sprint-2-bbb222', 'backlog.yaml'), sprintId: 'sprint-2-bbb222' });
    expect(resolveBacklogPath({ path: 'x/b.yaml', cwd: root }, root).path).toBe(join(root, 'x', 'b.yaml'));
    expect(() => resolveBacklogPath({ cwd: root }, root)).toThrow(/Name the backlog/);
    expect(() => resolveBacklogPath({ sprintId: 'nope' }, root)).toThrow(/not a sprint ID/);
  });

  it('looks up another sprint’s items with their done state', () => {
    const lookup = makeCrossSprintLookup(root, undefined);
    expect(lookup('sprint-1-aaa111', 'BL-001')).toEqual({ status: 'done', done: true });
    expect(lookup('sprint-1-aaa111', 'BL-002')).toEqual({ status: 'in-progress', done: false });
    expect(lookup('sprint-1-aaa111', 'BL-009')).toBeNull();
    expect(lookup('sprint-3-ccc333', 'BL-001')).toBe('no-backlog');
  });
});
