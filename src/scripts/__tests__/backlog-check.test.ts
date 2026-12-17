/**
 * Backlog contract check (sprint-27-iicxrj BL-011)
 */

import { describe, it, expect } from '@jest/globals';
import { checkBacklog, type CrossSprintResolver } from '../backlog-check.js';

const T = '2026-12-17T10:00:00Z';

const item = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Item ${id}`,
  priority: 'P1',
  status: 'todo',
  approval: 'approved',
  owner: 'llm',
  dependencies: [],
  blocked_reason: null,
  acceptance: ['works'],
  evidence: [],
  updated_at: T,
  history: [{ at: T, from: null, to: (extra.status as string) ?? 'todo', reason: 'created', turn_id: 'REQ-001' }],
  ...extra,
});

const backlog = (items: unknown[], sprint: Record<string, unknown> = {}) => ({
  meta: {
    backlog_id: 'sprint-9-abc123-backlog',
    updated_at: T,
    status_values: ['todo', 'in-progress', 'blocked', 'done', 'deferred', 'cancelled'],
    approval_values: ['not-required', 'pending', 'approved'],
  },
  sprint: { id: 'sprint-9-abc123', goal: 'g', status: 'in-progress', wip_limit: 1, ...sprint },
  items,
});

const none: CrossSprintResolver = () => 'no-backlog';
const messages = (doc: unknown, resolver = none) =>
  checkBacklog(doc, resolver).map((i) => `${i.severity}:${i.item ?? '-'}:${i.message}`);

describe('checkBacklog', () => {
  it('accepts a well-formed backlog', () => {
    expect(
      messages(
        backlog([
          item('BL-001', { status: 'done', evidence: ['abc123'] }),
          item('BL-002', { status: 'in-progress', dependencies: ['BL-001'] }),
          item('BL-003', { status: 'blocked', blocked_reason: 'needs key' }),
        ])
      )
    ).toEqual([]);
  });

  it('reports missing structure', () => {
    const out = messages({ meta: {}, sprint: {}, items: [{ id: 'BL-001' }] });
    expect(out).toEqual(
      expect.arrayContaining([
        'error:-:meta.backlog_id is missing',
        'error:-:sprint.goal is missing',
        'error:BL-001:title is missing',
        'error:BL-001:history must be a list',
        'error:BL-001:blocked_reason is missing (use null when not blocked)',
      ])
    );
  });

  it('enforces approval, dependencies, evidence, blocked_reason and WIP', () => {
    const out = messages(
      backlog([
        item('BL-001', { status: 'in-progress', approval: 'pending' }),
        item('BL-002', { status: 'in-progress', dependencies: ['BL-003'] }),
        item('BL-003'),
        item('BL-004', { status: 'done' }),
        item('BL-005', { status: 'blocked' }),
        item('BL-006', { dependencies: ['BL-099'] }),
      ])
    );
    expect(out).toEqual(
      expect.arrayContaining([
        'error:BL-001:in-progress without approval (approval: pending)',
        'error:BL-002:in-progress while dependency BL-003 is todo',
        'error:BL-004:done without evidence',
        'error:BL-005:blocked without a blocked_reason',
        'error:BL-006:dependency BL-099 is not an item of this backlog (use sprint-<id>:BL-<n> for another sprint\'s item)',
        'error:-:2 items in progress (BL-001, BL-002) exceed wip_limit 1',
      ])
    );
  });

  it('checks that history ends in the current status', () => {
    const out = messages(backlog([item('BL-001', { status: 'done', evidence: ['x'], history: [{ at: T, from: null, to: 'todo', reason: 'r', turn_id: 'REQ-1' }] })]));
    expect(out).toContain('error:BL-001:last history entry goes to todo, but status is done');
  });

  it('resolves cross-sprint dependencies through the resolver', () => {
    const resolver: CrossSprintResolver = (sprintId, itemId) => {
      if (sprintId === 'sprint-8-done00') return itemId === 'BL-002' ? { status: 'done' } : null;
      if (sprintId === 'sprint-7-wip000') return { status: 'in-progress' };
      return 'no-backlog';
    };
    const ok = messages(backlog([item('BL-001', { status: 'in-progress', dependencies: ['sprint-8-done00:BL-002'] })]), resolver);
    expect(ok).toEqual([]);

    const out = messages(
      backlog(
        [
          item('BL-001', { status: 'in-progress', dependencies: ['sprint-7-wip000:BL-001'] }),
          item('BL-002', { status: 'in-progress', dependencies: ['sprint-8-done00:BL-009'] }),
          item('BL-003', { status: 'in-progress', dependencies: ['sprint-6-gone00:BL-001'] }),
        ],
        { wip_limit: 5 }
      ),
      resolver
    );
    expect(out).toEqual([
      'error:BL-001:in-progress while dependency sprint-7-wip000:BL-001 is in-progress',
      "error:BL-002:dependency sprint-8-done00:BL-009: sprint-8-done00's backlog has no BL-009",
      'error:BL-003:dependency sprint-6-gone00:BL-001: no backlog found for sprint-6-gone00',
    ]);
  });

  it('does not check cross-sprint dependencies of items that have not started', () => {
    expect(messages(backlog([item('BL-001', { dependencies: ['sprint-6-gone00:BL-001'] })]))).toEqual([]);
  });
});
