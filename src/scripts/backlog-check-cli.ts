#!/usr/bin/env node
/**
 * npm run backlog:check [-- <sprint-id | path/to/backlog.yaml>]
 * (sprint-27-iicxrj BL-011; on the configurable backlog tool since sprint-28-cv773z BL-007)
 *
 * Without an argument, checks the backlog of the sprint whose worktree
 * contains the current directory (Rule S3a). Cross-sprint dependencies
 * (sprint-<n>-<hash>:<item>) are looked up in the other sprint's worktree,
 * then in the main checkout. Uses the `backlog:` section of
 * planning/sprint-config.yaml. Exits 1 on errors, 2 when no backlog is found.
 *
 * Same as `npm run backlog -- check`.
 */

import { existsSync } from 'fs';
import { getProjectRoot } from '../common/project-config.js';
import { loadBacklogConfigSection } from '../common/sprint-config.js';
import { loadBacklog } from '../backlog/document.js';
import { checkLoadedBacklog } from '../backlog/check.js';
import { makeCrossSprintLookup, resolveBacklogPath, SPRINT_ID } from '../backlog/resolve.js';

export { backlogCandidates } from '../backlog/resolve.js';

async function main(): Promise<number> {
  const root = getProjectRoot();
  const arg = process.argv[2];
  let path: string;
  try {
    path = resolveBacklogPath(arg ? (SPRINT_ID.test(arg) ? { sprintId: arg } : { path: arg }) : {}, root).path;
  } catch (error) {
    console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }
  if (!existsSync(path)) {
    console.error(`❌ Backlog not found${arg ? ` for ${arg}` : ''} (${path}).`);
    return 2;
  }
  try {
    const section = await loadBacklogConfigSection();
    const lb = await loadBacklog(path, { section });
    const result = checkLoadedBacklog(lb, makeCrossSprintLookup(root, section));
    process.stdout.write(result.output);
    return result.issues.some((i) => i.severity === 'error') ? 1 : 0;
  } catch (error) {
    console.error(`❌ ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

main().then((code) => process.exit(code));
