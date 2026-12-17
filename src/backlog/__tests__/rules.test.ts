/**
 * Backlog rules (sprint-28-cv773z BL-004)
 */

import { describe, it, expect } from '@jest/globals';
import { stringify } from 'yaml';
import { backlogFromText, listItems } from '../document.js';
import { checkRules, checkTransition, ruleContext, type CrossSprintLookup } from '../rules.js';

type Rec = Record<string, unknown>;
const item = (id: string, extra: Rec = {}): Rec => ({
  id,
  title: id,
  priority: 'P1',
  status: 'todo',
  approval: 'approved',
  dependencies: [],
  blocked_reason: null,
  acceptance: ['ok'],
  evidence: [],
  ...extra,
});

function ctxFor(items: Rec[], opts: { wip?: number; section?: unknown; cross?: CrossSprintLookup } = {}) {
  const doc = { meta: { updated_at: 'T' }, sprint: { id: 's', ...(opts.wip ? { wip_limit: opts.wip } : {}) }, items };
  const lb = backlogFromText(stringify(doc), 'b.yaml', { section: opts.section });
  const list = listItems(lb);
  return { ctx: ruleContext(lb, list, opts.cross), get: (id: string) => list.find((i) => i.id === id)! };
}

const OK = { reason: 'go', turn: 'REQ-1' };
const rules = (issues: { rule: string; severity: string }[]) => issues.map((i) => `${i.rule}:${i.severity}`);

describe('checkTransition', () => {
  it('allows a valid start', () => {
    const { ctx, get } = ctxFor([item('BL-001')]);
    expect(checkTransition(ctx, get('BL-001'), 'in-progress', OK)).toEqual([]);
  });

  it('requires a reason (error) and a turn (warning)', () => {
    const { ctx, get } = ctxFor([item('BL-001')]);
    expect(rules(checkTransition(ctx, get('BL-001'), 'in-progress', {}))).toEqual([
      'transitionRequiresReason:error',
      'transitionRequiresTurn:warning',
    ]);
  });

  it('refuses to start without approval or with open dependencies', () => {
    const { ctx, get } = ctxFor([item('BL-001'), item('BL-002', { approval: 'pending', dependencies: ['BL-001', 'BL-009'] })]);
    const issues = checkTransition(ctx, get('BL-002'), 'in-progress', OK);
    expect(rules(issues)).toEqual(['startRequiresApproval:error', 'startRequiresDependenciesDone:error', 'unknownDependency:error']);
    expect(issues[1].message).toBe('dependency BL-001 is todo');
  });

  it('checks cross-sprint dependencies through the lookup', () => {
    const cross: CrossSprintLookup = (_s, i) => (i === 'BL-001' ? { status: 'done', done: true } : i === 'BL-002' ? { status: 'todo', done: false } : null);
    const { ctx, get } = ctxFor([item('BL-001', { dependencies: ['sprint-9-aaa111:BL-001', 'sprint-9-aaa111:BL-002', 'sprint-9-aaa111:BL-003'] })], { cross });
    expect(checkTransition(ctx, get('BL-001'), 'in-progress', OK).map((i) => i.message)).toEqual([
      'dependency sprint-9-aaa111:BL-002 is todo',
      "dependency sprint-9-aaa111's backlog has no BL-003",
    ]);
  });

  it('respects the WIP limit only when starting', () => {
    const { ctx, get } = ctxFor([item('BL-001', { status: 'in-progress' }), item('BL-002')], { wip: 1 });
    expect(rules(checkTransition(ctx, get('BL-002'), 'in-progress', OK))).toEqual(['startRespectsWipLimit:error']);
    expect(checkTransition(ctx, get('BL-001'), 'done', { ...OK, evidence: ['x'] })).toEqual([]);
  });

  it('requires a blocked reason, and evidence for done', () => {
    const { ctx, get } = ctxFor([item('BL-001', { status: 'in-progress' })]);
    expect(rules(checkTransition(ctx, get('BL-001'), 'blocked', OK))).toEqual(['blockRequiresReason:error']);
    expect(checkTransition(ctx, get('BL-001'), 'blocked', { ...OK, blockedReason: 'waiting' })).toEqual([]);
    expect(rules(checkTransition(ctx, get('BL-001'), 'done', OK))).toEqual(['doneRequiresEvidence:warning']);
  });

  it('warns when reopening a closed item and rejects unknown statuses', () => {
    const { ctx, get } = ctxFor([item('BL-001', { status: 'done', evidence: ['e'] })]);
    expect(rules(checkTransition(ctx, get('BL-001'), 'todo', OK))).toEqual(['reopenClosedItem:warning']);
    expect(rules(checkTransition(ctx, get('BL-001'), 'finished', OK))).toEqual(['unknownStatus:error']);
  });

  it('honours severities and skips rules whose roles are off', () => {
    const section = { fields: { approval: null, evidence: null }, rules: { transitionRequiresTurn: 'off', startRequiresDependenciesDone: 'warn' } };
    const { ctx, get } = ctxFor([item('BL-001'), item('BL-002', { approval: 'pending', dependencies: ['BL-001'] })], { section });
    expect(rules(checkTransition(ctx, get('BL-002'), 'in-progress', { reason: 'r' }))).toEqual(['startRequiresDependenciesDone:warning']);
    expect(checkTransition(ctx, get('BL-002'), 'done', { reason: 'r' }).some((i) => i.rule === 'doneRequiresEvidence')).toBe(false);
  });
});

describe('checkRules', () => {
  it('passes a consistent backlog', () => {
    const { ctx } = ctxFor([item('BL-001', { status: 'done', evidence: ['e'] }), item('BL-002', { dependencies: ['BL-001'] })]);
    expect(checkRules(ctx)).toEqual([]);
  });

  it('reports duplicates, unknown values, cycles and inconsistent states', () => {
    const { ctx } = ctxFor(
      [
        item('BL-001', { dependencies: ['BL-002'] }),
        item('BL-002', { dependencies: ['BL-001'], priority: 'urgent' }),
        item('BL-002', { status: 'blocked' }),
        item('BL-003', { status: 'done', approval: 'pending' }),
        item('BL-004', { status: 'finished', acceptance: [] }),
        item('BL-005', { status: 'in-progress' }),
        item('BL-006', { status: 'in-progress' }),
        { title: 'no id' },
      ],
      { wip: 1 }
    );
    expect(rules(checkRules(ctx)).sort()).toEqual(
      [
        'addRequiresAcceptance:warning',
        'blockRequiresReason:error',
        'dependencyCycle:error',
        'doneRequiresEvidence:warning',
        'duplicateId:error',
        'shape:error',
        'startRequiresApproval:error',
        'startRespectsWipLimit:error',
        'unknownPriority:warning',
        'unknownStatus:error',
      ].sort()
    );
  });

  it('reports aliased statuses as warnings with the canonical value', () => {
    const { ctx } = ctxFor([item('BL-001', { status: 'completed', evidence: ['e'] })], { section: { statusAliases: { completed: 'done' } } });
    expect(checkRules(ctx)).toEqual([{ rule: 'shape', severity: 'warning', item: 'BL-001', message: 'status completed is an alias; write done' }]);
  });

  it('accepts any status and priority when the config lists none', () => {
    const { ctx } = ctxFor([item('BL-001', { status: 'whatever', priority: 'high' })], { section: { statuses: null, priorities: null } });
    expect(checkRules(ctx)).toEqual([]);
  });
});
