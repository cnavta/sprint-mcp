/**
 * Backlog config resolution (sprint-28-cv773z BL-001)
 */

import { describe, it, expect } from '@jest/globals';
import { resolveBacklogConfig, DEFAULT_BACKLOG_CONFIG, BacklogConfigError, canonicalStatus } from '../config.js';

const legacy = {
  itemsPath: 'tasks',
  metaPath: null,
  fields: { dependencies: 'deps', history: 'log', approval: null, evidence: null },
  statuses: ['not_started', 'in_progress', 'blocked', 'complete'],
  initialStatus: 'not_started',
  activeStatuses: ['in_progress'],
  doneStatuses: ['complete'],
  closedStatuses: ['complete'],
  statusAliases: { completed: 'complete' },
  history: { entry: { at: '$now', note: '$from -> $to: $reason' } },
  newItem: { deps: [] },
  rules: { startRequiresApproval: 'off' },
};

describe('resolveBacklogConfig', () => {
  it('gives the §2.3.1 defaults without a section', () => {
    const c = resolveBacklogConfig(undefined);
    expect(c).toEqual(DEFAULT_BACKLOG_CONFIG);
    expect(c.itemsPath).toEqual(['items']);
    expect(c.fields.blockedReason).toBe('blocked_reason');
    expect(c.strictContract).toBe(true);
  });

  it('merges a repository section key by key', () => {
    const c = resolveBacklogConfig({ id: { prefix: 'TASK-' }, rules: { doneRequiresEvidence: 'error' } });
    expect(c.id).toEqual({ prefix: 'TASK-', width: 3 });
    expect(c.rules.doneRequiresEvidence).toBe('error');
    expect(c.rules.startRequiresApproval).toBe('error');
    expect(c.strictContract).toBe(true); // no layout key overridden
  });

  it('applies a named profile over the section, with null roles off', () => {
    const c = resolveBacklogConfig({ profiles: { 'bitbrat-legacy': legacy } }, 'bitbrat-legacy');
    expect(c.profile).toBe('bitbrat-legacy');
    expect(c.itemsPath).toEqual(['tasks']);
    expect(c.fields.dependencies).toBe('deps');
    expect(c.fields.approval).toBeNull();
    expect(c.fields.title).toBe('title'); // untouched roles keep defaults
    expect(c.history.entry).toEqual({ at: '$now', note: '$from -> $to: $reason' }); // replaced, not merged
    expect(c.newItem).toEqual({ deps: [] });
    expect(c.strictContract).toBe(false); // layout changed
    expect(canonicalStatus(c, 'completed')).toBe('complete');
  });

  it('accepts several itemsPath candidates and null statuses/priorities', () => {
    const c = resolveBacklogConfig({ itemsPath: ['items', 'tasks', 'backlog'], statuses: null, priorities: null });
    expect(c.itemsPath).toEqual(['items', 'tasks', 'backlog']);
    expect(c.statuses).toBeNull();
    expect(c.priorities).toBeNull();
  });

  it.each([
    [{ fields: { status: 3 } }, 'backlog.fields.status'],
    [{ fields: { colour: 'c' } }, 'backlog.fields.colour'],
    [{ rules: { startRequiresApproval: 'maybe' } }, 'backlog.rules.startRequiresApproval'],
    [{ rules: { noSuchRule: 'off' } }, 'backlog.rules.noSuchRule'],
    [{ id: { width: 0 } }, 'backlog.id.width'],
    [{ itemz: 'x' }, 'backlog.itemz'],
    [{ initialStatus: 'new' }, 'backlog.initialStatus'],
    [{ statusAliases: { finished: 'gone' } }, 'backlog.statusAliases.finished'],
    ['nope', 'backlog'],
  ])('rejects invalid config %j naming %s', (section, keyPath) => {
    let err: unknown;
    try {
      resolveBacklogConfig(section);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(BacklogConfigError);
    expect((err as BacklogConfigError).keyPath).toBe(keyPath);
  });

  it('names the known profiles when one is missing', () => {
    expect(() => resolveBacklogConfig({ profiles: { a: {} } }, 'b')).toThrow(/no such profile \(known: a\)/);
    expect(() => resolveBacklogConfig(undefined, 'b')).toThrow(/none defined/);
  });

  it('does not share state between calls', () => {
    const c = resolveBacklogConfig(undefined);
    c.fields.status = 'state';
    c.statuses!.push('x');
    expect(resolveBacklogConfig(undefined).fields.status).toBe('status');
    expect(DEFAULT_BACKLOG_CONFIG.statuses).toHaveLength(6);
  });
});
