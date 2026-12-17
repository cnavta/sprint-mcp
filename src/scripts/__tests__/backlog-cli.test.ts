/**
 * npm run backlog (sprint-28-cv773z BL-008)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { parse } from 'yaml';
import { buildRequest, parseArgs } from '../backlog-cli.js';
import { runBacklogOperation, type BacklogRequest } from '../../backlog/run.js';

const SPRINT = 'sprint-7-abc123';

describe('argument parsing', () => {
  it('parses positionals, repeatable and boolean flags, and --flag=value', () => {
    const p = parseArgs(['add', '--title', 'T', '--acceptance', 'a', '--acceptance=b', '--force', '--field', 'effort=3h']);
    expect(p.operation).toBe('add');
    expect(p.flags.get('acceptance')).toEqual(['a', 'b']);
    expect(p.flags.get('force')).toEqual(['true']);
    expect(p.flags.get('field')).toEqual(['effort=3h']);
  });

  it('builds requests for each operation', () => {
    const cwd = '/repo/.worktrees/sprint-7-abc123';
    expect(buildRequest(['move', 'BL-002', 'done', '--evidence', 'e1', '--turn', 'REQ-3', '--reason', 'ok'], cwd)).toMatchObject({
      operation: 'move',
      cwd,
      args: { id: 'BL-002', to: 'done', evidence: ['e1'], turn: 'REQ-3', reason: 'ok' },
    });
    expect(buildRequest(['set', 'BL-001', '--field', 'title=A: b', '--json-field', 'wip=[1,2]', '--append', 'acceptance=x', '--append', 'acceptance=y'], cwd)).toMatchObject({
      args: { id: 'BL-001', fields: { title: 'A: b', wip: [1, 2] }, append: { acceptance: ['x', 'y'] } },
    });
    expect(buildRequest(['approve', '--all', '--sprint', SPRINT], cwd)).toMatchObject({ sprintId: SPRINT, args: { all: true, ids: [] } });
    expect(buildRequest(['evidence', 'BL-1', 'a', 'b'], cwd)).toMatchObject({ args: { id: 'BL-1', evidence: ['a', 'b'] } });
    expect(buildRequest(['list', '--status', 'todo', '--status', 'blocked', '--open', '--json'], cwd)).toMatchObject({ json: true, args: { status: ['todo', 'blocked'], open: true } });
    expect(buildRequest(['help'], cwd)).toBe('help');
  });

  it('rejects unknown operations, missing values and bad key=value pairs', () => {
    expect(() => buildRequest(['frobnicate'], '/')).toThrow(/Unknown operation/);
    expect(() => buildRequest(['move', 'BL-1'], '/')).toThrow(/needs a status/);
    expect(() => buildRequest(['add', '--title'], '/')).toThrow(/needs a value/);
    expect(() => buildRequest(['set', 'BL-1', '--field', 'novalue'], '/')).toThrow(/name=value/);
    expect(() => buildRequest(['add', '--title', 'a', '--title', 'b'], '/')).toThrow(/given twice/);
  });
});

describe('runBacklogOperation in a sprint worktree', () => {
  let root: string;
  let wt: string;
  const run = (argv: string[], extra: Partial<BacklogRequest> = {}) => {
    const req = buildRequest(argv, wt) as BacklogRequest;
    return runBacklogOperation({ ...req, root, section: null, now: () => '2026-12-18T09:00:00Z', ...extra });
  };
  const backlog = async () => parse(await readFile(join(wt, 'planning', SPRINT, 'backlog.yaml'), 'utf-8'));

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'backlog-cli-'));
    wt = join(root, '.worktrees', SPRINT);
    await mkdir(join(wt, 'planning', SPRINT), { recursive: true });
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('initialises, adds, moves and checks the worktree backlog', async () => {
    expect(await run(['init', '--goal', 'Build it', '--status', 'in-progress', '--wip', '1'])).toMatchObject({ ok: true, written: true });
    expect((await run(['init'])).output).toMatch(/already exists/);
    await run(['add', '--title', 'First', '--priority', 'P0', '--acceptance', 'works', '--turn', 'REQ-1']);
    await run(['add', '--title', 'Second', '--priority', 'P1', '--acceptance', 'ok', '--dep', 'BL-001', '--turn', 'REQ-1']);
    expect((await run(['approve', '--all', '--turn', 'REQ-2', '--reason', 'approved'])).output).toMatch(/BL-001, BL-002/);
    const refused = await run(['move', 'BL-002', 'in-progress', '--turn', 'REQ-3', '--reason', 'go']);
    expect(refused).toMatchObject({ ok: false, written: false });
    expect(refused.output).toMatch(/dependency BL-001 is todo/);
    expect((await run(['move', 'BL-001', 'in-progress', '--turn', 'REQ-3', '--reason', 'go'])).ok).toBe(true);
    expect((await run(['move', 'BL-001', 'done', '--turn', 'REQ-3', '--reason', 'verified', '--evidence', 'tests pass'])).ok).toBe(true);
    const next = await run(['next', '--json']);
    expect(JSON.parse(next.output).startable.map((r: { id: string }) => r.id)).toEqual(['BL-002']);
    const check = await run(['check']);
    expect(check).toMatchObject({ ok: true });
    expect(check.output).toMatch(/follows the backlog contract/);
    const d = await backlog();
    expect(d.items[0]).toMatchObject({ status: 'done', evidence: ['tests pass'] });
    expect(d.sprint).toEqual({ id: SPRINT, goal: 'Build it', status: 'in-progress', wip_limit: 1 });
  });

  it('reports a missing backlog, unknown items and unparseable files without writing', async () => {
    expect((await run(['list'])).output).toMatch(/No backlog at .*create one with init/);
    await writeFile(join(wt, 'planning', SPRINT, 'backlog.yaml'), 'items:\n  - id: A\n    note: `x`\n');
    const r = await run(['show', 'A']);
    expect(r.ok).toBe(false);
    expect(r.output).toMatch(/backtick/);
    await writeFile(join(wt, 'planning', SPRINT, 'backlog.yaml'), 'items:\n  - id: A\n');
    expect((await run(['show', 'B'])).output).toMatch(/No item B/);
  });
});
