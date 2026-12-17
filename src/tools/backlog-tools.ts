/**
 * MCP tools backlog-read and backlog-write (sprint-28-cv773z BL-009)
 *
 * Thin wrappers over runBacklogOperation(), the same code the CLI uses. The
 * backlog is named by `path`, `sprintId`, or the caller's `cwd` inside a
 * sprint worktree; with none of these, the only active sprint is used.
 */

import { sprintIdFromPath, resolveSprintId } from '../common/sprint-context.js';
import { runBacklogOperation, READ_OPERATIONS, WRITE_OPERATIONS, type BacklogOperation, type BacklogRequest } from '../backlog/run.js';

export interface BacklogToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

type Rec = Record<string, unknown>;

const TARGET_KEYS = new Set(['operation', 'sprintId', 'cwd', 'path', 'profile', 'force', 'json']);

const COMMON_PROPERTIES = {
  sprintId: { type: 'string', description: 'Sprint whose backlog to use. Optional inside a sprint worktree (pass cwd) or when one sprint is active.' },
  cwd: { type: 'string', description: 'Your working directory (absolute); inside .worktrees/<sprint-id>/ it selects that sprint (Rule S3a).' },
  path: { type: 'string', description: 'Backlog file path instead of a sprint (absolute, or relative to cwd).' },
  profile: { type: 'string', description: 'Use backlog.profiles.<name> from planning/sprint-config.yaml instead of the backlog’s meta.profile.' },
  id: { type: 'string', description: 'Item ID (show, set, move, evidence).' },
} as const;

export const BACKLOG_READ_TOOL = {
  name: 'backlog-read',
  description:
    'Read a sprint backlog without loading the whole file. operation: show (one item, as written; id), list (filters: status[], priority[], owner, text, open), ' +
    'next (items that can start now, and why others cannot; limit), summary (counts, blocked and open items; Markdown for the verification report), ' +
    'check (§2.3.1 contract or configured rules). json: true returns data. Schema is configurable: documentation/reference/backlog-tooling.md.',
  inputSchema: {
    type: 'object',
    properties: {
      operation: { type: 'string', enum: [...READ_OPERATIONS] },
      ...COMMON_PROPERTIES,
      status: { type: 'array', items: { type: 'string' }, description: 'list: only these statuses' },
      priority: { type: 'array', items: { type: 'string' }, description: 'list: only these priorities' },
      owner: { type: 'string', description: 'list: only this owner' },
      text: { type: 'string', description: 'list: items containing this text' },
      open: { type: 'boolean', description: 'list: only items that are not closed' },
      limit: { type: 'number', description: 'next: how many startable items to show (default 5)' },
      json: { type: 'boolean', description: 'Return data as JSON' },
    },
    required: ['operation'],
  },
};

export const BACKLOG_WRITE_TOOL = {
  name: 'backlog-write',
  description:
    'Change a sprint backlog safely: the file stays valid YAML, comments and unknown fields are kept, and timestamps and history entries are added for you. ' +
    'operation: init (goal, status, wipLimit), add (title, priority, acceptance[], dependencies[], owner, approval, fields{}, after, id; or items[] of those), ' +
    'set (id; fields{}, append{field: [values]}, remove{field: [values]}), move (id, to; blockedReason, evidence[]), evidence (id, evidence[]), ' +
    'approve (ids[] or all; value), sprint-status (status). Give turn (request-log turn, e.g. REQ-004) and reason. ' +
    'Rule errors (approval, dependencies, WIP limit, …) refuse the change and write nothing; force: true overrides and records it in history.',
  inputSchema: {
    type: 'object',
    properties: {
      operation: { type: 'string', enum: [...WRITE_OPERATIONS] },
      ...COMMON_PROPERTIES,
      turn: { type: 'string', description: 'Request-log turn ID for the history entry (e.g. REQ-004)' },
      reason: { type: 'string', description: 'Why: recorded in the history entry' },
      to: { type: 'string', description: 'move: target status' },
      blockedReason: { type: 'string', description: 'move to blocked: what blocks it' },
      evidence: { type: 'array', items: { type: 'string' }, description: 'move/evidence: evidence references to add' },
      title: { type: 'string', description: 'add: item title' },
      priority: { type: 'string', description: 'add: priority' },
      acceptance: { type: 'array', items: { type: 'string' }, description: 'add: acceptance criteria' },
      dependencies: { type: 'array', items: { type: 'string' }, description: 'add: item IDs, or sprint-<id>:<item> for another sprint' },
      owner: { type: 'string', description: 'add: owner' },
      approval: { type: 'string', description: 'add: approval value' },
      after: { type: 'string', description: 'add: insert after this item (default: at the end)' },
      items: { type: 'array', items: { type: 'object' }, description: 'add: several items, each with the add fields' },
      fields: { type: 'object', description: 'add/set: field name (or role name) -> value' },
      append: { type: 'object', description: 'set: field -> list of values to append' },
      remove: { type: 'object', description: 'set: field -> list of values to remove' },
      ids: { type: 'array', items: { type: 'string' }, description: 'approve: item IDs' },
      all: { type: 'boolean', description: 'approve: every pending item' },
      value: { type: 'string', description: 'approve: approval value (default approved)' },
      status: { type: 'string', description: 'sprint-status: new status; init: sprint status' },
      goal: { type: 'string', description: 'init: sprint goal' },
      wipLimit: { type: 'number', description: 'init: WIP limit' },
      force: { type: 'boolean', description: 'Override rule errors; recorded in history' },
    },
    required: ['operation'],
  },
};

async function run(args: Rec | undefined, allowed: readonly string[], tool: string): Promise<BacklogToolResult> {
  const a = args ?? {};
  const operation = String(a.operation ?? '');
  if (!allowed.includes(operation)) {
    return { content: [{ type: 'text', text: `❌ ${tool} operation must be one of ${allowed.join(', ')}` }], isError: true };
  }
  const opArgs: Rec = {};
  for (const [k, v] of Object.entries(a)) if (!TARGET_KEYS.has(k)) opArgs[k] = v;

  const req: BacklogRequest = {
    operation: operation as BacklogOperation,
    sprintId: typeof a.sprintId === 'string' ? a.sprintId : undefined,
    cwd: typeof a.cwd === 'string' ? a.cwd : undefined,
    path: typeof a.path === 'string' ? a.path : undefined,
    profile: typeof a.profile === 'string' ? a.profile : undefined,
    force: a.force === true,
    json: a.json === true,
    args: opArgs,
  };
  // No path, sprint or sprint worktree given: use the only active sprint, as other tools do
  if (!req.path && !req.sprintId && !sprintIdFromPath(req.cwd ?? process.cwd())) {
    const resolved = await resolveSprintId({ cwd: req.cwd });
    if (!resolved.ok) {
      return { content: [{ type: 'text', text: `❌ Which backlog? ${resolved.reason}` }], isError: true };
    }
    req.sprintId = resolved.sprintId;
  }
  const res = await runBacklogOperation(req);
  return { content: [{ type: 'text', text: res.output }], isError: !res.ok };
}

export function backlogReadTool(args?: Rec): Promise<BacklogToolResult> {
  return run(args, READ_OPERATIONS, 'backlog-read');
}

export function backlogWriteTool(args?: Rec): Promise<BacklogToolResult> {
  return run(args, WRITE_OPERATIONS, 'backlog-write');
}
