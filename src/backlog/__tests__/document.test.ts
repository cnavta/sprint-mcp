/**
 * Backlog documents and splice edits (sprint-28-cv773z BL-002)
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { mkdtemp, rm, writeFile, readFile, readdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import {
  backlogFromText,
  loadBacklog,
  listItems,
  editBacklog,
  saveBacklog,
  createBacklogFile,
  BacklogParseError,
  ConcurrentEditError,
  BacklogShapeError,
} from '../document.js';
import { BacklogEditError } from '../yaml-splice.js';

const BASIC = `# Sprint backlog
meta:
  backlog_id: s-backlog
  updated_at: 2026-01-01T00:00:00Z # last change

sprint:
  id: sprint-1-abc123
  goal: Test
  status: in-progress

items:
  # First item
  - id: BL-001
    title: "First: quoted"
    priority: P0
    status: todo
    dependencies: [BL-002]
    blocked_reason:
    history:
      - at: 2026-01-01T00:00:00Z
        from: null
        to: todo
        reason: created
        turn_id: REQ-001

  - id: BL-002
    title: Second
    priority: P1
    status: done
    dependencies: []
    blocked_reason: null
    history: []
`;

function parseError(text: string): BacklogParseError {
  try {
    backlogFromText(text, 'b.yaml');
  } catch (e) {
    return e as BacklogParseError;
  }
  throw new Error('expected a parse error');
}

describe('loading', () => {
  it('locates items through itemsPath candidates', () => {
    const lb = backlogFromText(BASIC, 'b.yaml');
    expect(lb.itemsPath).toEqual(['items']);
    expect(listItems(lb).map((i) => i.id)).toEqual(['BL-001', 'BL-002']);
    const tasks = backlogFromText('tasks:\n  - id: T-1\n', 't.yaml', { section: { itemsPath: ['items', 'tasks'] } });
    expect(tasks.itemsPath).toEqual(['tasks']);
    expect(backlogFromText('other: 1\n', 'n.yaml').itemsPath).toBeNull();
  });

  it('selects the profile named in meta.profile', () => {
    const lb = backlogFromText('meta:\n  profile: legacy\ntasks:\n  - id: T-1\n', 'p.yaml', {
      section: { profiles: { legacy: { itemsPath: 'tasks' } } },
    });
    expect(lb.config.profile).toBe('legacy');
    expect(lb.itemsPath).toEqual(['tasks']);
  });

  it('refuses an item list that is not a list', () => {
    expect(() => backlogFromText('items: 3\n', 'b.yaml')).toThrow(BacklogShapeError);
    expect(() => backlogFromText('- a\n', 'b.yaml')).toThrow(/not a YAML mapping/);
  });

  it.each([
    ['items:\n  - id: A\n    note: `code`\n', /backtick/],
    ['items:\n  - id: A\n    deps:\n      - @scope/pkg\n', /'@'/],
    ['items:\n  - id: A\n    note: key: value\n', /': '/],
    ['items:\n  - id: A\n    note: {$ref: x} more\n', /'\{'/],
    ['items:\n  - id: A\n---\nitems: []\n', /more than one YAML document/],
    ['items:\n  - id: A\n    id: B\n', /key appears twice/],
  ])('explains parse failures (%#)', (text, cause) => {
    const err = parseError(text);
    expect(err).toBeInstanceOf(BacklogParseError);
    expect(err.message).toMatch(cause);
    expect(err.message).toMatch(/nothing was written/);
  });

  it('reports the line and column of a parse failure', () => {
    const err = parseError('items:\n  - id: A\n    note: `code`\n');
    expect(err.line).toBe(3);
    expect(err.column).not.toBeNull();
  });
});

describe('splice edits', () => {
  it('changes only the edited field and keeps comments and quoting', () => {
    const lb = backlogFromText(BASIC, 'b.yaml');
    const ed = editBacklog(lb);
    ed.set(['items', 0], 'status', 'in-progress');
    const out = ed.render();
    expect(out).toBe(BASIC.replace('    status: todo\n', '    status: in-progress\n'));
  });

  it('keeps an inline comment after a replaced value', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.set(['meta'], 'updated_at', '2026-02-02T00:00:00Z');
    expect(ed.render()).toContain('  updated_at: 2026-02-02T00:00:00Z # last change\n');
  });

  it('fills an empty value and keeps flow style for scalar lists', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.set(['items', 0], 'blocked_reason', 'waiting for X');
    ed.set(['items', 0], 'dependencies', ['BL-002', 'BL-003']);
    const out = ed.render();
    expect(out).toContain('    blocked_reason: waiting for X\n');
    expect(out).toContain('    dependencies: [BL-002, BL-003]\n');
  });

  it('appends to a block list after its last entry', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.append(['items', 0], 'history', { at: 'T2', from: 'todo', to: 'in-progress', reason: 'go', turn_id: 'REQ-2' });
    const out = ed.render();
    expect(out).toContain(
      '        turn_id: REQ-001\n      - at: T2\n        from: todo\n        to: in-progress\n        reason: go\n        turn_id: REQ-2\n\n  - id: BL-002'
    );
  });

  it('appends to an empty flow list by rewriting it as a block list', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.append(['items', 1], 'history', { at: 'T', to: 'done' });
    const out = ed.render();
    expect(out).toContain('    history:\n      - at: T\n        to: done\n');
  });

  it('adds a missing key after the last pair of the mapping', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.set(['items', 1], 'evidence', ['commit abc']);
    expect(ed.render()).toMatch(/    history: \[\]\n    evidence:\n      - commit abc\n$/);
  });

  it('quotes new text that YAML would misread', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.set(['items', 1], 'title', '`code`: with @ and {braces}');
    const out = ed.render();
    expect(backlogFromText(out, 'b.yaml').data).toMatchObject({ items: [{}, { title: '`code`: with @ and {braces}' }] });
  });

  it('keeps double quotes when replacing a double-quoted string', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.set(['items', 0], 'title', 'Renamed');
    expect(ed.render()).toContain('    title: "Renamed"\n');
  });

  it('inserts items at the end or after an item, keeping blank-line separation', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    ed.insert(['items'], -1, { id: 'BL-004', title: 'Last' });
    ed.insert(['items'], 0, { id: 'BL-003', title: 'Middle' });
    const out = ed.render();
    const lb = backlogFromText(out, 'b.yaml');
    expect(listItems(lb).map((i) => i.id)).toEqual(['BL-001', 'BL-003', 'BL-002', 'BL-004']);
    expect(out).toContain('        turn_id: REQ-001\n\n  - id: BL-003\n    title: Middle\n\n  - id: BL-002');
    expect(out).toMatch(/    history: \[\]\n\n  - id: BL-004\n    title: Last\n$/);
  });

  it('inserts into an empty item list', () => {
    const ed = editBacklog(backlogFromText('meta:\n  x: 1\nitems: []\n', 'b.yaml'));
    ed.insert(['items'], -1, { id: 'BL-001' });
    expect(ed.render()).toBe('meta:\n  x: 1\nitems:\n  - id: BL-001\n');
  });

  it('supports unindented lists and four-space indentation', () => {
    const text = 'tasks:\n- id: T-1\n    status: todo\n'.replace('    status', '  status');
    const ed = editBacklog(backlogFromText(text, 't.yaml', { section: { itemsPath: 'tasks' } }));
    ed.append(['tasks', 0], 'log', { at: 'T', note: 'n' });
    ed.insert(['tasks'], -1, { id: 'T-2', log: [{ at: 'T' }] });
    expect(ed.render()).toBe('tasks:\n- id: T-1\n  status: todo\n  log:\n  - at: T\n    note: n\n- id: T-2\n  log:\n  - at: T\n');

    const four = 'items:\n    - id: A\n      status: todo\n';
    const ed4 = editBacklog(backlogFromText(four, 'f.yaml'));
    ed4.set(['items', 0], 'acceptance', ['one']);
    expect(ed4.render()).toBe('items:\n    - id: A\n      status: todo\n      acceptance:\n          - one\n');
  });

  it('refuses to append to a value that is not a list', () => {
    const ed = editBacklog(backlogFromText(BASIC, 'b.yaml'));
    expect(() => ed.append(['items', 0], 'title', 'x')).toThrow(BacklogEditError);
  });

  it('returns the text unchanged when nothing was edited', () => {
    expect(editBacklog(backlogFromText(BASIC, 'b.yaml')).render()).toBe(BASIC);
  });
});

describe('saving', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'backlog-doc-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes atomically and leaves no temp files', async () => {
    const path = join(dir, 'backlog.yaml');
    await writeFile(path, BASIC);
    const lb = await loadBacklog(path);
    const ed = editBacklog(lb);
    ed.set(['sprint'], 'status', 'verifying');
    await saveBacklog(lb, ed.render());
    expect(await readFile(path, 'utf-8')).toContain('  status: verifying\n');
    expect(await readdir(dir)).toEqual(['backlog.yaml']);
  });

  it('refuses to save when the file changed after loading', async () => {
    const path = join(dir, 'backlog.yaml');
    await writeFile(path, BASIC);
    const lb = await loadBacklog(path);
    await writeFile(path, BASIC + '# human edit\n');
    await expect(saveBacklog(lb, BASIC)).rejects.toThrow(ConcurrentEditError);
    expect(await readFile(path, 'utf-8')).toContain('# human edit');
  });

  it('refuses to save text that does not parse', async () => {
    const path = join(dir, 'backlog.yaml');
    await writeFile(path, BASIC);
    const lb = await loadBacklog(path);
    await expect(saveBacklog(lb, 'items: [\n')).rejects.toThrow(BacklogParseError);
    expect(await readFile(path, 'utf-8')).toBe(BASIC);
  });

  it('creates a new file but never overwrites one', async () => {
    const path = join(dir, 'backlog.yaml');
    await createBacklogFile(path, 'items: []\n');
    await expect(createBacklogFile(path, 'items: []\n')).rejects.toThrow(/already exists/);
  });
});
