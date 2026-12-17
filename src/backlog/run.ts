/**
 * One entry point for every backlog operation (sprint-28-cv773z BL-008/BL-009)
 *
 * The CLI (`npm run backlog`) and the MCP tools (`backlog-read`,
 * `backlog-write`) both call runBacklogOperation(), so they behave the same.
 * It resolves the backlog file, loads the repository config, runs the
 * operation and saves the result.
 */

import { existsSync } from 'fs';
import { mkdir } from 'fs/promises';
import { dirname } from 'path';
import { getProjectRoot } from '../common/project-config.js';
import { loadBacklogConfigSection } from '../common/sprint-config.js';
import { resolveBacklogConfig } from './config.js';
import { createBacklogFile, loadBacklog, saveBacklog } from './document.js';
import {
  addEvidence,
  addItems,
  approveItems,
  initBacklogText,
  moveItem,
  setFields,
  setSprintStatus,
  BacklogOperationError,
  type AddArgs,
  type OpContext,
  type OpResult,
} from './operations.js';
import { listQuery, nextQuery, showItem, summaryQuery } from './queries.js';
import { checkLoadedBacklog } from './check.js';
import { makeCrossSprintLookup, resolveBacklogPath, type BacklogTarget } from './resolve.js';

export const READ_OPERATIONS = ['show', 'list', 'next', 'summary', 'check'] as const;
export const WRITE_OPERATIONS = ['init', 'add', 'set', 'move', 'evidence', 'approve', 'sprint-status'] as const;
export type BacklogOperation = (typeof READ_OPERATIONS)[number] | (typeof WRITE_OPERATIONS)[number];

type Rec = Record<string, unknown>;

export interface BacklogRequest extends BacklogTarget {
  operation: BacklogOperation;
  /** Profile to use instead of the backlog's meta.profile */
  profile?: string;
  force?: boolean;
  /** Return data as JSON instead of text (read operations) */
  json?: boolean;
  /** Operation arguments (see documentation/reference/backlog-tooling.md) */
  args?: Rec;
  /** Overrides for tests */
  root?: string;
  section?: unknown;
  now?: () => string;
}

export interface BacklogResponse {
  ok: boolean;
  /** Text for people and agents */
  output: string;
  /** Plain data (read operations) */
  data?: unknown;
  path: string | null;
  written: boolean;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const strList = (v: unknown): string[] | undefined => {
  if (v === undefined || v === null) return undefined;
  const list = Array.isArray(v) ? v : [v];
  return list.map((x) => String(x)).filter((x) => x.trim() !== '');
};
const num = (v: unknown): number | undefined => (v === undefined || v === null || v === '' ? undefined : Number(v));
const rec = (v: unknown): Rec | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : undefined);

function need(value: string | undefined, name: string, operation: string): string {
  if (!value) throw new BacklogOperationError(`${operation} needs ${name}`);
  return value;
}

function toAddArgs(a: Rec): AddArgs {
  return {
    title: str(a.title),
    id: str(a.id),
    priority: str(a.priority),
    acceptance: strList(a.acceptance),
    dependencies: strList(a.dependencies),
    owner: str(a.owner),
    approval: str(a.approval),
    fields: rec(a.fields),
    after: str(a.after),
    reason: str(a.reason),
    turn: str(a.turn),
  };
}

/** Run one backlog operation */
export async function runBacklogOperation(req: BacklogRequest): Promise<BacklogResponse> {
  let path: string | null = null;
  try {
    const root = req.root ?? getProjectRoot();
    const section = req.section !== undefined ? req.section : await loadBacklogConfigSection();
    const a = req.args ?? {};
    const ctx: OpContext = { now: req.now, force: req.force, crossSprint: makeCrossSprintLookup(root, section) };
    const file = resolveBacklogConfig(section, req.profile).file;
    const resolved = resolveBacklogPath(req, root, file);
    path = resolved.path;

    if (req.operation === 'init') {
      const config = resolveBacklogConfig(section, req.profile);
      const sprintId = str(a.sprintId) ?? resolved.sprintId;
      if (!sprintId) throw new BacklogOperationError('init needs a sprint ID');
      const text = initBacklogText(config, { sprintId, goal: str(a.goal), status: str(a.status), wipLimit: num(a.wipLimit), backlogId: str(a.backlogId) }, ctx);
      if (existsSync(path)) throw new BacklogOperationError(`${path} already exists; nothing was written`);
      await mkdir(dirname(path), { recursive: true });
      await createBacklogFile(path, text);
      return { ok: true, output: `✅ Created ${path}`, path, written: true };
    }

    if (!existsSync(path)) throw new BacklogOperationError(`No backlog at ${path}; create one with init`);
    const lb = await loadBacklog(path, { section, profile: req.profile });

    // Read operations
    if ((READ_OPERATIONS as readonly string[]).includes(req.operation)) {
      let result: { output: string; data: unknown };
      switch (req.operation) {
        case 'show':
          result = showItem(lb, need(str(a.id), 'an item id', 'show'));
          break;
        case 'list':
          result = listQuery(lb, { status: strList(a.status), priority: strList(a.priority), owner: str(a.owner), text: str(a.text), open: a.open === true || a.open === 'true' });
          break;
        case 'next':
          result = nextQuery(lb, { limit: num(a.limit), crossSprint: ctx.crossSprint });
          break;
        case 'summary':
          result = summaryQuery(lb, { crossSprint: ctx.crossSprint });
          break;
        default: {
          const check = checkLoadedBacklog(lb, ctx.crossSprint);
          const ok = !check.issues.some((i) => i.severity === 'error');
          return { ok, output: req.json ? JSON.stringify({ mode: check.mode, issues: check.issues }, null, 2) : check.output, data: check.issues, path, written: false };
        }
      }
      return { ok: true, output: req.json ? JSON.stringify(result.data, null, 2) : result.output, data: result.data, path, written: false };
    }

    // Write operations
    let result: OpResult;
    switch (req.operation) {
      case 'add': {
        const items = Array.isArray(a.items) ? (a.items as unknown[]).map((x) => toAddArgs({ reason: a.reason, turn: a.turn, ...(rec(x) ?? {}) })) : [toAddArgs(a)];
        result = addItems(lb, items, ctx);
        break;
      }
      case 'set':
        result = setFields(
          lb,
          {
            id: need(str(a.id), 'an item id', 'set'),
            fields: rec(a.fields),
            append: rec(a.append) as Record<string, unknown[]> | undefined,
            remove: rec(a.remove) as Record<string, unknown[]> | undefined,
            reason: str(a.reason),
            turn: str(a.turn),
          },
          ctx
        );
        break;
      case 'move':
        result = moveItem(
          lb,
          {
            id: need(str(a.id), 'an item id', 'move'),
            to: need(str(a.to), 'a target status (to)', 'move'),
            reason: str(a.reason),
            turn: str(a.turn),
            blockedReason: str(a.blockedReason),
            evidence: strList(a.evidence),
          },
          ctx
        );
        break;
      case 'evidence':
        result = addEvidence(lb, { id: need(str(a.id), 'an item id', 'evidence'), add: strList(a.evidence) ?? [] }, ctx);
        break;
      case 'approve':
        result = approveItems(lb, { ids: strList(a.ids), all: a.all === true || a.all === 'true', value: str(a.value), reason: str(a.reason), turn: str(a.turn) }, ctx);
        break;
      case 'sprint-status':
        result = setSprintStatus(lb, { status: need(str(a.status), 'a status', 'sprint-status') }, ctx);
        break;
      default:
        throw new BacklogOperationError(`Unknown operation ${String(req.operation)}; use one of ${[...READ_OPERATIONS, ...WRITE_OPERATIONS].join(', ')}`);
    }
    if (result.refused) return { ok: false, output: result.output, path, written: false };
    if (result.text !== null) await saveBacklog(lb, result.text);
    return { ok: true, output: result.output, path, written: result.text !== null };
  } catch (error) {
    return { ok: false, output: `❌ ${error instanceof Error ? error.message : String(error)}`, path, written: false };
  }
}
