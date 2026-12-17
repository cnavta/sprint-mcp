#!/usr/bin/env node
/**
 * npm run backlog:check [-- <sprint-id | path/to/backlog.yaml>] (BL-011)
 *
 * Without an argument, checks the backlog of the sprint whose worktree
 * contains the current directory (Rule S3a). Cross-sprint dependencies
 * (sprint-<n>-<hash>:BL-<n>) are looked up in the other sprint's worktree,
 * then in the main checkout (planning/<id>/, planning/active/<id>/,
 * planning/archive/<year>/<id>/). Exits 1 when there are errors.
 */

import { existsSync, readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';
import { parse as parseYaml } from 'yaml';
import { getProjectRoot } from '../common/project-config.js';
import { checkBacklog, formatBacklogIssues, type CrossSprintResolver } from './backlog-check.js';

const SPRINT_ID = /^sprint-\d+-[a-z0-9]+$/;

/** Places a sprint's backlog can be, most current first */
export function backlogCandidates(root: string, sprintId: string): string[] {
  const paths = [
    join(root, '.worktrees', sprintId, 'planning', sprintId, 'backlog.yaml'),
    join(root, 'planning', sprintId, 'backlog.yaml'),
    join(root, 'planning', 'active', sprintId, 'backlog.yaml'),
  ];
  const archive = join(root, 'planning', 'archive');
  if (existsSync(archive)) {
    for (const year of readdirSync(archive)) {
      paths.push(join(archive, year, sprintId, 'backlog.yaml'));
    }
  }
  return paths;
}

function findBacklog(root: string, sprintId: string): string | null {
  return backlogCandidates(root, sprintId).find((p) => existsSync(p)) ?? null;
}

const root = getProjectRoot();
const arg = process.argv[2];
let path: string | null;
if (arg && SPRINT_ID.test(arg)) {
  path = findBacklog(root, arg);
} else if (arg) {
  path = resolve(arg);
} else {
  const inferred = process.cwd().match(/\.worktrees\/(sprint-\d+-[a-z0-9]+)/)?.[1];
  if (!inferred) {
    console.error('❌ Pass a sprint ID or a backlog.yaml path, or run this inside a sprint worktree.');
    process.exit(2);
  }
  const own = join(process.cwd().slice(0, process.cwd().indexOf(inferred) + inferred.length), 'planning', inferred, 'backlog.yaml');
  path = existsSync(own) ? own : findBacklog(root, inferred);
}

if (!path || !existsSync(path)) {
  console.error(`❌ Backlog not found${arg ? ` for ${arg}` : ''}.`);
  process.exit(2);
}

const resolveCrossSprint: CrossSprintResolver = (sprintId, itemId) => {
  const other = findBacklog(root, sprintId);
  if (!other) return 'no-backlog';
  try {
    const doc = parseYaml(readFileSync(other, 'utf-8')) as { items?: Array<{ id?: string; status?: string }> };
    const item = doc.items?.find((i) => i.id === itemId);
    return item ? { status: String(item.status) } : null;
  } catch {
    return 'no-backlog';
  }
};

let doc: unknown;
try {
  doc = parseYaml(readFileSync(path, 'utf-8'));
} catch (error) {
  console.error(`❌ ${path} is not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
const issues = checkBacklog(doc, resolveCrossSprint);
process.stdout.write(formatBacklogIssues(path, issues));
process.exit(issues.some((i) => i.severity === 'error') ? 1 : 0);
