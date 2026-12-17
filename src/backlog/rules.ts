/**
 * Backlog rules (sprint-28-cv773z BL-004)
 *
 * Transition rules (checked before `move`) and backlog rules (checked by
 * `check`), following Protocol §2.3.1. Every rule has a configurable
 * severity: error refuses the change, warn reports it, off skips it. Rules
 * that need a role the config turned off are skipped.
 */

import { canonicalStatus, splitPath, type BacklogConfig, type Role, type RuleName } from './config.js';
import { getPath, type BacklogItem, type LoadedBacklog } from './document.js';

export interface RuleIssue {
  /** Rule that produced the issue; 'shape' for structural problems that have no rule */
  rule: RuleName | 'shape';
  severity: 'error' | 'warning';
  item?: string;
  message: string;
}

/**
 * Look up another sprint's item: its status and whether that counts as done,
 * 'no-backlog' when that sprint's backlog can't be found, or null when the
 * backlog has no such item.
 */
export type CrossSprintLookup = (sprintId: string, itemId: string) => { status: string; done: boolean } | 'no-backlog' | null;

/** `sprint-<n>-<hash>:<item-id>` */
export const CROSS_SPRINT_REF = /^(sprint-\d+-[a-z0-9]+):(.+)$/;

type Rec = Record<string, unknown>;

export interface RuleContext {
  config: BacklogConfig;
  items: BacklogItem[];
  byId: Map<string, BacklogItem>;
  wipLimit: number | null;
  crossSprint?: CrossSprintLookup;
}

/** Build the context the rules need from a loaded backlog */
export function ruleContext(lb: LoadedBacklog, items: BacklogItem[], crossSprint?: CrossSprintLookup): RuleContext {
  const byId = new Map<string, BacklogItem>();
  for (const item of items) if (item.id !== '' && !byId.has(item.id)) byId.set(item.id, item);
  let wipLimit: number | null = null;
  const { sprintPath, sprintFields } = lb.config;
  if (sprintPath && sprintFields.wipLimit) {
    const sprint = getPath(lb.data, splitPath(sprintPath));
    const value = sprint && typeof sprint === 'object' ? (sprint as Rec)[sprintFields.wipLimit] : undefined;
    if (typeof value === 'number' && value > 0) wipLimit = value;
  }
  return { config: lb.config, items, byId, wipLimit, crossSprint };
}

/** Value of a role on an item (undefined when the role is off or the field is missing) */
export function roleValue(config: BacklogConfig, item: BacklogItem, role: Role): unknown {
  const field = config.fields[role];
  return field ? item.data[field] : undefined;
}

export function statusOf(config: BacklogConfig, item: BacklogItem): string {
  return canonicalStatus(config, roleValue(config, item, 'status'));
}

export function asList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  if (v === undefined || v === null || v === '') return [];
  return [v];
}

const nonEmpty = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== '';

class Issues {
  readonly list: RuleIssue[] = [];
  constructor(private readonly config: BacklogConfig) {}
  add(rule: RuleName, message: string, item?: string): void {
    const sev = this.config.rules[rule];
    if (sev === 'off') return;
    this.list.push({ rule, severity: sev === 'error' ? 'error' : 'warning', item, message });
  }
  shape(message: string, item?: string, severity: 'error' | 'warning' = 'error'): void {
    this.list.push({ rule: 'shape', severity, item, message });
  }
}

/** State of one dependency reference */
export function dependencyState(
  ctx: RuleContext,
  ref: string
): { kind: 'done' } | { kind: 'open'; status: string } | { kind: 'unknown'; why: string } {
  const cross = ref.match(CROSS_SPRINT_REF);
  if (cross && !ctx.byId.has(ref)) {
    if (!ctx.crossSprint) return { kind: 'unknown', why: `cannot look up ${cross[1]}'s backlog here` };
    const found = ctx.crossSprint(cross[1], cross[2]);
    if (found === 'no-backlog') return { kind: 'unknown', why: `no backlog found for ${cross[1]}` };
    if (found === null) return { kind: 'unknown', why: `${cross[1]}'s backlog has no ${cross[2]}` };
    return found.done ? { kind: 'done' } : { kind: 'open', status: found.status };
  }
  const dep = ctx.byId.get(ref);
  if (!dep) return { kind: 'unknown', why: `${ref} is not an item of this backlog (use sprint-<id>:<item> for another sprint's item)` };
  const status = statusOf(ctx.config, dep);
  return ctx.config.doneStatuses.includes(status) ? { kind: 'done' } : { kind: 'open', status };
}

/** Why an item may not start now (approval, dependencies, WIP limit); empty when it may */
function startBlockers(ctx: RuleContext, item: BacklogItem, issues: Issues, checkWip: boolean): void {
  const { config } = ctx;
  if (config.fields.approval) {
    const approval = roleValue(config, item, 'approval');
    if (!config.approvedValues.includes(String(approval ?? ''))) {
      issues.add('startRequiresApproval', `needs approval (${config.fields.approval}: ${approval ?? 'missing'}; allowed: ${config.approvedValues.join(', ')})`, item.id);
    }
  }
  if (config.fields.dependencies) {
    for (const ref of asList(roleValue(config, item, 'dependencies')).map(String)) {
      const state = dependencyState(ctx, ref);
      if (state.kind === 'open') issues.add('startRequiresDependenciesDone', `dependency ${ref} is ${state.status}`, item.id);
      else if (state.kind === 'unknown') issues.add('unknownDependency', `dependency ${state.why}`, item.id);
    }
  }
  if (checkWip && ctx.wipLimit !== null) {
    const active = ctx.items.filter((i) => i.id !== item.id && config.activeStatuses.includes(statusOf(config, i)));
    if (active.length >= ctx.wipLimit) {
      issues.add('startRespectsWipLimit', `WIP limit ${ctx.wipLimit} reached (${active.map((i) => i.id).join(', ')} already ${config.activeStatuses.join('/')})`, item.id);
    }
  }
}

export interface TransitionArgs {
  reason?: string;
  turn?: string;
  blockedReason?: string;
  /** Evidence added together with the transition */
  evidence?: string[];
}

/**
 * Check a status transition before it happens
 *
 * @returns Issues; any error means the transition must be refused (unless forced)
 */
export function checkTransition(ctx: RuleContext, item: BacklogItem, to: string, args: TransitionArgs): RuleIssue[] {
  const { config } = ctx;
  const issues = new Issues(config);
  const from = statusOf(config, item);

  if (config.statuses && !config.statuses.includes(to)) {
    issues.add('unknownStatus', `${to} is not a status (${config.statuses.join(', ')})`, item.id);
    if (config.rules.unknownStatus !== 'off') return issues.list;
  }
  if (!nonEmpty(args.reason)) issues.add('transitionRequiresReason', 'give a reason for the change', item.id);
  if (!nonEmpty(args.turn)) issues.add('transitionRequiresTurn', 'give the request-log turn (e.g. REQ-004)', item.id);

  const isActive = config.activeStatuses.includes(to);
  const isDone = config.doneStatuses.includes(to);
  if (isActive || isDone) startBlockers(ctx, item, issues, isActive && !config.activeStatuses.includes(from));

  if (config.blockedStatuses.includes(to) && config.fields.blockedReason) {
    if (!nonEmpty(args.blockedReason) && !nonEmpty(roleValue(config, item, 'blockedReason'))) {
      issues.add('blockRequiresReason', `say what blocks it (${config.fields.blockedReason})`, item.id);
    }
  }
  if (isDone && config.fields.evidence) {
    const existing = asList(roleValue(config, item, 'evidence'));
    if (existing.length === 0 && (args.evidence ?? []).length === 0) {
      issues.add('doneRequiresEvidence', 'add evidence (commits, test results, paths) when completing', item.id);
    }
  }
  if (config.closedStatuses.includes(from) && !config.closedStatuses.includes(to)) {
    issues.add('reopenClosedItem', `reopens an item that was ${from}`, item.id);
  }
  return issues.list;
}

/** Find dependency cycles among this backlog's items */
export function findCycles(ctx: RuleContext): string[][] {
  const { config } = ctx;
  if (!config.fields.dependencies) return [];
  const edges = new Map<string, string[]>();
  for (const item of ctx.byId.values()) {
    edges.set(item.id, asList(roleValue(config, item, 'dependencies')).map(String).filter((d) => ctx.byId.has(d)));
  }
  const cycles: string[][] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const stack: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    state.set(id, 'visiting');
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      if (state.get(next) === 'visiting') {
        const cycle = stack.slice(stack.indexOf(next));
        const key = [...cycle].sort().join(',');
        if (!seen.has(key)) {
          seen.add(key);
          cycles.push([...cycle, next]);
        }
      } else if (!state.has(next)) visit(next);
    }
    stack.pop();
    state.set(id, 'done');
  };
  for (const id of edges.keys()) if (!state.has(id)) visit(id);
  return cycles;
}

/** Check a whole backlog against the configured rules */
export function checkRules(ctx: RuleContext): RuleIssue[] {
  const { config } = ctx;
  const issues = new Issues(config);
  const seen = new Set<string>();

  for (const item of ctx.items) {
    if (item.id === '') {
      issues.shape(`item #${item.index + 1} has no ${config.fields.id}`);
      continue;
    }
    if (seen.has(item.id)) issues.add('duplicateId', `duplicate ${config.fields.id} ${item.id}`, item.id);
    seen.add(item.id);

    const raw = roleValue(config, item, 'status');
    const status = statusOf(config, item);
    if (config.fields.status) {
      if (raw === undefined || raw === null || raw === '') {
        issues.add('unknownStatus', `no ${config.fields.status}`, item.id);
      } else if (config.statuses && !config.statuses.includes(String(raw))) {
        if (config.statuses.includes(status)) issues.shape(`${config.fields.status} ${String(raw)} is an alias; write ${status}`, item.id, 'warning');
        else issues.add('unknownStatus', `${config.fields.status} ${String(raw)} is not one of ${config.statuses.join(', ')}`, item.id);
      }
    }
    if (config.fields.priority && config.priorities) {
      const p = roleValue(config, item, 'priority');
      if (!config.priorities.includes(String(p ?? ''))) {
        issues.add('unknownPriority', `${config.fields.priority} ${p ?? 'missing'} is not one of ${config.priorities.join(', ')}`, item.id);
      }
    }

    // Work in progress or done: approval and dependencies hold
    if (config.activeStatuses.includes(status) || config.doneStatuses.includes(status)) {
      startBlockers(ctx, item, issues, false);
    } else if (config.fields.dependencies) {
      for (const ref of asList(roleValue(config, item, 'dependencies')).map(String)) {
        const state = dependencyState(ctx, ref);
        if (state.kind === 'unknown') issues.add('unknownDependency', `dependency ${state.why}`, item.id);
      }
    }
    if (config.blockedStatuses.includes(status) && config.fields.blockedReason && !nonEmpty(roleValue(config, item, 'blockedReason'))) {
      issues.add('blockRequiresReason', `${status} without ${config.fields.blockedReason}`, item.id);
    }
    if (config.doneStatuses.includes(status) && config.fields.evidence && asList(roleValue(config, item, 'evidence')).length === 0) {
      issues.add('doneRequiresEvidence', `${status} without ${config.fields.evidence}`, item.id);
    }
    if (config.fields.acceptance && asList(roleValue(config, item, 'acceptance')).length === 0) {
      issues.add('addRequiresAcceptance', `no ${config.fields.acceptance}`, item.id);
    }
  }

  for (const cycle of findCycles(ctx)) issues.add('dependencyCycle', `dependency cycle ${cycle.join(' -> ')}`, cycle[0]);

  if (ctx.wipLimit !== null) {
    const active = ctx.items.filter((i) => config.activeStatuses.includes(statusOf(config, i)));
    if (active.length > ctx.wipLimit) {
      issues.add('startRespectsWipLimit', `${active.length} items ${config.activeStatuses.join('/')} (${active.map((i) => i.id).join(', ')}) exceed the WIP limit ${ctx.wipLimit}`);
    }
  }
  return issues.list;
}
