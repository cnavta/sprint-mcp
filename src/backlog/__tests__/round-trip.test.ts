/**
 * Round-trip fidelity (sprint-28-cv773z BL-003)
 *
 * Fixtures model every backlog layout seen in sprint-mcp and BitBratPlatform.
 * Setting a field to its current value must not change a byte, and every edit
 * must leave the text outside the edited item unchanged.
 *
 * Optional: BACKLOG_CORPUS=<dir>[:<dir>…] runs the same checks read-only over
 * real backlogs (never writes). Not part of CI.
 */

import { describe, it, expect } from '@jest/globals';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import type { Node } from 'yaml';
import { backlogFromText, editBacklog, listItems, type LoadedBacklog } from '../document.js';

const FIXTURES = join(process.cwd(), 'src', 'backlog', '__tests__', 'fixtures');

const CASES: Array<[string, unknown, string]> = [
  ['contract.yaml', undefined, 'history'],
  ['legacy-tasks.yaml', { itemsPath: 'tasks', fields: { dependencies: 'deps', history: 'log', acceptance: 'acceptance_criteria' } }, 'log'],
  ['backlog-list.yaml', { itemsPath: 'backlog', fields: { dependencies: 'dependsOn', history: null } }, ''],
  ['comments.yaml', { fields: { dependencies: 'deps', history: 'log' } }, 'log'],
];

/** Text range of an item: from the start of its "- " line to the end of its last content line */
function itemRange(lb: LoadedBacklog, index: number): [number, number] {
  const node = lb.doc.getIn([...lb.itemsPath!, index], true) as Node;
  const start = lb.text.lastIndexOf('\n', node.range![0] - 1) + 1;
  let end = node.range![1];
  while (end > start && /\s/.test(lb.text[end - 1])) end--;
  const eol = lb.text.indexOf('\n', end);
  return [start, eol === -1 ? lb.text.length : eol];
}

function expectOnlyItemChanged(lb: LoadedBacklog, index: number, out: string): void {
  const [start, end] = itemRange(lb, index);
  expect(out.slice(0, start)).toBe(lb.text.slice(0, start));
  expect(out.slice(out.length - (lb.text.length - end))).toBe(lb.text.slice(end));
}

describe.each(CASES)('%s', (file, section, historyField) => {
  const text = readFileSync(join(FIXTURES, file), 'utf-8');
  const load = () => backlogFromText(text, file, { section });

  it('loads every item', () => {
    expect(listItems(load()).length).toBeGreaterThanOrEqual(2);
  });

  it('is byte-identical when fields are set to their current values', () => {
    const lb = load();
    const ed = editBacklog(lb);
    for (const item of listItems(lb)) {
      for (const field of ['status', 'title', 'priority']) {
        if (item.data[field] !== undefined) ed.set(item.path, field, item.data[field]);
      }
    }
    expect(ed.render()).toBe(text);
  });

  it('changes only the edited item for each kind of edit', () => {
    const base = load();
    for (const item of listItems(base)) {
      const edits: Array<(ed: ReturnType<typeof editBacklog>) => void> = [
        (ed) => ed.set(item.path, 'status', 'changed-status'),
        (ed) => ed.set(item.path, 'new_field', 'value: with colon'),
        (ed) => ed.set(item.path, 'title', 'A `new` title'),
      ];
      if (historyField) edits.push((ed) => ed.append(item.path, historyField, { at: '2026-12-18T00:00:00Z', note: 'appended' }));
      for (const edit of edits) {
        const lb = load();
        const ed = editBacklog(lb);
        edit(ed);
        expectOnlyItemChanged(lb, item.index, ed.render());
      }
    }
  });

  it('adds a new item after the existing text only', () => {
    const lb = load();
    const ed = editBacklog(lb);
    ed.insert(lb.itemsPath!, -1, { id: 'NEW-1', title: 'New', status: 'todo' });
    const out = ed.render();
    const [, end] = itemRange(lb, listItems(lb).length - 1);
    expect(out.slice(0, end)).toBe(text.slice(0, end));
    expect(out.slice(out.length - (text.length - end))).toBe(text.slice(end));
    expect(listItems(backlogFromText(out, file, { section })).map((i) => i.id)).toContain('NEW-1');
  });
});

// ---------------------------------------------------------------------------
// Optional read-only corpus run
// ---------------------------------------------------------------------------

function findBacklogs(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === '.worktrees') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) findBacklogs(p, out);
    else if (/backlog[^/]*\.ya?ml$/i.test(name)) out.push(p);
  }
  return out;
}

const corpus = process.env.BACKLOG_CORPUS;
(corpus ? describe : describe.skip)('real backlog corpus (BACKLOG_CORPUS, read-only)', () => {
  it('edits every parseable backlog without touching other items', () => {
    const files = corpus!.split(':').flatMap((d) => findBacklogs(d));
    const stats = { files: files.length, parseErrors: 0, noItems: 0, edited: 0, failures: [] as string[] };
    for (const file of files) {
      const text = readFileSync(file, 'utf-8');
      let lb: LoadedBacklog;
      try {
        lb = backlogFromText(text, file, { section: { itemsPath: ['items', 'tasks', 'backlog'] } });
      } catch {
        stats.parseErrors++;
        continue;
      }
      const items = listItems(lb).filter((i) => i.id !== '');
      if (items.length === 0) {
        stats.noItems++;
        continue;
      }
      for (const item of items.slice(0, 5)) {
        try {
          const noop = editBacklog(lb);
          if (item.data.status !== undefined) noop.set(item.path, 'status', item.data.status);
          if (noop.render() !== text) throw new Error('setting status to its current value changed the text');
          const ed = editBacklog(lb);
          ed.set(item.path, 'status', 'corpus-test');
          ed.set(item.path, 'corpus_note', 'added: by test');
          expectOnlyItemChanged(lb, item.index, ed.render());
          stats.edited++;
        } catch (e) {
          stats.failures.push(`${file} ${item.id}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
        }
      }
    }
    // eslint-disable-next-line no-console
    console.log(JSON.stringify({ ...stats, failures: stats.failures.length, firstFailures: stats.failures.slice(0, 10) }, null, 2));
    expect(stats.failures).toEqual([]);
  });
});
