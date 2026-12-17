/**
 * The optional `touches` field of a sprint manifest (BL-007)
 *
 * `touches` lists repo-relative globs for the files a sprint expects to change,
 * e.g. `src/tools/archive-*.ts` or `AGENTS-uncompressed.md`. Overlap detection
 * combines it with the sprint branch's actual diff, so a sprint can declare
 * its footprint before it has committed anything.
 *
 * The field is copied into the index as written. Readers use touchesOf(),
 * which keeps only non-empty strings, and the index validator warns when the
 * value is not a list of non-empty strings.
 */

/** True when the value is absent or a list of non-empty strings */
export function isValidTouches(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.every((v) => typeof v === 'string' && v.trim() !== ''));
}

/** The usable globs of a touches value (invalid entries dropped, trimmed) */
export function touchesOf(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
}
