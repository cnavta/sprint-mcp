/**
 * Backlog read operations (sprint-28-cv773z BL-006)
 */

import { describe, it, expect } from '@jest/globals';
import { stringify } from 'yaml';
import { backlogFromText } from '../document.js';
import { showItem, listQuery, nextQuery, summaryQuery } from '../queries.js';

type Rec = Record<string, unknown>;
const item = (id: string, extra: Rec = {}): Rec => ({
  id,
  title: `Item ${id}`,
  priority: 'P1',
  status: 'todo',
  approval: 'approved',
  owner: 'llm',
  dependencies: [],
  blocked_reason: null,
  acceptance: ['ok'],
  evidence: [],
  history: [{ at: 'T', from: null, to: 'todo', reason: 'r', turn_id: 'R' }],
  ...extra,
});

const TEXT = stringify({
  meta: { backlog_id: 'q-backlog', updated_at: 'T' },
  sprint: { id: 's', wip_limit: 2 },
  items: [
    item('BL-001', { status: 'done', evidence: ['e'], priority: 'P0' }),
    item('BL-002', { status: 'in-progress', priority: 'P0' }),
    item('BL-003', { priority: 'P2', dependencies: ['BL-001'] }),
    item('BL-004', { priority: 'P0', dependencies: ['BL-002'] }),
    item('BL-005', { priority: 'P1', approval: 'pending' }),
    item('BL-006', { status: 'blocked', blocked_reason: 'needs API key', history: [] }),
    item('BL-007', { status: 'completed', evidence: ['e'], title: 'Aliased' }),
  ],
});
const load = () => backlogFromText(TEXT, 'b.yaml', { section: { statusAliases: { completed: 'done' } } });

describe('show', () => {
  it('returns the item as written, dedented', () => {
    const r = showItem(load(), 'BL-003');
    expect(r.output.startsWith('- id: BL-003\n  title: Item BL-003\n  priority: P2\n')).toBe(true);
    expect((r.data as Rec).dependencies).toEqual(['BL-001']);
    expect(() => showItem(load(), 'BL-999')).toThrow(/No item BL-999/);
  });
});

describe('list', () => {
  it('sorts by priority then file order, and filters', () => {
    expect((listQuery(load()).data as Rec[]).map((r) => r.id)).toEqual(['BL-001', 'BL-002', 'BL-004', 'BL-005', 'BL-006', 'BL-007', 'BL-003']);
    expect((listQuery(load(), { status: ['done'] }).data as Rec[]).map((r) => r.id)).toEqual(['BL-001', 'BL-007']);
    expect((listQuery(load(), { open: true, priority: ['P0'] }).data as Rec[]).map((r) => r.id)).toEqual(['BL-002', 'BL-004']);
    expect((listQuery(load(), { text: 'aliased' }).data as Rec[]).map((r) => r.id)).toEqual(['BL-007']);
    expect(listQuery(load(), { owner: 'human' }).output).toBe('No matching items\n');
  });

  it('prints one line per item with dependencies and block reasons', () => {
    const out = listQuery(load()).output;
    expect(out).toContain('BL-003  P2  todo  Item BL-003  [deps: BL-001]\n');
    expect(out).toContain('BL-006  P1  blocked  Item BL-006  — blocked: needs API key\n');
  });
});

describe('next', () => {
  it('lists startable items by priority and explains the others', () => {
    const r = nextQuery(load());
    const d = r.data as { inProgress: Rec[]; startable: Rec[]; waiting: Array<Rec & { reasons: string[] }>; blocked: Rec[] };
    expect(d.inProgress.map((x) => x.id)).toEqual(['BL-002']);
    expect(d.startable.map((x) => x.id)).toEqual(['BL-003']);
    expect(d.waiting.map((x) => [x.id, x.reasons])).toEqual([
      ['BL-004', ['dependency BL-002 is in-progress']],
      ['BL-005', ['needs approval (approval: pending; allowed: approved, not-required)']],
    ]);
    expect(d.blocked.map((x) => x.id)).toEqual(['BL-006']);
    expect(r.output).toMatch(/^In progress:\n  BL-002[\s\S]*Next \(can start now, by priority\):\n  BL-003/);
  });

  it('reports the WIP limit as the reason when it is reached', () => {
    const full = backlogFromText(TEXT.replace('wip_limit: 2', 'wip_limit: 1'), 'b.yaml');
    expect((nextQuery(full).data as { startable: unknown[] }).startable).toEqual([]);
    expect(nextQuery(full).output).toMatch(/WIP limit 1 reached/);
  });
});

describe('summary', () => {
  it('counts by status and priority and lists open, blocked and history-less items', () => {
    const r = summaryQuery(load());
    const d = r.data as Rec;
    expect(d).toMatchObject({ total: 7, open: 5, byStatus: { done: 2, 'in-progress': 1, blocked: 1, todo: 3 }, withoutHistory: ['BL-006'] });
    expect(r.output).toContain('## Backlog summary – q-backlog');
    expect(r.output).toContain('| done | 2 |');
    expect(r.output).toContain('| P0 | 2 | 1 |');
    expect(r.output).toContain('- BL-006: needs API key');
    expect(r.output).toMatch(/\*\*Check:\*\* 0 error\(s\), 1 warning\(s\)/); // the alias
  });
});
