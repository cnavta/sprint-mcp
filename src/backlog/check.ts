/**
 * Checking a backlog (sprint-28-cv773z BL-007)
 *
 * With the default layout (config.strictContract), the strict §2.3.1
 * contract check from sprint-27-iicxrj runs unchanged, so its results stay
 * identical. Backlogs with another layout or profile are checked by the
 * configurable rules instead.
 */

import { checkBacklog, formatBacklogIssues, type BacklogIssue } from '../scripts/backlog-check.js';
import { listItems, type LoadedBacklog } from './document.js';
import { checkRules, ruleContext, type CrossSprintLookup } from './rules.js';

export interface CheckResult {
  issues: BacklogIssue[];
  /** Which check ran */
  mode: 'contract' | 'rules';
  output: string;
}

export function checkLoadedBacklog(lb: LoadedBacklog, lookup?: CrossSprintLookup): CheckResult {
  if (lb.config.strictContract) {
    const issues = checkBacklog(lb.data, (sprintId, itemId) => {
      if (!lookup) return 'no-backlog';
      const found = lookup(sprintId, itemId);
      return found === 'no-backlog' || found === null ? found : { status: found.done ? 'done' : found.status };
    });
    return { issues, mode: 'contract', output: formatBacklogIssues(lb.path, issues) };
  }
  const issues: BacklogIssue[] = checkRules(ruleContext(lb, listItems(lb), lookup)).map((i) => ({
    severity: i.severity,
    item: i.item,
    message: i.message,
  }));
  const label = lb.config.profile ? `profile ${lb.config.profile}` : 'the repository backlog config';
  const output =
    issues.length === 0
      ? `✅ ${lb.path} passes the backlog rules (${label})\n`
      : formatBacklogIssues(lb.path, issues).replace(/\n/, ` [${label}]\n`);
  return { issues, mode: 'rules', output };
}
