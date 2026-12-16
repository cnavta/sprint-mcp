/**
 * Path Utility Functions
 *
 * Compatibility re-exports. The single implementation of project-root
 * resolution lives in `project-config.ts` (SPRINT_ROOT → main checkout of a
 * linked worktree → process.cwd()). This module previously held a second,
 * divergent copy; it now delegates so every caller resolves the same root.
 *
 * Example Claude Desktop config.json for operating on another repository:
 * {
 *   "mcpServers": {
 *     "sprint-mcp-myproject": {
 *       "command": "node",
 *       "args": ["/path/to/sprint-mcp/dist/index.js"],
 *       "env": { "SPRINT_ROOT": "/Users/user/IdeaProjects/MyProject" }
 *     }
 *   }
 * }
 *
 * @module common/path-utils
 */

import { getWorktreePath } from './project-config.js';

export { getProjectRoot, getPlanningDir } from './project-config.js';

/**
 * Get the worktree directory path for a sprint
 *
 * @param sprintId - Sprint identifier (e.g., "sprint-16-abc123")
 * @returns Absolute path to `<project-root>/.worktrees/<sprintId>`
 */
export function getWorktreeDir(sprintId: string): string {
  return getWorktreePath(sprintId);
}
