/**
 * MCP tools backlog-read / backlog-write (sprint-28-cv773z BL-009)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, mkdir, rm, readFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { parse } from 'yaml';
import { backlogReadTool, backlogWriteTool, BACKLOG_READ_TOOL, BACKLOG_WRITE_TOOL } from '../backlog-tools.js';

const SPRINT = 'sprint-5-xyz789';

describe('backlog MCP tools', () => {
  let root: string;
  let wt: string;
  const saved = process.env.SPRINT_ROOT;
  const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'backlog-tools-'));
    wt = join(root, '.worktrees', SPRINT);
    await mkdir(join(wt, 'planning', SPRINT), { recursive: true });
    await mkdir(join(root, 'planning'), { recursive: true });
    process.env.SPRINT_ROOT = root;
  });
  afterEach(async () => {
    if (saved === undefined) delete process.env.SPRINT_ROOT;
    else process.env.SPRINT_ROOT = saved;
    await rm(root, { recursive: true, force: true });
  });

  it('advertises separate read and write operations', () => {
    expect(BACKLOG_READ_TOOL.inputSchema.properties.operation.enum).toEqual(['show', 'list', 'next', 'summary', 'check']);
    expect(BACKLOG_WRITE_TOOL.inputSchema.properties.operation.enum).toEqual(['init', 'add', 'set', 'move', 'evidence', 'approve', 'sprint-status']);
  });

  it('writes and reads the backlog of the worktree named by cwd', async () => {
    const cwd = wt;
    expect((await backlogWriteTool({ operation: 'init', cwd, goal: 'G', status: 'in-progress', wipLimit: 2 })).isError).toBe(false);
    await backlogWriteTool({ operation: 'add', cwd, turn: 'REQ-1', items: [{ title: 'A', priority: 'P0', acceptance: ['a'] }, { title: 'B', priority: 'P1', acceptance: ['b'], dependencies: ['BL-001'] }] });
    await backlogWriteTool({ operation: 'approve', cwd, all: true, turn: 'REQ-2', reason: 'approved' });
    const moved = await backlogWriteTool({ operation: 'move', cwd, id: 'BL-001', to: 'in-progress', turn: 'REQ-3', reason: 'start' });
    expect(text(moved)).toMatch(/BL-001: todo -> in-progress/);

    const refused = await backlogWriteTool({ operation: 'move', cwd, id: 'BL-002', to: 'done', turn: 'REQ-3', reason: 'skip' });
    expect(refused.isError).toBe(true);

    const next = await backlogReadTool({ operation: 'next', cwd, json: true });
    expect(JSON.parse(text(next)).inProgress.map((r: { id: string }) => r.id)).toEqual(['BL-001']);
    const summary = await backlogReadTool({ operation: 'summary', sprintId: SPRINT });
    expect(text(summary)).toMatch(/2 items, 2 open/);
    expect((await backlogReadTool({ operation: 'check', path: join(wt, 'planning', SPRINT, 'backlog.yaml') })).isError).toBe(false);

    const d = parse(await readFile(join(wt, 'planning', SPRINT, 'backlog.yaml'), 'utf-8'));
    expect(d.items.map((i: { status: string }) => i.status)).toEqual(['in-progress', 'todo']);
  });

  it('keeps read and write operations apart, and reports a missing target', async () => {
    expect(text(await backlogReadTool({ operation: 'move', cwd: wt }))).toMatch(/backlog-read operation must be one of/);
    expect((await backlogWriteTool({ operation: 'list', cwd: wt })).isError).toBe(true);
    const none = await backlogReadTool({ operation: 'list', cwd: root });
    expect(none.isError).toBe(true);
    expect(text(none)).toMatch(/Which backlog\?|No backlog at/); // no worktree in cwd: falls back to the only active sprint, if any
  });
});
