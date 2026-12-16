/**
 * Sprint Configuration Types
 *
 * Repository-level sprint behavior configured in `planning/sprint-config.yaml`
 * (main checkout). All fields are optional; defaults apply when the file or a
 * key is missing.
 *
 * Example:
 * ```yaml
 * concurrency:
 *   maxActiveSprints: 3
 * ```
 */

/**
 * Concurrency settings (Protocol rule S3)
 */
export interface SprintConcurrencyConfig {
  /**
   * Maximum number of sprints that may be active (status not complete or
   * cancelled) at the same time. Integer >= 1. Default 3.
   */
  maxActiveSprints: number;
}

/**
 * Resolved sprint configuration
 */
export interface SprintConfig {
  concurrency: SprintConcurrencyConfig;
}
