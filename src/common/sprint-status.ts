/**
 * Sprint status classification shared by index, start, and status tools.
 *
 * A sprint is "active" (counts toward the S3 concurrency limit) until it
 * reaches a terminal status. Protocol §2.3 terminal statuses are `complete`
 * and `cancelled`.
 *
 * @module common/sprint-status
 */

/** Statuses after which a sprint no longer counts as active */
export const TERMINAL_STATUSES: readonly string[] = ['complete', 'cancelled'];

/**
 * Whether a sprint status is terminal (complete or cancelled)
 */
export function isTerminalStatus(status: string | undefined | null): boolean {
  return !!status && TERMINAL_STATUSES.includes(status);
}

/**
 * Whether a sprint with this status counts as active (S3)
 */
export function isActiveStatus(status: string | undefined | null): boolean {
  return !isTerminalStatus(status);
}
