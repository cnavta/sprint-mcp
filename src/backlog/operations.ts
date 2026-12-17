/**
 * Backlog write operations (sprint-28-cv773z BL-005)
 *
 * Each operation takes a loaded backlog and returns the new text (or null
 * when nothing changed or the change was refused) plus a short report. The
 * caller saves the text with saveBacklog(). Bookkeeping is automatic: the
 * item's updatedAt, the backlog's meta timestamp and a history entry built
 * from the configured template.
 *
 * Rule errors refuse the change. With `force`, errors become warnings and the
 * history entry's reason records which rules were overridden.
 */

import { stringify } from 'yaml';
import { canonicalStatus, splitPath, type BacklogConfig, type Role } from './config.js';
import { editBacklog, getPath, listItems, type BacklogItem, type LoadedBacklog } from './document.js';
import { asList, checkTransition, dependencyState, roleValue, ruleContext, statusOf, type CrossSprintLookup, type RuleIssue } from './rules.js';
import type { PathSeg, YamlSpliceEditor } from './yaml-splice.js';

type Rec = Record<string, unknown>;

export interface OpContext {
  /** Clock, for tests; ISO-8601 UTC to the second */
  now?: () => string;
  crossSprint?: CrossSprintLookup;
  /** Turn rule errors into warnings and record the override */
  force?: boolean;
}

export interface OpResult {
  /** New file text, or null when nothing is to be written */
  text: string | null;
  /** True when rule errors refused the change */
  refused: boolean;
  /** Short report for the caller */
  output: string;
  issues: RuleIssue[];
}

/** A request that can't be carried out (unknown item, role turned off, …) */
export class BacklogOperationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BacklogOperationError';
  }
}

export const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

export function formatIssues(issues: RuleIssue[]): string {
  return issues.map((i) => `  ${i.severity === 'error' ? 'error  ' : 'warning'} ${i.item ? `${i.item}: ` : ''}${i.message}`).join('\n');
}

/** Errors refuse unless forced; forced errors become warnings */
function gate(issues: RuleIssue[], ctx: OpContext): { refused: boolean; issues: RuleIssue[]; forcedRules: string[] } {
  const errors = issues.filter((i) => i.severity === 'error');
  if (errors.length === 0) return { refused: false, issues, forcedRules: [] };
  if (!ctx.force) return { refused: true, issues, forcedRules: [] };
  return {
    refused: false,
    issues: issues.map((i) => (i.severity === 'error' ? { ...i, severity: 'warning' as const, message: `${i.message} (forced)` } : i)),
    forcedRules: [...new Set(errors.map((e) => e.rule))],
  };
}

function refusedResult(what: string, issues: RuleIssue[]): OpResult {
  return { text: null, refused: true, issues, output: `❌ ${what} refused; nothing was written:\n${formatIssues(issues)}\nFix the cause, or pass force to override (recorded in history).` };
}

function done(text: string | null, output: string, issues: RuleIssue[]): OpResult {
  const warnings = issues.filter((i) => i.severity === 'warning');
  return { text, refused: false, issues, output: warnings.length ? `${output}\n⚠️  Warnings:\n${formatIssues(warnings)}` : output };
}

/** Fill the history entry template */
export function historyEntry(config: BacklogConfig, vars: { now: string; from: unknown; to: unknown; reason: string; turn?: string }): Rec {
  const values: Record<string, unknown> = { now: vars.now, from: vars.from ?? null, to: vars.to ?? null, reason: vars.reason, turn: vars.turn ?? null };
  const fill = (v: unknown): unknown => {
    if (typeof v !== 'string') return v;
    const exact = v.match(/^\$(now|from|to|reason|turn)$/);
    if (exact) return values[exact[1]];
    return v.replace(/\$(now|from|to|reason|turn)\b/g, (_m, k: string) => (values[k] === null || values[k] === undefined ? '' : String(values[k])));
  };
  const out: Rec = {};
  for (const [k, v] of Object.entries(config.history.entry)) out[k] = fill(v);
  return out;
}

function findItem(lb: LoadedBacklog, id: string): BacklogItem {
  const item = listItems(lb).find((i) => i.id === id);
  if (!item) {
    const ids = listItems(lb).map((i) => i.id).filter(Boolean);
    throw new BacklogOperationError(`No item ${id} in ${lb.path}${ids.length ? ` (items: ${ids.slice(0, 20).join(', ')}${ids.length > 20 ? ', …' : ''})` : ''}`);
  }
  return item;
}

function requireRole(config: BacklogConfig, role: Role, operation: string): string {
  const field = config.fields[role];
  if (!field) throw new BacklogOperationError(`${operation} needs the ${role} role, which this backlog's config turns off`);
  return field;
}

function touchMeta(ed: YamlSpliceEditor, lb: LoadedBacklog, now: string): void {
  const { metaPath, metaUpdatedAt } = lb.config;
  if (!metaPath || !metaUpdatedAt) return;
  const segs = splitPath(metaPath);
  const meta = getPath(lb.data, segs);
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) ed.set(segs, metaUpdatedAt, now);
}

function touchItem(ed: YamlSpliceEditor, lb: LoadedBacklog, path: PathSeg[], now: string): void {
  if (lb.config.fields.updatedAt) ed.set(path, lb.config.fields.updatedAt, now);
}

function appendHistory(ed: YamlSpliceEditor, lb: LoadedBacklog, path: PathSeg[], entry: Rec): void {
  if (lb.config.fields.history) ed.append(path, lb.config.fields.history, entry);
}

const forcedNote = (reason: string, rules: string[]) => (rules.length ? `${reason} [forced: ${rules.join(', ')}]` : reason);

/** Resolve a field name given as a role name ("blockedReason") or a field name ("blocked_reason") */
function fieldName(config: BacklogConfig, key: string): string {
  if ((Object.keys(config.fields) as string[]).includes(key)) {
    const f = config.fields[key as Role];
    if (!f) throw new BacklogOperationError(`The ${key} role is turned off in this backlog's config`);
    return f;
  }
  return key;
}

function nextId(lb: LoadedBacklog): string {
  const { prefix, width } = lb.config.id;
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\d+)$`);
  let max = 0;
  for (const item of listItems(lb)) {
    const m = item.id.match(re);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, '0')}`;
}

function checkDependencies(lb: LoadedBacklog, deps: string[], itemId: string, ctx: OpContext, extraIds: string[] = []): RuleIssue[] {
  const items = listItems(lb);
  const rc = ruleContext(lb, items, ctx.crossSprint);
  const issues: RuleIssue[] = [];
  const sev = lb.config.rules.unknownDependency;
  if (sev === 'off') return issues;
  for (const ref of deps) {
    if (extraIds.includes(ref)) continue;
    const state = dependencyState(rc, ref);
    if (state.kind === 'unknown') issues.push({ rule: 'unknownDependency', severity: sev === 'error' ? 'error' : 'warning', item: itemId, message: `dependency ${state.why}` });
  }
  return issues;
}

function checkPriority(config: BacklogConfig, priority: unknown, itemId: string): RuleIssue[] {
  const sev = config.rules.unknownPriority;
  if (sev === 'off' || !config.priorities || priority === undefined) return [];
  if (config.priorities.includes(String(priority))) return [];
  return [{ rule: 'unknownPriority', severity: sev === 'error' ? 'error' : 'warning', item: itemId, message: `priority ${String(priority)} is not one of ${config.priorities.join(', ')}` }];
}

// ---------------------------------------------------------------------------
// init
// ---------------------------------------------------------------------------

export interface InitArgs {
  sprintId: string;
  goal?: string;
  status?: string;
  wipLimit?: number;
  backlogId?: string;
}

/** Text of a new, empty backlog for the given config */
export function initBacklogText(config: BacklogConfig, args: InitArgs, ctx: OpContext = {}): string {
  const now = (ctx.now ?? isoNow)();
  const root: Rec = {};
  const setPath = (path: string, value: unknown) => {
    const segs = splitPath(path);
    let cur = root;
    for (const seg of segs.slice(0, -1)) {
      if (!cur[seg] || typeof cur[seg] !== 'object') cur[seg] = {};
      cur = cur[seg] as Rec;
    }
    cur[segs[segs.length - 1]] = value;
  };
  if (config.metaPath) {
    const meta: Rec = { backlog_id: args.backlogId ?? `${args.sprintId}-backlog` };
    if (config.metaUpdatedAt) meta[config.metaUpdatedAt] = now;
    if (config.profile) meta.profile = config.profile;
    if (config.statuses) meta.status_values = config.statuses;
    if (config.fields.approval) meta.approval_values = [...new Set([config.approval.pending, ...config.approvedValues])];
    setPath(config.metaPath, meta);
  }
  if (config.sprintPath) {
    const sprint: Rec = {};
    const f = config.sprintFields;
    if (f.id) sprint[f.id] = args.sprintId;
    if (f.goal) sprint[f.goal] = args.goal ?? '';
    if (f.status) sprint[f.status] = args.status ?? 'planning';
    if (f.wipLimit && args.wipLimit) sprint[f.wipLimit] = args.wipLimit;
    setPath(config.sprintPath, sprint);
  }
  setPath(config.itemsPath[0], []);
  return stringify(root, { lineWidth: 0 });
}

// ---------------------------------------------------------------------------
// add
// ---------------------------------------------------------------------------

export interface AddArgs {
  title?: string;
  id?: string;
  priority?: string;
  acceptance?: string[];
  dependencies?: string[];
  owner?: string;
  approval?: string;
  /** Other fields of the new item (project fields or role names) */
  fields?: Rec;
  /** Insert after this item (default: at the end) */
  after?: string;
  reason?: string;
  turn?: string;
}

export function addItems(lb: LoadedBacklog, list: AddArgs[], ctx: OpContext = {}): OpResult {
  const { config } = lb;
  const now = (ctx.now ?? isoNow)();
  const existing = listItems(lb);
  const ed = editBacklog(lb);
  const issues: RuleIssue[] = [];
  const created: Rec[] = [];
  const newIds: string[] = [];

  // No item list yet: create it (at the first itemsPath) holding the new items
  const missingList = lb.itemsPath ? null : splitPath(config.itemsPath[0]);
  if (missingList) {
    const parent = getPath(lb.data, missingList.slice(0, -1));
    if (!parent || typeof parent !== 'object' || Array.isArray(parent)) {
      throw new BacklogOperationError(`${lb.path} has no item list (${config.itemsPath.join(' or ')}); add "${config.itemsPath[0]}: []" or run init`);
    }
  }

  let generated = nextId(lb);
  for (const args of list) {
    let id = args.id?.trim();
    if (!id) {
      id = generated;
      const n = Number(id.slice(config.id.prefix.length)) + 1;
      generated = `${config.id.prefix}${String(n).padStart(config.id.width, '0')}`;
    }
    if (existing.some((i) => i.id === id) || newIds.includes(id)) throw new BacklogOperationError(`Item ${id} already exists`);
    if (config.fields.title && !args.title?.trim()) throw new BacklogOperationError(`A new item needs a ${config.fields.title}`);

    const item: Rec = { [config.fields.id]: id };
    if (config.fields.title) item[config.fields.title] = args.title!.trim();
    if (config.fields.priority && args.priority !== undefined) item[config.fields.priority] = args.priority;
    if (config.fields.status) item[config.fields.status] = config.initialStatus;
    for (const [k, v] of Object.entries(config.newItem)) item[k] = v;
    const setRole = (role: Role, value: unknown) => {
      const f = config.fields[role];
      if (f && value !== undefined) item[f] = value;
    };
    setRole('approval', args.approval);
    setRole('owner', args.owner);
    setRole('dependencies', args.dependencies);
    setRole('acceptance', args.acceptance);
    for (const [k, v] of Object.entries(args.fields ?? {})) item[fieldName(config, k)] = v;
    if (config.fields.updatedAt) item[config.fields.updatedAt] = now;

    issues.push(...checkPriority(config, roleValue(config, { id, index: -1, path: [], data: item }, 'priority'), id));
    issues.push(...checkDependencies(lb, asList(config.fields.dependencies ? item[config.fields.dependencies] : []).map(String), id, ctx, newIds));
    if (config.fields.acceptance && asList(item[config.fields.acceptance]).length === 0 && config.rules.addRequiresAcceptance !== 'off') {
      issues.push({ rule: 'addRequiresAcceptance', severity: config.rules.addRequiresAcceptance === 'error' ? 'error' : 'warning', item: id, message: 'no acceptance criteria' });
    }
    if (!args.turn && config.rules.transitionRequiresTurn !== 'off') {
      issues.push({ rule: 'transitionRequiresTurn', severity: config.rules.transitionRequiresTurn === 'error' ? 'error' : 'warning', item: id, message: 'give the request-log turn (e.g. REQ-004)' });
    }
    created.push(item);
    newIds.push(id);
  }

  const g = gate(issues, ctx);
  if (g.refused) return refusedResult(`Adding ${newIds.join(', ')}`, g.issues);

  list.forEach((args, i) => {
    const item = created[i];
    if (config.fields.history) {
      item[config.fields.history] = [
        historyEntry(config, { now, from: null, to: config.initialStatus, reason: forcedNote(args.reason?.trim() || 'Added to the backlog', g.forcedRules), turn: args.turn }),
      ];
    }
    if (!missingList) ed.insert(lb.itemsPath!, args.after ? findItem(lb, args.after).index : -1, item);
  });
  if (missingList) ed.set(missingList.slice(0, -1), missingList[missingList.length - 1], created);
  touchMeta(ed, lb, now);
  return done(ed.render(), `✅ Added ${newIds.join(', ')}`, g.issues);
}

// ---------------------------------------------------------------------------
// set
// ---------------------------------------------------------------------------

export interface SetArgs {
  id: string;
  /** Field (or role name) -> new value */
  fields?: Rec;
  /** Field -> values to append to a list */
  append?: Record<string, unknown[]>;
  /** Field -> values to remove from a list */
  remove?: Record<string, unknown[]>;
  reason?: string;
  turn?: string;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function setFields(lb: LoadedBacklog, args: SetArgs, ctx: OpContext = {}): OpResult {
  const { config } = lb;
  const now = (ctx.now ?? isoNow)();
  const item = findItem(lb, args.id);
  const ed = editBacklog(lb);
  const issues: RuleIssue[] = [];
  const changed: string[] = [];
  const protectedFields = [config.fields.id, config.fields.status, config.fields.history, config.fields.updatedAt].filter(Boolean) as string[];

  const next: Rec = {};
  for (const [key, value] of Object.entries(args.fields ?? {})) next[fieldName(config, key)] = value;
  for (const [key, values] of Object.entries(args.append ?? {})) {
    const f = fieldName(config, key);
    const base = f in next ? next[f] : item.data[f];
    if (base !== undefined && base !== null && !Array.isArray(base)) throw new BacklogOperationError(`${f} of ${item.id} is not a list`);
    next[f] = [...asList(base), ...values];
  }
  for (const [key, values] of Object.entries(args.remove ?? {})) {
    const f = fieldName(config, key);
    const base = f in next ? next[f] : item.data[f];
    if (!Array.isArray(base)) throw new BacklogOperationError(`${f} of ${item.id} is not a list`);
    next[f] = base.filter((v) => !values.some((r) => same(r, v)));
  }

  for (const [field, value] of Object.entries(next)) {
    if (protectedFields.includes(field)) {
      throw new BacklogOperationError(
        field === config.fields.status ? `Use move to change ${field}` : `${field} is maintained by the tool and can't be set directly`
      );
    }
    if (same(item.data[field], value)) continue;
    changed.push(field);
    if (field === config.fields.priority) issues.push(...checkPriority(config, value, item.id));
    if (field === config.fields.dependencies) issues.push(...checkDependencies(lb, asList(value).map(String), item.id, ctx));
  }
  if (changed.length === 0) return done(null, `No change to ${item.id}`, []);

  const material = config.revisionRoles.map((r) => config.fields[r]).filter((f): f is string => !!f).filter((f) => changed.includes(f));
  if (material.length > 0 && config.fields.history) {
    if (!args.reason?.trim() && config.rules.transitionRequiresReason !== 'off') {
      issues.push({ rule: 'transitionRequiresReason', severity: config.rules.transitionRequiresReason === 'error' ? 'error' : 'warning', item: item.id, message: `give a reason for revising ${material.join(', ')}` });
    }
    if (!args.turn && config.rules.transitionRequiresTurn !== 'off') {
      issues.push({ rule: 'transitionRequiresTurn', severity: config.rules.transitionRequiresTurn === 'error' ? 'error' : 'warning', item: item.id, message: 'give the request-log turn (e.g. REQ-004)' });
    }
  }
  const g = gate(issues, ctx);
  if (g.refused) return refusedResult(`Changing ${item.id}`, g.issues);

  for (const field of changed) {
    const value = next[field];
    const appendOnly = args.append && !(args.fields && field in args.fields) && !(args.remove && field in args.remove) && Array.isArray(item.data[field]);
    if (appendOnly) {
      const added = (value as unknown[]).slice((item.data[field] as unknown[]).length);
      ed.append(item.path, field, ...added);
    } else {
      ed.set(item.path, field, value);
    }
  }
  touchItem(ed, lb, item.path, now);
  if (material.length > 0) {
    const status = config.fields.status ? item.data[config.fields.status] : null;
    appendHistory(ed, lb, item.path, historyEntry(config, { now, from: status, to: status, reason: forcedNote(args.reason?.trim() || `Revised ${material.join(', ')}`, g.forcedRules), turn: args.turn }));
  }
  touchMeta(ed, lb, now);
  return done(ed.render(), `✅ ${item.id}: changed ${changed.join(', ')}`, g.issues);
}

// ---------------------------------------------------------------------------
// move
// ---------------------------------------------------------------------------

export interface MoveArgs {
  id: string;
  to: string;
  reason?: string;
  turn?: string;
  blockedReason?: string;
  evidence?: string[];
}

export function moveItem(lb: LoadedBacklog, args: MoveArgs, ctx: OpContext = {}): OpResult {
  const { config } = lb;
  const statusField = requireRole(config, 'status', 'move');
  const now = (ctx.now ?? isoNow)();
  const items = listItems(lb);
  const item = findItem(lb, args.id);
  const to = canonicalStatus(config, args.to);
  const fromRaw = item.data[statusField];
  const from = statusOf(config, item);
  if (from === to) throw new BacklogOperationError(`${item.id} is already ${to}`);

  const rc = ruleContext(lb, items, ctx.crossSprint);
  const g = gate(checkTransition(rc, item, to, args), ctx);
  if (g.refused) return refusedResult(`Moving ${item.id} from ${from} to ${to}`, g.issues);

  const ed = editBacklog(lb);
  ed.set(item.path, statusField, to);
  const brField = config.fields.blockedReason;
  if (brField) {
    if (config.blockedStatuses.includes(to) && args.blockedReason?.trim()) ed.set(item.path, brField, args.blockedReason.trim());
    else if (!config.blockedStatuses.includes(to) && item.data[brField] !== null && item.data[brField] !== undefined && item.data[brField] !== '') {
      ed.set(item.path, brField, null);
    }
  }
  if (args.evidence && args.evidence.length > 0) ed.append(item.path, requireRole(config, 'evidence', 'Adding evidence'), ...args.evidence);
  touchItem(ed, lb, item.path, now);
  appendHistory(ed, lb, item.path, historyEntry(config, { now, from: fromRaw ?? null, to, reason: forcedNote(args.reason?.trim() ?? '', g.forcedRules), turn: args.turn }));
  touchMeta(ed, lb, now);
  return done(ed.render(), `✅ ${item.id}: ${from} -> ${to}`, g.issues);
}

// ---------------------------------------------------------------------------
// evidence, approve, sprint-status
// ---------------------------------------------------------------------------

export function addEvidence(lb: LoadedBacklog, args: { id: string; add: string[] }, ctx: OpContext = {}): OpResult {
  const field = requireRole(lb.config, 'evidence', 'evidence');
  if (args.add.length === 0) throw new BacklogOperationError('Give at least one evidence reference');
  const now = (ctx.now ?? isoNow)();
  const item = findItem(lb, args.id);
  const ed = editBacklog(lb);
  ed.append(item.path, field, ...args.add);
  touchItem(ed, lb, item.path, now);
  touchMeta(ed, lb, now);
  return done(ed.render(), `✅ ${item.id}: ${args.add.length} evidence reference(s) added`, []);
}

export function approveItems(
  lb: LoadedBacklog,
  args: { ids?: string[]; all?: boolean; value?: string; reason?: string; turn?: string },
  ctx: OpContext = {}
): OpResult {
  const { config } = lb;
  const field = requireRole(config, 'approval', 'approve');
  const value = args.value ?? config.approval.approved;
  const now = (ctx.now ?? isoNow)();
  const targets = args.all
    ? listItems(lb).filter((i) => i.data[field] === config.approval.pending)
    : (args.ids ?? []).map((id) => findItem(lb, id));
  if (!args.all && targets.length === 0) throw new BacklogOperationError('Give item IDs, or all');
  const changing = targets.filter((i) => i.data[field] !== value);
  if (changing.length === 0) return done(null, `No change: ${args.all ? 'no pending items' : 'already ' + value}`, []);
  const issues: RuleIssue[] = [];
  if (!args.turn && config.rules.transitionRequiresTurn !== 'off') {
    issues.push({ rule: 'transitionRequiresTurn', severity: config.rules.transitionRequiresTurn === 'error' ? 'error' : 'warning', message: 'give the request-log turn (e.g. REQ-004)' });
  }
  const g = gate(issues, ctx);
  if (g.refused) return refusedResult('Approval', g.issues);
  const ed = editBacklog(lb);
  for (const item of changing) {
    ed.set(item.path, field, value);
    touchItem(ed, lb, item.path, now);
    const status = config.fields.status ? item.data[config.fields.status] : null;
    appendHistory(ed, lb, item.path, historyEntry(config, { now, from: status, to: status, reason: forcedNote(args.reason?.trim() || `${field}: ${value}`, g.forcedRules), turn: args.turn }));
  }
  touchMeta(ed, lb, now);
  return done(ed.render(), `✅ ${field} ${value}: ${changing.map((i) => i.id).join(', ')}`, g.issues);
}

export function setSprintStatus(lb: LoadedBacklog, args: { status: string }, ctx: OpContext = {}): OpResult {
  const { sprintPath, sprintFields } = lb.config;
  if (!sprintPath || !sprintFields.status) throw new BacklogOperationError('This backlog config has no sprint status field');
  const segs = splitPath(sprintPath);
  const sprint = getPath(lb.data, segs);
  if (!sprint || typeof sprint !== 'object' || Array.isArray(sprint)) throw new BacklogOperationError(`${lb.path} has no ${sprintPath} mapping`);
  if ((sprint as Rec)[sprintFields.status] === args.status) return done(null, `No change: sprint status is already ${args.status}`, []);
  const now = (ctx.now ?? isoNow)();
  const ed = editBacklog(lb);
  ed.set(segs, sprintFields.status, args.status);
  touchMeta(ed, lb, now);
  return done(ed.render(), `✅ Sprint status: ${args.status}`, []);
}
