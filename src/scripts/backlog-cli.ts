#!/usr/bin/env node
/**
 * npm run backlog -- <operation> [arguments] (sprint-28-cv773z BL-008)
 *
 * Create, query and update a sprint backlog without editing YAML by hand.
 * Run `npm run backlog -- help` for usage. Exit codes: 0 done, 1 refused or
 * failed (nothing written), 2 usage error.
 */

import { runBacklogOperation, READ_OPERATIONS, WRITE_OPERATIONS, type BacklogOperation, type BacklogRequest } from '../backlog/run.js';

const USAGE = `Usage: npm run backlog -- <operation> [arguments] [options]

Which backlog (default: the sprint worktree you are in):
  --sprint <sprint-id>      a sprint's backlog
  --file <path>             a backlog file

Read:
  show <id>                                  one item as written
  list [--status S]… [--priority P]… [--owner O] [--text T] [--open]
  next [--limit N]                           what can start now, and why the rest can't
  summary                                    counts and open items (Markdown)
  check                                      rules / §2.3.1 contract (same as backlog:check)

Write (timestamps and history are added for you):
  init [--goal G] [--status S] [--wip N]
  add --title T [--priority P] [--acceptance A]… [--dep ID]… [--owner O]
      [--approval V] [--id ID] [--after ID] [--field name=value]…
  set <id> [--field name=value]… [--json-field name=<json>]…
           [--append name=value]… [--remove name=value]…
  move <id> <status> [--blocked-reason R] [--evidence E]…
  evidence <id> <reference>…
  approve <id>… | --all [--value V]
  sprint-status <status>

Options:
  --turn REQ-n     request-log turn for history      --reason TEXT   why
  --profile NAME   use a backlog.profiles entry       --force         override rule errors (recorded)
  --json           data as JSON (read operations)
`;

type Rec = Record<string, unknown>;

class UsageError extends Error {}

const REPEATABLE = new Set(['status', 'priority', 'acceptance', 'dep', 'evidence', 'field', 'json-field', 'append', 'remove']);
const BOOLEAN = new Set(['force', 'json', 'open', 'all', 'help']);

export function parseArgs(argv: string[]): { operation: string; positional: string[]; flags: Map<string, string[]> } {
  const [operation = 'help', ...rest] = argv;
  const positional: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i];
    if (!tok.startsWith('--')) {
      positional.push(tok);
      continue;
    }
    let name = tok.slice(2);
    let value: string | undefined;
    const eq = name.indexOf('=');
    if (eq !== -1) {
      // --flag=value (for --field=name=value only the first '=' splits)
      value = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    if (BOOLEAN.has(name)) {
      flags.set(name, ['true']);
      continue;
    }
    if (value === undefined) {
      value = rest[++i];
      if (value === undefined) throw new UsageError(`--${name} needs a value`);
    }
    if (!REPEATABLE.has(name) && flags.has(name)) throw new UsageError(`--${name} given twice`);
    flags.set(name, [...(flags.get(name) ?? []), value]);
  }
  return { operation, positional, flags };
}

function keyValues(list: string[] | undefined, json = false): Record<string, unknown[]> {
  const out: Record<string, unknown[]> = {};
  for (const kv of list ?? []) {
    const eq = kv.indexOf('=');
    if (eq <= 0) throw new UsageError(`Expected name=value, got ${kv}`);
    const key = kv.slice(0, eq);
    let value: unknown = kv.slice(eq + 1);
    if (json) {
      try {
        value = JSON.parse(value as string);
      } catch {
        throw new UsageError(`--json-field ${key}: not valid JSON`);
      }
    }
    out[key] = [...(out[key] ?? []), value];
  }
  return out;
}

const single = (m: Record<string, unknown[]>): Rec => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v[v.length - 1]]));

/** Turn command-line arguments into a request */
export function buildRequest(argv: string[], cwd: string): BacklogRequest | 'help' {
  const { operation, positional, flags } = parseArgs(argv);
  if (operation === 'help' || flags.has('help')) return 'help';
  if (![...READ_OPERATIONS, ...WRITE_OPERATIONS].includes(operation as never)) throw new UsageError(`Unknown operation ${operation}`);
  const f = (name: string) => flags.get(name)?.[flags.get(name)!.length - 1];
  const all = (name: string) => flags.get(name);
  const args: Rec = { turn: f('turn'), reason: f('reason') };
  const pos = (i: number, what: string) => {
    if (positional[i] === undefined) throw new UsageError(`${operation} needs ${what}`);
    return positional[i];
  };

  switch (operation as BacklogOperation) {
    case 'show':
      args.id = pos(0, 'an item id');
      break;
    case 'list':
      Object.assign(args, { status: all('status'), priority: all('priority'), owner: f('owner'), text: f('text'), open: flags.has('open') });
      break;
    case 'next':
      args.limit = f('limit');
      break;
    case 'init':
      Object.assign(args, { goal: f('goal'), status: f('status'), wipLimit: f('wip') });
      break;
    case 'add':
      Object.assign(args, {
        title: f('title') ?? positional[0],
        priority: f('priority'),
        acceptance: all('acceptance'),
        dependencies: all('dep'),
        owner: f('owner'),
        approval: f('approval'),
        id: f('id'),
        after: f('after'),
        fields: { ...single(keyValues(all('field'))), ...single(keyValues(all('json-field'), true)) },
      });
      break;
    case 'set':
      Object.assign(args, {
        id: pos(0, 'an item id'),
        fields: { ...single(keyValues(all('field'))), ...single(keyValues(all('json-field'), true)) },
        append: keyValues(all('append')),
        remove: keyValues(all('remove')),
      });
      break;
    case 'move':
      Object.assign(args, { id: pos(0, 'an item id'), to: pos(1, 'a status'), blockedReason: f('blocked-reason'), evidence: all('evidence') });
      break;
    case 'evidence':
      Object.assign(args, { id: pos(0, 'an item id'), evidence: [...positional.slice(1), ...(all('evidence') ?? [])] });
      break;
    case 'approve':
      Object.assign(args, { ids: positional, all: flags.has('all'), value: f('value') });
      break;
    case 'sprint-status':
      args.status = pos(0, 'a status');
      break;
    default:
      break;
  }
  return {
    operation: operation as BacklogOperation,
    sprintId: f('sprint'),
    path: f('file'),
    cwd,
    profile: f('profile'),
    force: flags.has('force'),
    json: flags.has('json'),
    args,
  };
}

async function main(): Promise<number> {
  let req: BacklogRequest | 'help';
  try {
    req = buildRequest(process.argv.slice(2), process.cwd());
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`❌ ${error.message}\n\n${USAGE}`);
      return 2;
    }
    throw error;
  }
  if (req === 'help') {
    process.stdout.write(USAGE);
    return 0;
  }
  const res = await runBacklogOperation(req);
  const out = res.output.endsWith('\n') ? res.output : res.output + '\n';
  if (res.ok) process.stdout.write(out);
  else process.stderr.write(out);
  return res.ok ? 0 : 1;
}

// Run only when executed directly (tests import buildRequest)
if (process.argv[1] && /backlog-cli\.(js|ts)$/.test(process.argv[1])) {
  main().then((code) => process.exit(code));
}
