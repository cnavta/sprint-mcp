/**
 * Backlog tooling configuration (sprint-28-cv773z BL-001)
 *
 * The backlog tool assumes only that a backlog is a YAML mapping holding a
 * list of mappings ("items"), each with a unique identifier. Everything else
 * is a *role* (status, priority, dependencies, history, …) that the config
 * maps to a field name, or turns off with `null`. Fields that are not roles
 * are never interpreted and always preserved.
 *
 * Resolution order (later wins):
 *   1. DEFAULT_BACKLOG_CONFIG: the Protocol §2.3.1 contract
 *   2. the `backlog:` section of planning/sprint-config.yaml
 *   3. a named profile, `backlog.profiles.<name>`, selected by the backlog's
 *      `meta.profile` (or the caller's `profile` option)
 *
 * Objects (`fields`, `id`, `rules`, `statusAliases`) merge key by key; lists
 * and the `history.entry` and `newItem` templates replace the earlier value.
 */

/** Item roles the tool understands */
export const ROLES = [
  'id',
  'title',
  'status',
  'priority',
  'dependencies',
  'approval',
  'owner',
  'blockedReason',
  'acceptance',
  'evidence',
  'updatedAt',
  'history',
] as const;
export type Role = (typeof ROLES)[number];

/** Role -> field name; null turns the role off. `id` is always on. */
export type RoleFields = { id: string } & { [R in Exclude<Role, 'id'>]: string | null };

export type RuleSeverity = 'error' | 'warn' | 'off';

/** Rules and their meaning (see documentation/reference/backlog-tooling.md) */
export const RULES = [
  'transitionRequiresReason',
  'transitionRequiresTurn',
  'startRequiresApproval',
  'startRequiresDependenciesDone',
  'startRespectsWipLimit',
  'blockRequiresReason',
  'doneRequiresEvidence',
  'reopenClosedItem',
  'addRequiresAcceptance',
  'unknownStatus',
  'unknownPriority',
  'unknownDependency',
  'dependencyCycle',
  'duplicateId',
] as const;
export type RuleName = (typeof RULES)[number];

export interface BacklogConfig {
  /** File name inside planning/<sprint-id>/ */
  file: string;
  /** Candidate dotted paths to the item list; the first present wins (new backlogs use the first) */
  itemsPath: string[];
  /** Dotted path to the backlog-level metadata mapping; null = none */
  metaPath: string | null;
  /** Field in the metadata mapping that holds the last-change timestamp; null = none */
  metaUpdatedAt: string | null;
  /** Dotted path to the sprint mapping inside the backlog; null = none */
  sprintPath: string | null;
  /** Fields of the sprint mapping */
  sprintFields: { id: string | null; goal: string | null; status: string | null; wipLimit: string | null };
  fields: RoleFields;
  /** Generated item IDs: prefix + zero-padded number */
  id: { prefix: string; width: number };
  /** Allowed statuses; null = any value (no status checks) */
  statuses: string[] | null;
  initialStatus: string;
  /** Statuses that count as started work (start rules, WIP limit) */
  activeStatuses: string[];
  /** Statuses that mean blocked (block rules) */
  blockedStatuses: string[];
  /** Statuses that satisfy a dependency */
  doneStatuses: string[];
  /** Statuses that end an item's life (done, deferred, cancelled) */
  closedStatuses: string[];
  /** Read-only mapping of variant spellings to canonical statuses */
  statusAliases: Record<string, string>;
  /** Allowed priorities, highest first; null = any value, file order */
  priorities: string[] | null;
  /** Approval values that allow work to start */
  approvedValues: string[];
  /** Value `approve` sets, and the pending value it replaces */
  approval: { approved: string; pending: string };
  /** Template for one history entry. String values may use $now, $from, $to, $reason, $turn. */
  history: { entry: Record<string, unknown> };
  /** Fields added to every new item (after id, title, priority, status) */
  newItem: Record<string, unknown>;
  /** Roles whose change is a material revision (history entry even without a status change) */
  revisionRoles: Role[];
  rules: Record<RuleName, RuleSeverity>;
  /**
   * Also run the strict §2.3.1 contract check (`npm run backlog:check`).
   * Defaults to true only when the item layout is the default one.
   */
  strictContract: boolean;
  /** Name of the profile in effect, if any */
  profile: string | null;
}

export const DEFAULT_BACKLOG_CONFIG: BacklogConfig = {
  file: 'backlog.yaml',
  itemsPath: ['items'],
  metaPath: 'meta',
  metaUpdatedAt: 'updated_at',
  sprintPath: 'sprint',
  sprintFields: { id: 'id', goal: 'goal', status: 'status', wipLimit: 'wip_limit' },
  fields: {
    id: 'id',
    title: 'title',
    status: 'status',
    priority: 'priority',
    dependencies: 'dependencies',
    approval: 'approval',
    owner: 'owner',
    blockedReason: 'blocked_reason',
    acceptance: 'acceptance',
    evidence: 'evidence',
    updatedAt: 'updated_at',
    history: 'history',
  },
  id: { prefix: 'BL-', width: 3 },
  statuses: ['todo', 'in-progress', 'blocked', 'done', 'deferred', 'cancelled'],
  initialStatus: 'todo',
  activeStatuses: ['in-progress'],
  blockedStatuses: ['blocked'],
  doneStatuses: ['done'],
  closedStatuses: ['done', 'deferred', 'cancelled'],
  statusAliases: {},
  priorities: ['P0', 'P1', 'P2', 'P3'],
  approvedValues: ['approved', 'not-required'],
  approval: { approved: 'approved', pending: 'pending' },
  history: { entry: { at: '$now', from: '$from', to: '$to', reason: '$reason', turn_id: '$turn' } },
  newItem: {
    approval: 'pending',
    owner: 'llm',
    dependencies: [],
    blocked_reason: null,
    acceptance: [],
    evidence: [],
  },
  revisionRoles: ['title', 'priority', 'owner', 'dependencies', 'acceptance'],
  rules: {
    transitionRequiresReason: 'error',
    transitionRequiresTurn: 'warn',
    startRequiresApproval: 'error',
    startRequiresDependenciesDone: 'error',
    startRespectsWipLimit: 'error',
    blockRequiresReason: 'error',
    doneRequiresEvidence: 'warn',
    reopenClosedItem: 'warn',
    addRequiresAcceptance: 'warn',
    unknownStatus: 'error',
    unknownPriority: 'warn',
    unknownDependency: 'error',
    dependencyCycle: 'error',
    duplicateId: 'error',
  },
  strictContract: true,
  profile: null,
};

/** A configuration problem, naming the key path */
export class BacklogConfigError extends Error {
  constructor(public readonly keyPath: string, message: string) {
    super(`Invalid backlog config at ${keyPath}: ${message}`);
    this.name = 'BacklogConfigError';
  }
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Keys that change the item layout; overriding any of them turns strictContract off unless set explicitly */
const LAYOUT_KEYS = ['itemsPath', 'fields', 'statuses', 'priorities', 'metaPath', 'sprintPath', 'history'];

function expectString(path: string, v: unknown, nullable = false): string | null {
  if (v === null && nullable) return null;
  if (typeof v === 'string' && v.trim() !== '') return v;
  throw new BacklogConfigError(path, `expected ${nullable ? 'a field name or null' : 'a non-empty string'}, got ${JSON.stringify(v)}`);
}

function expectStringList(path: string, v: unknown, nullable = false): string[] | null {
  if (v === null && nullable) return null;
  if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string' && x !== '')) return v as string[];
  throw new BacklogConfigError(path, `expected a non-empty list of strings${nullable ? ' or null' : ''}, got ${JSON.stringify(v)}`);
}

/** Apply one override layer onto a resolved config, validating every key */
function applyLayer(base: BacklogConfig, layer: Rec, where: string): BacklogConfig {
  const out: BacklogConfig = structuredClone(base);
  for (const [key, value] of Object.entries(layer)) {
    const path = `${where}.${key}`;
    switch (key) {
      case 'profiles':
        break; // handled by resolveBacklogConfig
      case 'file':
        out.file = expectString(path, value)!;
        break;
      case 'itemsPath':
        out.itemsPath = typeof value === 'string' ? [expectString(path, value)!] : expectStringList(path, value)!;
        break;
      case 'metaPath':
      case 'metaUpdatedAt':
      case 'sprintPath':
        out[key] = expectString(path, value, true);
        break;
      case 'sprintFields': {
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping');
        for (const [k, v] of Object.entries(value)) {
          if (!(k in out.sprintFields)) throw new BacklogConfigError(`${path}.${k}`, `unknown sprint field; use one of ${Object.keys(out.sprintFields).join(', ')}`);
          out.sprintFields[k as keyof BacklogConfig['sprintFields']] = expectString(`${path}.${k}`, v, true);
        }
        break;
      }
      case 'fields': {
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping of role to field name');
        for (const [role, field] of Object.entries(value)) {
          if (!(ROLES as readonly string[]).includes(role)) {
            throw new BacklogConfigError(`${path}.${role}`, `unknown role; use one of ${ROLES.join(', ')}`);
          }
          if (role === 'id') out.fields.id = expectString(`${path}.id`, field)!;
          else (out.fields as Record<string, string | null>)[role] = expectString(`${path}.${role}`, field, true);
        }
        break;
      }
      case 'id': {
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping with prefix and width');
        if ('prefix' in value) {
          if (typeof value.prefix !== 'string') throw new BacklogConfigError(`${path}.prefix`, 'expected a string');
          out.id.prefix = value.prefix;
        }
        if ('width' in value) {
          if (!Number.isInteger(value.width) || (value.width as number) < 1) throw new BacklogConfigError(`${path}.width`, 'expected an integer >= 1');
          out.id.width = value.width as number;
        }
        for (const k of Object.keys(value)) if (k !== 'prefix' && k !== 'width') throw new BacklogConfigError(`${path}.${k}`, 'unknown key; use prefix or width');
        break;
      }
      case 'statuses':
      case 'priorities':
        out[key] = expectStringList(path, value, true);
        break;
      case 'activeStatuses':
      case 'blockedStatuses':
      case 'doneStatuses':
      case 'closedStatuses':
      case 'approvedValues':
        out[key] = expectStringList(path, value)!;
        break;
      case 'initialStatus':
        out.initialStatus = expectString(path, value)!;
        break;
      case 'statusAliases': {
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping of variant to status');
        for (const [k, v] of Object.entries(value)) out.statusAliases[k] = expectString(`${path}.${k}`, v)!;
        break;
      }
      case 'approval': {
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping with approved and pending');
        if ('approved' in value) out.approval.approved = expectString(`${path}.approved`, value.approved)!;
        if ('pending' in value) out.approval.pending = expectString(`${path}.pending`, value.pending)!;
        break;
      }
      case 'history': {
        if (!isRec(value) || !isRec(value.entry)) throw new BacklogConfigError(path, 'expected a mapping with an entry template');
        out.history = { entry: structuredClone(value.entry) };
        break;
      }
      case 'newItem':
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping of field to default value');
        out.newItem = structuredClone(value);
        break;
      case 'revisionRoles': {
        const list = expectStringList(path, value)!;
        for (const r of list) if (!(ROLES as readonly string[]).includes(r)) throw new BacklogConfigError(path, `unknown role ${r}`);
        out.revisionRoles = list as Role[];
        break;
      }
      case 'rules': {
        if (!isRec(value)) throw new BacklogConfigError(path, 'expected a mapping of rule to error | warn | off');
        for (const [rule, sev] of Object.entries(value)) {
          if (!(RULES as readonly string[]).includes(rule)) throw new BacklogConfigError(`${path}.${rule}`, `unknown rule; use one of ${RULES.join(', ')}`);
          if (sev !== 'error' && sev !== 'warn' && sev !== 'off') throw new BacklogConfigError(`${path}.${rule}`, `expected error, warn or off, got ${JSON.stringify(sev)}`);
          out.rules[rule as RuleName] = sev;
        }
        break;
      }
      case 'strictContract':
        if (typeof value !== 'boolean') throw new BacklogConfigError(path, 'expected true or false');
        out.strictContract = value;
        break;
      default:
        throw new BacklogConfigError(path, 'unknown key');
    }
  }
  if (!('strictContract' in layer) && LAYOUT_KEYS.some((k) => k in layer)) out.strictContract = false;
  return out;
}

/** Final consistency checks */
function checkConsistency(c: BacklogConfig, where: string): void {
  if (c.statuses) {
    const all = new Set(c.statuses);
    const check = (key: string, list: string[]) => {
      for (const s of list) if (!all.has(s)) throw new BacklogConfigError(`${where}.${key}`, `${s} is not one of statuses (${c.statuses!.join(', ')})`);
    };
    check('initialStatus', [c.initialStatus]);
    check('activeStatuses', c.activeStatuses);
    check('blockedStatuses', c.blockedStatuses);
    check('doneStatuses', c.doneStatuses);
    check('closedStatuses', c.closedStatuses);
    for (const [variant, canonical] of Object.entries(c.statusAliases)) {
      if (!all.has(canonical)) throw new BacklogConfigError(`${where}.statusAliases.${variant}`, `${canonical} is not one of statuses`);
    }
  }
}

/**
 * Resolve the effective configuration
 *
 * @param section - The raw `backlog:` section of sprint-config.yaml (or undefined)
 * @param profile - Profile name to apply (from the backlog's meta.profile or the caller)
 * @throws BacklogConfigError naming the offending key
 */
export function resolveBacklogConfig(section?: unknown, profile?: string | null): BacklogConfig {
  let config = structuredClone(DEFAULT_BACKLOG_CONFIG);
  if (section !== undefined && section !== null) {
    if (!isRec(section)) throw new BacklogConfigError('backlog', 'expected a mapping');
    config = applyLayer(config, section, 'backlog');
  }
  if (profile) {
    const profiles = isRec(section) ? section.profiles : undefined;
    if (profiles !== undefined && !isRec(profiles)) throw new BacklogConfigError('backlog.profiles', 'expected a mapping of name to profile');
    const layer = isRec(profiles) ? profiles[profile] : undefined;
    if (!isRec(layer)) {
      const known = isRec(profiles) ? Object.keys(profiles) : [];
      throw new BacklogConfigError(`backlog.profiles.${profile}`, `no such profile${known.length ? ` (known: ${known.join(', ')})` : ' (none defined)'}`);
    }
    config = applyLayer(config, layer, `backlog.profiles.${profile}`);
    config.profile = profile;
  }
  checkConsistency(config, profile ? `backlog.profiles.${profile}` : 'backlog');
  return config;
}

/** Map a status through the read-only aliases */
export function canonicalStatus(config: BacklogConfig, status: unknown): string {
  const s = status === undefined || status === null ? '' : String(status);
  return config.statusAliases[s] ?? s;
}

/** Split a dotted path ("phase.tasks") into segments */
export function splitPath(path: string): string[] {
  return path.split('.').filter((s) => s !== '');
}
