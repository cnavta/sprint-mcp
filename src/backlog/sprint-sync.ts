/**
 * Keep a sprint's backlog in step with its status (sprint-28-cv773z BL-011, D4)
 *
 * Called by update-sprint-status (and so by complete-sprint) after the
 * manifest is written. Copies the new status into the backlog's sprint
 * mapping, and at handoff lists items that are still open. Never blocks a
 * status change: problems come back as warnings.
 */

import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { loadBacklogConfigSection } from '../common/sprint-config.js';
import { resolveBacklogConfig } from './config.js';
import { listItems, loadBacklog, saveBacklog } from './document.js';
import { setSprintStatus } from './operations.js';
import { roleValue, statusOf } from './rules.js';

/** Statuses at which open backlog items are reported */
export const HANDOFF_STATUSES = ['verifying', 'published', 'complete'];

export interface BacklogSyncResult {
  /** Backlog path, or null when the sprint has none */
  path: string | null;
  synced: boolean;
  openItems: Array<{ id: string; status: string; title: string | null }>;
  warnings: string[];
}

export async function syncBacklogWithSprintStatus(
  manifestPath: string,
  status: string,
  options: { section?: unknown } = {}
): Promise<BacklogSyncResult> {
  const result: BacklogSyncResult = { path: null, synced: false, openItems: [], warnings: [] };
  try {
    const section = options.section !== undefined ? options.section : await loadBacklogConfigSection();
    const path = join(dirname(manifestPath), resolveBacklogConfig(section).file);
    if (!existsSync(path)) return result;
    result.path = path;
    let lb = await loadBacklog(path, { section });

    if (lb.config.sprintPath && lb.config.sprintFields.status) {
      const op = setSprintStatus(lb, { status }, {});
      if (op.text !== null) {
        await saveBacklog(lb, op.text);
        result.synced = true;
        lb = await loadBacklog(path, { section });
      }
    }

    if (HANDOFF_STATUSES.includes(status)) {
      const { config } = lb;
      result.openItems = listItems(lb)
        .filter((i) => i.id !== '' && !config.closedStatuses.includes(statusOf(config, i)))
        .map((i) => ({
          id: i.id,
          status: statusOf(config, i),
          title: config.fields.title ? ((roleValue(config, i, 'title') as string | undefined) ?? null) : null,
        }));
    }
  } catch (error) {
    result.warnings.push(`Backlog not updated: ${error instanceof Error ? error.message : String(error)}`);
  }
  return result;
}

/** Markdown section for a status tool result ('' when there's nothing to say) */
export function formatBacklogSync(r: BacklogSyncResult, status: string): string {
  if (!r.path && r.warnings.length === 0) return '';
  let out = `\n**Backlog**:\n`;
  if (r.synced) out += `- sprint status set to ${status} in ${r.path}\n`;
  if (HANDOFF_STATUSES.includes(status) && r.path) {
    if (r.openItems.length === 0) out += `- ✅ No open items\n`;
    else {
      out += `- ⚠️  ${r.openItems.length} open item(s); close, defer or cancel them, or list them under Partial/Deferred in verification-report.md (not blocking):\n`;
      out += r.openItems.map((i) => `  - ${i.id} (${i.status})${i.title ? ` ${i.title}` : ''}`).join('\n') + '\n';
    }
  }
  for (const w of r.warnings) out += `- ⚠️  ${w}\n`;
  return out === `\n**Backlog**:\n` ? '' : out;
}
