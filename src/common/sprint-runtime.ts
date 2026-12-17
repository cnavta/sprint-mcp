/**
 * Per-sprint runtime values for hooks (R9, sprint-27-iicxrj BL-016)
 *
 * Concurrent sprints that start local services must not collide on ports,
 * container names, or database names. Hooks receive values derived from the
 * sprint ID so each sprint can pick its own:
 *
 * - SPRINT_NUMBER: the sprint number (27 for sprint-27-iicxrj)
 * - SPRINT_SLUG: the sprint ID with '-' replaced by '_' (sprint_27_iicxrj),
 *   safe for container, database, and schema names
 * - SPRINT_PORT_BASE: the first of 10 ports reserved for the sprint,
 *   4000 + 10 × (number mod 6000), so it stays below 64000
 */

const SPRINT_ID = /^sprint-(\d+)-([a-z0-9]+)$/;

export const PORT_BASE_START = 4000;
export const PORTS_PER_SPRINT = 10;
const PORT_CYCLE = 6000;

export interface SprintRuntimeEnv {
  SPRINT_NUMBER: string;
  SPRINT_SLUG: string;
  SPRINT_PORT_BASE: string;
}

/** Runtime values for a sprint ID, or null when the ID is not sprint-<n>-<hash> */
export function sprintRuntimeEnv(sprintId: string): SprintRuntimeEnv | null {
  const match = sprintId.match(SPRINT_ID);
  if (!match) {
    return null;
  }
  const number = parseInt(match[1], 10);
  return {
    SPRINT_NUMBER: String(number),
    SPRINT_SLUG: sprintId.replace(/-/g, '_'),
    SPRINT_PORT_BASE: String(PORT_BASE_START + PORTS_PER_SPRINT * (number % PORT_CYCLE)),
  };
}
