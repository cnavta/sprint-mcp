/**
 * LLM model used by the AGENTS.md compression pipeline (extract, compress,
 * validate). Defined once so a model retirement is a one-line change.
 *
 * claude-sonnet-4-5-20250929 was retired on 2026-11-30; replaced with the
 * current Sonnet model (sprint-25-96y05s, BL-018).
 */
export const COMPRESSION_MODEL_ID = 'claude-sonnet-5-5';

/** Human-readable name for console output */
export const COMPRESSION_MODEL_NAME = 'Claude Sonnet 5.5';
