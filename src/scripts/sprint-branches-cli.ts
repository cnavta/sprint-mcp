#!/usr/bin/env node
/**
 * npm run sprint:branches — read-only report of deletable sprint branches (BL-019)
 *
 * Pass --fetch to fetch origin first (updates remote-tracking refs only).
 */

import { buildSprintIndex } from '../common/sprint-index-manager.js';
import { resolveMainRef } from '../common/sprint-merge-status.js';
import { reportSprintBranches, formatBranchReport } from '../common/sprint-branch-report.js';

const main = resolveMainRef({ fetch: process.argv.includes('--fetch') });
if (!main) {
  console.error('❌ Neither origin/main nor main exists; cannot tell which sprints are merged.');
  process.exit(1);
}
const { index } = await buildSprintIndex();
process.stdout.write(formatBranchReport(reportSprintBranches(index.sprints, main.ref), main.ref));
