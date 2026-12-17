/**
 * Backlog contract check (Protocol §2.3.1; sprint-27-iicxrj BL-011)
 *
 * Checks a sprint's backlog.yaml against the Backlog Accountability
 * Contract: required fields, allowed values, and the transition rules that
 * can be read from the current state (an item in progress or done is
 * approved and its dependencies are done; a blocked item says why; a done
 * item has evidence; the WIP limit holds; history ends in the current
 * status).
 *
 * Dependencies may name another sprint's item as `sprint-<n>-<hash>:BL-<n>`
 * (R7). The resolver looks that item up in the other sprint's backlog.
 */

export interface BacklogIssue {
  severity: 'error' | 'warning';
  /** Item ID, when the issue is about one item */
  item?: string;
  message: string;
}

/**
 * Look up another sprint's backlog item: its status, or 'no-backlog' when
 * that sprint's backlog can't be found, or null when the backlog has no such
 * item.
 */
export type CrossSprintResolver = (sprintId: string, itemId: string) => { status: string } | 'no-backlog' | null;

const DEFAULT_STATUS_VALUES = ['todo', 'in-progress', 'blocked', 'done', 'deferred', 'cancelled'];
const DEFAULT_APPROVAL_VALUES = ['not-required', 'pending', 'approved'];
const PRIORITIES = ['P0', 'P1', 'P2', 'P3'];
const OWNERS = ['human', 'llm', 'partnership', 'external'];
const CROSS_SPRINT_DEP = /^(sprint-\d+-[a-z0-9]+):(BL-\d+)$/;

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isTimestamp = (v: unknown): boolean =>
  (typeof v === 'string' && !Number.isNaN(Date.parse(v))) || v instanceof Date;

/** Check a parsed backlog document */
export function checkBacklog(doc: unknown, resolveCrossSprint: CrossSprintResolver): BacklogIssue[] {
  const issues: BacklogIssue[] = [];
  const error = (message: string, item?: string) => issues.push({ severity: 'error', item, message });
  const warn = (message: string, item?: string) => issues.push({ severity: 'warning', item, message });

  if (!isRec(doc)) {
    error('The backlog is not a YAML mapping');
    return issues;
  }

  // meta
  const meta = doc.meta;
  let statusValues = DEFAULT_STATUS_VALUES;
  let approvalValues = DEFAULT_APPROVAL_VALUES;
  if (!isRec(meta)) {
    error('Missing meta');
  } else {
    if (!isNonEmptyString(meta.backlog_id)) error('meta.backlog_id is missing');
    if (!isTimestamp(meta.updated_at)) error('meta.updated_at is missing or not a timestamp');
    if (Array.isArray(meta.status_values)) statusValues = meta.status_values as string[];
    else error('meta.status_values is missing');
    if (Array.isArray(meta.approval_values)) approvalValues = meta.approval_values as string[];
    else error('meta.approval_values is missing');
  }

  // sprint
  const sprint = doc.sprint;
  let wipLimit: number | null = null;
  if (!isRec(sprint)) {
    error('Missing sprint');
  } else {
    for (const field of ['id', 'goal', 'status']) {
      if (!isNonEmptyString(sprint[field])) error(`sprint.${field} is missing`);
    }
    if (sprint.wip_limit !== undefined) {
      if (typeof sprint.wip_limit === 'number' && sprint.wip_limit > 0) wipLimit = sprint.wip_limit;
      else error('sprint.wip_limit must be a positive number when present');
    }
  }

  // items
  if (!Array.isArray(doc.items)) {
    error('items is missing or not a list');
    return issues;
  }
  const items = doc.items.filter(isRec);
  if (items.length !== doc.items.length) error('Every entry of items must be a mapping');

  const byId = new Map<string, Rec>();
  for (const item of items) {
    const id = isNonEmptyString(item.id) ? item.id : '(no id)';
    if (byId.has(id)) error(`Duplicate item ID ${id}`, id);
    byId.set(id, item);
  }

  const metaUpdated = isRec(meta) && isTimestamp(meta.updated_at) ? Date.parse(String(meta.updated_at)) : null;

  for (const item of items) {
    const id = isNonEmptyString(item.id) ? item.id : '(no id)';
    if (!/^BL-\d+$/.test(id)) warn(`Item ID ${id} does not follow BL-<number>`, id);

    for (const field of ['title', 'priority', 'status', 'approval', 'owner', 'updated_at']) {
      if (item[field] === undefined || item[field] === null || item[field] === '') error(`${field} is missing`, id);
    }
    for (const field of ['dependencies', 'acceptance', 'evidence', 'history']) {
      if (!Array.isArray(item[field])) error(`${field} must be a list`, id);
    }
    if (!('blocked_reason' in item)) error('blocked_reason is missing (use null when not blocked)', id);

    const status = String(item.status ?? '');
    const approval = String(item.approval ?? '');
    if (item.priority !== undefined && !PRIORITIES.includes(String(item.priority))) error(`priority ${String(item.priority)} is not P0–P3`, id);
    if (item.status !== undefined && !statusValues.includes(status)) error(`status ${status} is not one of ${statusValues.join(', ')}`, id);
    if (item.approval !== undefined && !approvalValues.includes(approval)) error(`approval ${approval} is not one of ${approvalValues.join(', ')}`, id);
    if (item.owner !== undefined && !OWNERS.includes(String(item.owner))) warn(`owner ${String(item.owner)} is not one of ${OWNERS.join(', ')}`, id);

    if (Array.isArray(item.acceptance) && item.acceptance.length === 0) error('acceptance has no criteria', id);

    // Blocked items say why; others have no blocked_reason
    if (status === 'blocked' && !isNonEmptyString(item.blocked_reason)) error('blocked without a blocked_reason', id);
    if (status !== 'blocked' && item.blocked_reason !== null && item.blocked_reason !== undefined) {
      warn('blocked_reason is set but the item is not blocked', id);
    }

    // Started or finished work: approved, dependencies done
    if (status === 'in-progress' || status === 'done') {
      if (approval !== 'approved' && approval !== 'not-required') error(`${status} without approval (approval: ${approval})`, id);
      for (const dep of Array.isArray(item.dependencies) ? item.dependencies : []) {
        const depId = String(dep);
        const cross = depId.match(CROSS_SPRINT_DEP);
        if (cross) {
          const found = resolveCrossSprint(cross[1], cross[2]);
          if (found === 'no-backlog') error(`dependency ${depId}: no backlog found for ${cross[1]}`, id);
          else if (found === null) error(`dependency ${depId}: ${cross[1]}'s backlog has no ${cross[2]}`, id);
          else if (found.status !== 'done') error(`${status} while dependency ${depId} is ${found.status}`, id);
        } else if (!byId.has(depId)) {
          error(`dependency ${depId} is not an item of this backlog (use sprint-<id>:BL-<n> for another sprint's item)`, id);
        } else if (byId.get(depId)!.status !== 'done') {
          error(`${status} while dependency ${depId} is ${String(byId.get(depId)!.status)}`, id);
        }
      }
    } else {
      for (const dep of Array.isArray(item.dependencies) ? item.dependencies : []) {
        const depId = String(dep);
        if (!CROSS_SPRINT_DEP.test(depId) && !byId.has(depId)) {
          error(`dependency ${depId} is not an item of this backlog (use sprint-<id>:BL-<n> for another sprint's item)`, id);
        }
      }
    }

    if (status === 'done' && Array.isArray(item.evidence) && item.evidence.length === 0) error('done without evidence', id);

    // History: entries complete and ending in the current status
    if (Array.isArray(item.history)) {
      if (item.history.length === 0) error('history is empty', id);
      item.history.forEach((h, i) => {
        if (!isRec(h)) {
          error(`history[${i}] is not a mapping`, id);
          return;
        }
        if (!isTimestamp(h.at)) error(`history[${i}].at is missing or not a timestamp`, id);
        if (!isNonEmptyString(h.to)) error(`history[${i}].to is missing`, id);
        if (!isNonEmptyString(h.reason)) error(`history[${i}].reason is missing`, id);
        if (!isNonEmptyString(h.turn_id)) error(`history[${i}].turn_id is missing`, id);
      });
      const last = item.history[item.history.length - 1];
      if (isRec(last) && isNonEmptyString(last.to) && item.status !== undefined && last.to !== status) {
        error(`last history entry goes to ${last.to}, but status is ${status}`, id);
      }
    }

    if (metaUpdated !== null && isTimestamp(item.updated_at) && Date.parse(String(item.updated_at)) > metaUpdated) {
      warn('item.updated_at is later than meta.updated_at', id);
    }
  }

  if (wipLimit !== null) {
    const inProgress = items.filter((i) => i.status === 'in-progress').map((i) => String(i.id));
    if (inProgress.length > wipLimit) {
      error(`${inProgress.length} items in progress (${inProgress.join(', ')}) exceed wip_limit ${wipLimit}`);
    }
  }

  return issues;
}

/** Report for the CLI */
export function formatBacklogIssues(path: string, issues: BacklogIssue[]): string {
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  if (issues.length === 0) {
    return `✅ ${path} follows the backlog contract (§2.3.1)\n`;
  }
  let text = `${errors.length > 0 ? '❌' : '⚠️ '} ${path}: ${errors.length} error(s), ${warnings.length} warning(s)\n`;
  for (const issue of [...errors, ...warnings]) {
    text += `  ${issue.severity === 'error' ? 'error  ' : 'warning'} ${issue.item ? `${issue.item}: ` : ''}${issue.message}\n`;
  }
  return text;
}
