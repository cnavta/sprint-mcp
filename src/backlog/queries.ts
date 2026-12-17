/**
 * Backlog read operations (sprint-28-cv773z BL-006)
 *
 * Answers the common questions without the agent reading the whole file:
 * one item, a filtered list, what can start next, and a summary for the
 * verification report. Each returns text for people and agents, and plain
 * data for --json.
 */

import { splitPath } from './config.js';
import { getPath, listItems, type BacklogItem, type LoadedBacklog } from './document.js';
import { asList, checkRules, checkTransition, roleValue, ruleContext, statusOf, type CrossSprintLookup, type RuleIssue } from './rules.js';
import { BacklogOperationError } from './operations.js';

export interface QueryResult {
  output: string;
  data: unknown;
}

type Rec = Record<string, unknown>;

function priorityRank(lb: LoadedBacklog, item: BacklogItem): number {
  const list = lb.config.priorities;
  if (!list || !lb.config.fields.priority) return 0;
  const i = list.indexOf(String(roleValue(lb.config, item, 'priority') ?? ''));
  return i === -1 ? list.length : i;
}

/** Items sorted by priority (highest first), then file order */
export function byPriority(lb: LoadedBacklog, items: BacklogItem[]): BacklogItem[] {
  return [...items].sort((a, b) => priorityRank(lb, a) - priorityRank(lb, b) || a.index - b.index);
}

function oneLine(lb: LoadedBacklog, item: BacklogItem): string {
  const { config } = lb;
  const parts = [item.id];
  if (config.fields.priority) parts.push(String(roleValue(config, item, 'priority') ?? '-'));
  if (config.fields.status) parts.push(String(roleValue(config, item, 'status') ?? '-'));
  const title = config.fields.title ? roleValue(config, item, 'title') : undefined;
  let line = `${parts.join('  ')}  ${title ?? ''}`.trimEnd();
  const deps = config.fields.dependencies ? asList(roleValue(config, item, 'dependencies')).map(String) : [];
  if (deps.length) line += `  [deps: ${deps.join(', ')}]`;
  const br = config.fields.blockedReason ? roleValue(config, item, 'blockedReason') : undefined;
  if (br && config.blockedStatuses.includes(statusOf(config, item))) line += `  — blocked: ${String(br)}`;
  return line;
}

const summaryRow = (lb: LoadedBacklog, item: BacklogItem) => ({
  id: item.id,
  priority: lb.config.fields.priority ? (roleValue(lb.config, item, 'priority') ?? null) : null,
  status: lb.config.fields.status ? (roleValue(lb.config, item, 'status') ?? null) : null,
  title: lb.config.fields.title ? (roleValue(lb.config, item, 'title') ?? null) : null,
});

/** One item: its YAML exactly as written in the file */
export function showItem(lb: LoadedBacklog, id: string): QueryResult {
  const item = listItems(lb).find((i) => i.id === id);
  if (!item) throw new BacklogOperationError(`No item ${id} in ${lb.path}`);
  const node = lb.doc.getIn(item.path, true) as { range?: [number, number, number] } | undefined;
  let text = '';
  if (node?.range) {
    const start = lb.text.lastIndexOf('\n', node.range[0] - 1) + 1;
    let end = node.range[1];
    while (end > start && /\s/.test(lb.text[end - 1])) end--;
    const lines = lb.text.slice(start, end).split('\n');
    const indent = Math.min(...lines.filter((l) => l.trim() !== '').map((l) => l.match(/^ */)![0].length));
    text = lines.map((l) => l.slice(indent)).join('\n');
  }
  return { output: text + '\n', data: item.data };
}

export interface ListFilter {
  status?: string[];
  priority?: string[];
  owner?: string;
  text?: string;
  /** Only items that are not closed */
  open?: boolean;
}

export function listQuery(lb: LoadedBacklog, filter: ListFilter = {}): QueryResult {
  const { config } = lb;
  let items = listItems(lb).filter((i) => i.id !== '');
  if (filter.status?.length) {
    const wanted = filter.status.map((s) => config.statusAliases[s] ?? s);
    items = items.filter((i) => wanted.includes(statusOf(config, i)));
  }
  if (filter.priority?.length) items = items.filter((i) => filter.priority!.includes(String(roleValue(config, i, 'priority') ?? '')));
  if (filter.owner) items = items.filter((i) => String(roleValue(config, i, 'owner') ?? '') === filter.owner);
  if (filter.open) items = items.filter((i) => !config.closedStatuses.includes(statusOf(config, i)));
  if (filter.text) {
    const needle = filter.text.toLowerCase();
    items = items.filter((i) => JSON.stringify(i.data).toLowerCase().includes(needle));
  }
  const sorted = byPriority(lb, items);
  const output = sorted.length ? sorted.map((i) => oneLine(lb, i)).join('\n') + '\n' : 'No matching items\n';
  return { output, data: sorted.map((i) => summaryRow(lb, i)) };
}

/** What can be started now, and why the rest can't */
export function nextQuery(lb: LoadedBacklog, options: { limit?: number; crossSprint?: CrossSprintLookup } = {}): QueryResult {
  const { config } = lb;
  const items = listItems(lb).filter((i) => i.id !== '');
  const ctx = ruleContext(lb, items, options.crossSprint);
  const start = config.activeStatuses[0];
  const inProgress = items.filter((i) => config.activeStatuses.includes(statusOf(config, i)));
  const candidates = byPriority(
    lb,
    items.filter((i) => {
      const s = statusOf(config, i);
      return !config.activeStatuses.includes(s) && !config.closedStatuses.includes(s) && !config.blockedStatuses.includes(s);
    })
  );
  const startable: BacklogItem[] = [];
  const waiting: Array<{ item: BacklogItem; reasons: string[] }> = [];
  for (const item of candidates) {
    const errors = checkTransition(ctx, item, start, { reason: 'next', turn: 'next' }).filter((i) => i.severity === 'error');
    if (errors.length === 0) startable.push(item);
    else waiting.push({ item, reasons: errors.map((e) => e.message) });
  }
  const blocked = items.filter((i) => config.blockedStatuses.includes(statusOf(config, i)));
  const limit = options.limit ?? 5;

  let out = '';
  if (inProgress.length) out += `In progress:\n${inProgress.map((i) => `  ${oneLine(lb, i)}`).join('\n')}\n`;
  out += startable.length
    ? `Next (can start now, by priority):\n${startable.slice(0, limit).map((i) => `  ${oneLine(lb, i)}`).join('\n')}\n`
    : 'Nothing can start right now.\n';
  if (startable.length > limit) out += `  … and ${startable.length - limit} more\n`;
  if (waiting.length) out += `Waiting:\n${waiting.slice(0, limit).map((w) => `  ${w.item.id}: ${w.reasons.join('; ')}`).join('\n')}\n`;
  if (waiting.length > limit) out += `  … and ${waiting.length - limit} more\n`;
  if (blocked.length) out += `Blocked:\n${blocked.map((i) => `  ${oneLine(lb, i)}`).join('\n')}\n`;
  return {
    output: out,
    data: {
      inProgress: inProgress.map((i) => summaryRow(lb, i)),
      startable: startable.map((i) => summaryRow(lb, i)),
      waiting: waiting.map((w) => ({ ...summaryRow(lb, w.item), reasons: w.reasons })),
      blocked: blocked.map((i) => ({ ...summaryRow(lb, i), blockedReason: roleValue(config, i, 'blockedReason') ?? null })),
    },
  };
}

/** Counts, blocked and open items, items without history, and rule issues: Markdown for the verification report */
export function summaryQuery(lb: LoadedBacklog, options: { crossSprint?: CrossSprintLookup } = {}): QueryResult {
  const { config } = lb;
  const items = listItems(lb).filter((i) => i.id !== '');
  const count = (key: (i: BacklogItem) => string) => {
    const m = new Map<string, number>();
    for (const i of items) m.set(key(i), (m.get(key(i)) ?? 0) + 1);
    return m;
  };
  const byStatus = count((i) => statusOf(config, i) || '(none)');
  const statusOrder = [...(config.statuses ?? []), ...[...byStatus.keys()].filter((s) => !(config.statuses ?? []).includes(s))];
  const open = items.filter((i) => !config.closedStatuses.includes(statusOf(config, i)));
  const blocked = items.filter((i) => config.blockedStatuses.includes(statusOf(config, i)));
  const noHistory = config.fields.history ? items.filter((i) => asList(roleValue(config, i, 'history')).length === 0) : [];
  const issues: RuleIssue[] = checkRules(ruleContext(lb, listItems(lb), options.crossSprint));
  const errors = issues.filter((i) => i.severity === 'error').length;

  const meta = config.metaPath ? getPath(lb.data, splitPath(config.metaPath)) : undefined;
  const name = (meta as Rec | undefined)?.backlog_id ?? lb.path;
  let out = `## Backlog summary – ${String(name)}\n\n${items.length} items, ${open.length} open.\n\n| Status | Items |\n|---|---|\n`;
  for (const s of statusOrder) if (byStatus.get(s)) out += `| ${s} | ${byStatus.get(s)} |\n`;

  let byPriorityRows: Array<{ priority: string; open: number; closed: number }> = [];
  if (config.fields.priority) {
    const prios = [...new Set([...(config.priorities ?? []), ...items.map((i) => String(roleValue(config, i, 'priority') ?? '(none)'))])];
    byPriorityRows = prios
      .map((p) => {
        const ofP = items.filter((i) => String(roleValue(config, i, 'priority') ?? '(none)') === p);
        const closed = ofP.filter((i) => config.closedStatuses.includes(statusOf(config, i))).length;
        return { priority: p, open: ofP.length - closed, closed };
      })
      .filter((r) => r.open + r.closed > 0);
    out += `\n| Priority | Open | Closed |\n|---|---|---|\n${byPriorityRows.map((r) => `| ${r.priority} | ${r.open} | ${r.closed} |`).join('\n')}\n`;
  }
  if (blocked.length) {
    out += `\n**Blocked:**\n${blocked.map((i) => `- ${i.id}: ${String(roleValue(config, i, 'blockedReason') ?? '(no reason given)')}`).join('\n')}\n`;
  }
  if (open.length) out += `\n**Open items:**\n${byPriority(lb, open).map((i) => `- ${oneLine(lb, i)}`).join('\n')}\n`;
  if (noHistory.length) out += `\n**Without history:** ${noHistory.map((i) => i.id).join(', ')}\n`;
  out += `\n**Check:** ${errors} error(s), ${issues.length - errors} warning(s)${issues.length ? ' (run check for details)' : ''}\n`;

  return {
    output: out,
    data: {
      total: items.length,
      open: open.length,
      byStatus: Object.fromEntries(statusOrder.filter((s) => byStatus.get(s)).map((s) => [s, byStatus.get(s)])),
      byPriority: byPriorityRows,
      blocked: blocked.map((i) => ({ id: i.id, reason: roleValue(config, i, 'blockedReason') ?? null })),
      openItems: byPriority(lb, open).map((i) => summaryRow(lb, i)),
      withoutHistory: noHistory.map((i) => i.id),
      errors,
      warnings: issues.length - errors,
    },
  };
}
