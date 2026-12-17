/**
 * Backlog write operations (sprint-28-cv773z BL-005)
 */

import { describe, it, expect } from '@jest/globals';
import { parse } from 'yaml';
import { backlogFromText, listItems } from '../document.js';
import { resolveBacklogConfig } from '../config.js';
import {
  initBacklogText,
  addItems,
  setFields,
  moveItem,
  addEvidence,
  approveItems,
  setSprintStatus,
  BacklogOperationError,
  type OpResult,
} from '../operations.js';
import { checkBacklog } from '../../scripts/backlog-check.js';

let tick = 0;
const ctx = { now: () => `2026-12-18T10:00:${String(tick++ % 60).padStart(2, '0')}Z` };
type Rec = Record<string, unknown>;

function apply(text: string, op: (lb: ReturnType<typeof backlogFromText>) => OpResult, section?: unknown): string {
  const r = op(backlogFromText(text, 'b.yaml', { section }));
  if (r.refused || r.text === null) throw new Error(r.output);
  return r.text;
}
const data = (text: string) => parse(text) as { meta: Rec; sprint: Rec; items: Rec[] };

const fresh = () => initBacklogText(resolveBacklogConfig(undefined), { sprintId: 'sprint-9-abc123', goal: 'Goal', status: 'in-progress', wipLimit: 1 }, ctx);

function withTwo(): string {
  let t = fresh();
  t = apply(t, (lb) => addItems(lb, [{ title: 'First', priority: 'P0', acceptance: ['works'], turn: 'REQ-1' }, { title: 'Second', priority: 'P1', acceptance: ['ok'], dependencies: ['BL-001'], turn: 'REQ-1' }], ctx));
  return t;
}

describe('init', () => {
  it('creates a backlog that meets the §2.3.1 contract', () => {
    const t = fresh();
    expect(checkBacklog(parse(t), () => null)).toEqual([]);
    expect(data(t).sprint).toEqual({ id: 'sprint-9-abc123', goal: 'Goal', status: 'in-progress', wip_limit: 1 });
  });
});

describe('add', () => {
  it('generates IDs, fills defaults and history, and touches meta', () => {
    const t = withTwo();
    const d = data(t);
    expect(d.items.map((i) => i.id)).toEqual(['BL-001', 'BL-002']);
    expect(d.items[1]).toMatchObject({ title: 'Second', priority: 'P1', status: 'todo', approval: 'pending', owner: 'llm', dependencies: ['BL-001'], blocked_reason: null, evidence: [] });
    expect((d.items[0].history as Rec[])[0]).toMatchObject({ from: null, to: 'todo', reason: 'Added to the backlog', turn_id: 'REQ-1' });
    expect(d.meta.updated_at).toBe(d.items[1].updated_at);
  });

  it('inserts after a given item and continues numbering', () => {
    const t = apply(withTwo(), (lb) => addItems(lb, [{ title: 'Between', priority: 'P2', acceptance: ['a'], after: 'BL-001', turn: 'REQ-2' }], ctx));
    expect(data(t).items.map((i) => i.id)).toEqual(['BL-001', 'BL-003', 'BL-002']);
  });

  it('refuses unknown dependencies and duplicate IDs', () => {
    const r = addItems(backlogFromText(withTwo(), 'b.yaml'), [{ title: 'X', priority: 'P1', acceptance: ['a'], dependencies: ['BL-099'], turn: 'R' }], ctx);
    expect(r.refused).toBe(true);
    expect(r.text).toBeNull();
    expect(r.output).toMatch(/BL-099 is not an item/);
    expect(() => addItems(backlogFromText(withTwo(), 'b.yaml'), [{ id: 'BL-001', title: 'X' }], ctx)).toThrow(BacklogOperationError);
  });

  it('warns about missing acceptance and turn but adds', () => {
    const r = addItems(backlogFromText(fresh(), 'b.yaml'), [{ title: 'Loose', priority: 'P3' }], ctx);
    expect(r.refused).toBe(false);
    expect(r.issues.map((i) => i.rule).sort()).toEqual(['addRequiresAcceptance', 'transitionRequiresTurn']);
  });

  it('creates the item list when the backlog has none', () => {
    const t = apply('meta:\n  updated_at: T\n', (lb) => addItems(lb, [{ title: 'One', priority: 'P1', acceptance: ['a'], turn: 'R' }], ctx));
    expect(data(t).items.map((i) => i.id)).toEqual(['BL-001']);
  });
});

describe('set', () => {
  it('records a material revision in history, but not other fields', () => {
    let t = apply(withTwo(), (lb) => setFields(lb, { id: 'BL-002', fields: { priority: 'P0' }, reason: 'Now critical', turn: 'REQ-3' }, ctx));
    let item = data(t).items[1];
    expect(item.priority).toBe('P0');
    expect((item.history as Rec[]).at(-1)).toMatchObject({ from: 'todo', to: 'todo', reason: 'Now critical', turn_id: 'REQ-3' });
    t = apply(t, (lb) => setFields(lb, { id: 'BL-002', fields: { notes: 'free text: kept' } }, ctx));
    item = data(t).items[1];
    expect(item.notes).toBe('free text: kept');
    expect(item.history as Rec[]).toHaveLength(2);
  });

  it('appends to and removes from lists, accepting role names', () => {
    let t = apply(withTwo(), (lb) => setFields(lb, { id: 'BL-001', append: { acceptance: ['second'] }, reason: 'r', turn: 'R' }, ctx));
    t = apply(t, (lb) => setFields(lb, { id: 'BL-002', remove: { dependencies: ['BL-001'] }, reason: 'r', turn: 'R' }, ctx));
    t = apply(t, (lb) => setFields(lb, { id: 'BL-002', fields: { blockedReason: null, owner: 'human' }, reason: 'r', turn: 'R' }, ctx));
    expect(data(t).items[0].acceptance).toEqual(['works', 'second']);
    expect(data(t).items[1]).toMatchObject({ dependencies: [], owner: 'human' });
  });

  it('refuses status and bookkeeping fields, and requires a reason for revisions', () => {
    const lb = backlogFromText(withTwo(), 'b.yaml');
    expect(() => setFields(lb, { id: 'BL-001', fields: { status: 'done' } }, ctx)).toThrow(/Use move/);
    expect(() => setFields(lb, { id: 'BL-001', fields: { history: [] } }, ctx)).toThrow(/maintained by the tool/);
    expect(setFields(lb, { id: 'BL-001', fields: { title: 'New' }, turn: 'R' }, ctx).refused).toBe(true);
    expect(setFields(lb, { id: 'BL-001', fields: { title: 'First' } }, ctx)).toMatchObject({ text: null, output: 'No change to BL-001' });
  });
});

describe('move', () => {
  it('runs the whole life cycle and keeps the backlog contract-valid', () => {
    let t = withTwo();
    t = apply(t, (lb) => approveItems(lb, { all: true, reason: 'Plan approved', turn: 'REQ-2' }, ctx));
    t = apply(t, (lb) => moveItem(lb, { id: 'BL-001', to: 'in-progress', reason: 'start', turn: 'REQ-3' }, ctx));
    t = apply(t, (lb) => moveItem(lb, { id: 'BL-001', to: 'blocked', reason: 'stuck', blockedReason: 'waiting for key', turn: 'REQ-3' }, ctx));
    expect(data(t).items[0].blocked_reason).toBe('waiting for key');
    t = apply(t, (lb) => moveItem(lb, { id: 'BL-001', to: 'in-progress', reason: 'key exported', turn: 'REQ-4' }, ctx));
    expect(data(t).items[0].blocked_reason).toBeNull();
    t = apply(t, (lb) => addEvidence(lb, { id: 'BL-001', add: ['tests 10/10'] }, ctx));
    t = apply(t, (lb) => moveItem(lb, { id: 'BL-001', to: 'done', reason: 'verified', evidence: ['commit abc'], turn: 'REQ-4' }, ctx));
    t = apply(t, (lb) => setSprintStatus(lb, { status: 'verifying' }, ctx));
    const d = data(t);
    expect(d.items[0]).toMatchObject({ status: 'done', evidence: ['tests 10/10', 'commit abc'] });
    expect((d.items[0].history as Rec[]).map((h) => h.to)).toEqual(['todo', 'todo', 'in-progress', 'blocked', 'in-progress', 'done']);
    expect(d.sprint.status).toBe('verifying');
    expect(checkBacklog(parse(t), () => null)).toEqual([]);
  });

  it('refuses a start that breaks the rules, and records a forced override', () => {
    const t = withTwo();
    const refused = moveItem(backlogFromText(t, 'b.yaml'), { id: 'BL-002', to: 'in-progress', reason: 'go', turn: 'R' }, ctx);
    expect(refused).toMatchObject({ refused: true, text: null });
    expect(refused.output).toMatch(/needs approval[\s\S]*dependency BL-001 is todo/);
    const forced = moveItem(backlogFromText(t, 'b.yaml'), { id: 'BL-002', to: 'in-progress', reason: 'go', turn: 'R' }, { ...ctx, force: true });
    expect(forced.refused).toBe(false);
    expect((data(forced.text!).items[1].history as Rec[]).at(-1)!.reason).toBe('go [forced: startRequiresApproval, startRequiresDependenciesDone]');
  });

  it('rejects moving to the current status and unknown items', () => {
    const lb = backlogFromText(withTwo(), 'b.yaml');
    expect(() => moveItem(lb, { id: 'BL-001', to: 'todo', reason: 'r' }, ctx)).toThrow(/already todo/);
    expect(() => moveItem(lb, { id: 'BL-404', to: 'done', reason: 'r' }, ctx)).toThrow(/No item BL-404/);
  });
});

describe('a legacy profile', () => {
  const section = {
    profiles: {
      legacy: {
        itemsPath: 'tasks',
        metaPath: null,
        fields: { dependencies: 'deps', history: 'log', approval: null, evidence: null, blockedReason: null, updatedAt: null, owner: null, acceptance: 'acceptance_criteria' },
        id: { prefix: 'TASK-377-' },
        statuses: ['not_started', 'in_progress', 'blocked', 'complete'],
        initialStatus: 'not_started',
        activeStatuses: ['in_progress'],
        doneStatuses: ['complete'],
        closedStatuses: ['complete'],
        statusAliases: { completed: 'complete' },
        history: { entry: { at: '$now', note: '$from -> $to: $reason' } },
        newItem: { deps: [] },
      },
    },
  };
  const LEGACY = `# Header comment
sprint:
  id: 377
  profile: legacy
tasks:
  - id: TASK-377-001
    title: Create module
    priority: P0
    status: completed   # done in PR 12
    deps: []
    log: []

  - id: TASK-377-002
    title: Wire it
    priority: P1
    status: not_started
    effort: 3h
    deps: [TASK-377-001]
    log: []
`;
  const withProfile = LEGACY.replace('sprint:\n  id: 377\n  profile: legacy\n', 'profile: legacy\nsprint:\n  id: 377\n');

  it('moves, adds and revises without writing roles that are off', () => {
    let t = apply(withProfile, (lb) => moveItem(lb, { id: 'TASK-377-002', to: 'in_progress', reason: 'start', turn: 'R' }, ctx), section);
    t = apply(t, (lb) => addItems(lb, [{ title: 'Third', priority: 'P2', acceptance: ['x'], turn: 'R' }], ctx), section);
    const d = parse(t) as { tasks: Rec[] };
    expect(d.tasks[1]).toEqual({ id: 'TASK-377-002', title: 'Wire it', priority: 'P1', status: 'in_progress', effort: '3h', deps: ['TASK-377-001'], log: [{ at: expect.any(String), note: 'not_started -> in_progress: start' }] });
    expect(d.tasks[2]).toEqual({ id: 'TASK-377-003', title: 'Third', priority: 'P2', status: 'not_started', deps: [], acceptance_criteria: ['x'], log: [{ at: expect.any(String), note: ' -> not_started: Added to the backlog' }] });
    expect(t.startsWith('# Header comment\nprofile: legacy\nsprint:\n  id: 377\ntasks:\n  - id: TASK-377-001\n    title: Create module\n    priority: P0\n    status: completed   # done in PR 12\n')).toBe(true);
    expect(listItems(backlogFromText(t, 'b.yaml', { section })).map((i) => i.id)).toHaveLength(3);
  });

  it('refuses operations whose role is off', () => {
    const lb = backlogFromText(withProfile, 'b.yaml', { section });
    expect(() => addEvidence(lb, { id: 'TASK-377-001', add: ['x'] }, ctx)).toThrow(/evidence role/);
    expect(() => approveItems(lb, { all: true }, ctx)).toThrow(/approval role/);
  });
});
