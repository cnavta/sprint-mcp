/**
 * Sprint Configuration Loader
 *
 * Loads `planning/sprint-config.yaml` from the main checkout and applies
 * defaults. Invalid values never block sprint operations: they fall back to
 * the default with a warning.
 *
 * @module common/sprint-config
 */

import { join } from 'path';
import { parse as parseYaml } from 'yaml';
import { logger } from './logger.js';
import { fileExists, readFile } from './file-utils.js';
import { getPlanningDir } from './project-config.js';
import type { SprintConfig } from '../types/sprint-config.js';

/** Config file name inside planning/ */
export const SPRINT_CONFIG_FILE = 'sprint-config.yaml';

/** Default concurrency limit (human decision, sprint-25-96y05s REQ-003) */
export const DEFAULT_MAX_ACTIVE_SPRINTS = 3;

/**
 * Path to the sprint configuration file
 */
export function getSprintConfigPath(): string {
  return join(getPlanningDir(), SPRINT_CONFIG_FILE);
}

/**
 * Load sprint configuration with defaults applied
 *
 * @returns Resolved configuration (never throws for missing/invalid config)
 */
export async function loadSprintConfig(): Promise<SprintConfig> {
  const config: SprintConfig = {
    concurrency: { maxActiveSprints: DEFAULT_MAX_ACTIVE_SPRINTS },
  };

  const configPath = getSprintConfigPath();
  if (!(await fileExists(configPath))) {
    logger.debug(`No ${SPRINT_CONFIG_FILE}; using defaults`);
    return config;
  }

  let raw: unknown;
  try {
    raw = parseYaml(await readFile(configPath));
  } catch (error) {
    logger.warn(`Failed to parse ${configPath}; using defaults`, error);
    return config;
  }

  const value = (raw as { concurrency?: { maxActiveSprints?: unknown } } | null)?.concurrency
    ?.maxActiveSprints;
  if (value === undefined || value === null) {
    return config;
  }

  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) {
    config.concurrency.maxActiveSprints = value;
  } else {
    logger.warn(
      `Invalid concurrency.maxActiveSprints in ${configPath} (${JSON.stringify(value)}); ` +
        `must be an integer >= 1. Using default ${DEFAULT_MAX_ACTIVE_SPRINTS}.`
    );
  }

  return config;
}

/**
 * Raw `backlog:` section of sprint-config.yaml (sprint-28-cv773z BL-001)
 *
 * Returned unvalidated: the backlog tool resolves and validates it with
 * resolveBacklogConfig() and reports problems by key path. A missing file or
 * section gives undefined (defaults apply).
 *
 * @throws Error when the file exists but is not valid YAML
 */
export async function loadBacklogConfigSection(): Promise<unknown> {
  const configPath = getSprintConfigPath();
  if (!(await fileExists(configPath))) return undefined;
  let raw: unknown;
  try {
    raw = parseYaml(await readFile(configPath));
  } catch (error) {
    throw new Error(`${configPath} is not valid YAML: ${error instanceof Error ? error.message : String(error)}`);
  }
  return (raw as { backlog?: unknown } | null)?.backlog;
}
