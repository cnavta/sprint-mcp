# Deliverable Verification – sprint-28-cv773z

Sprint: Backlog Management Tooling. Branch `feature/sprint-28-cv773z-backlog-management-tooling`, created from `origin/main` 022eb50 (Sprint 27). `origin/main` had not moved at handoff (fetched; 0 commits behind), so no rebase was needed.

Validation: `planning/sprint-28-cv773z/validate_deliverable.sh` passes. It covers:
- npm ci, build, and 778 passed / 1 skipped tests in 56 suites;
- compress:check;
- this backlog's check;
- unchanged `backlog:check` results for sprints 26 and 27;
- a CLI run in a temp directory (refusal writes nothing, comments kept), plus a parse error reported with its location;
- MCP registration, docs and hot-file checks.

Tests went from 667 at sprint start to 778. The skipped test is the optional local corpus test (`BACKLOG_CORPUS`).

## Completed

- [x] **BL-001 Backlog config** — roles, defaults = §2.3.1, `backlog:` section and profiles, validation with key paths. Evidence: a751904; config.test.ts (15), sprint-config.test.ts (+2).
- [x] **BL-002 Comment-preserving document layer** — splice editor, re-parse check, atomic save, concurrent-change refusal, parse diagnostics with line/column/cause. Evidence: 21894ab; document.test.ts (27).
- [x] **BL-003 Round-trip fixtures and corpus** — 16 fixture tests. Read-only corpus run over both repositories (242 files): 782 edits, 0 failures. Unparseable files were refused. Evidence: 8884118.
- [x] **BL-004 Rules** — 14 configurable rules, including cross-sprint dependencies and cycles. Evidence: 5e0ff6c; rules.test.ts (12).
- [x] **BL-005 Write operations** — init, add, set, move, evidence, approve, sprint-status with automatic timestamps and history; force recorded. Evidence: ae58572; operations.test.ts (14), including a full life cycle that passes §2.3.1 and a legacy profile.
- [x] **BL-006 Read operations** — show (as written), list, next (with reasons), summary (Markdown). Evidence: f595747; queries.test.ts (6).
- [x] **BL-007 backlog:check on the library** — byte-identical output before/after for sprints 26, 27 and a broken copy (40 errors); configured rules for other layouts. Evidence: cc3566b; check.test.ts (4); existing backlog-check tests unchanged.
- [x] **BL-008 CLI** — `npm run backlog -- <op>` with `--profile`, `--force`, `--json`. Evidence: 824f668; backlog-cli.test.ts (5). From BL-008 on, this sprint's backlog was changed only with the CLI.
- [x] **BL-009 MCP tools** — `backlog-read`, `backlog-write`. Evidence: 5cbcf49; backlog-tools.test.ts (3).
- [x] **BL-010 start-sprint skeleton** — non-fatal; reported in the result. Evidence: ecf5965; start-sprint.test.ts (+2).
- [x] **BL-011 Status sync and handoff warning (D4)** — `sprint.status` kept in step; open items listed at verifying/published/complete; never blocks. Evidence: 67a314b; update-sprint-status (+4), complete-sprint (+1) tests.
- [x] **BL-012 Docs** — `documentation/reference/backlog-tooling.md` (with the tasks-style profile, tried read-write on a scratch copy of a BitBrat backlog), architecture.yaml, CLAUDE.md, README. Evidence: cb5284c.
- [x] **BL-013 Protocol paragraph and recompression (D6)** — §2.3.1 "Backlog tooling"; `compress:all` validation PASS 53/53, 33.4% reduction; key used only from the human's shell. Evidence: 44e68fc.
- [x] **BL-014 Changelog and quickstart** — `changelog.d/sprint-28-cv773z.md`, `next-sprints-quickstart.md`. Evidence: 8928870.
- [x] **BL-015 Validation and handoff** — validate_deliverable.sh, this report, retro, key learnings; branch pushed (manifest `publication`, request log).

## Acceptance criteria (plan)

| # | Criterion | Result |
|---|---|---|
| 1 | Operations on a §2.3.1 backlog; result passes `backlog:check` | Pass (operations.test life cycle; validation CLI run) |
| 2 | Profile: same operations, roles that are off never written | Pass (operations.test legacy profile; scratch BitBrat trial) |
| 3 | No-op save byte-identical; comments survive | Pass (round-trip.test; validation step) |
| 4 | Unparseable files refused with location and cause, nothing written | Pass (document.test; validation step) |
| 5 | Rules match §2.3.1; errors refuse; force recorded | Pass (rules.test, operations.test) |
| 6 | `next` and `summary` answer without reading the file | Pass (queries.test) |
| 7 | CLI and MCP expose all operations; `backlog:check` works | Pass |
| 8 | start-sprint skeleton; status tools warn, never block | Pass |
| 9 | Docs, protocol paragraph, recompressed AGENTS.md; compress:check | Pass |
| 10 | validate_deliverable.sh and full suite pass | Pass |

## Partial

- **Compressed protocol wording:** the compressed §2.3.1 paragraph in `AGENTS.md` keeps the rule (use the tooling; force only on human direction; hand edits only when the tool cannot) and links the reference doc. It drops two sentences of the source: start-sprint/status sync, and configuration. Validation passed 53/53; the source and `CLAUDE.md` carry both.

## Deferred or Cancelled

- Several item lists per backlog (D7), by decision; next-sprint candidate.
- BitBratPlatform adoption (D5): out of scope; the profile is documented only. BitBratPlatform was read, never changed (its pre-existing local changes predate this sprint).

## Deviations

- **Splice editing instead of the Document API rewrite (REQ-004, BL-002):** re-serializing with the `yaml` Document API reformatted 73 of 184 parseable real backlogs. Edits now replace only the changed text and are checked by re-parsing. The design's goal (preserve comments and formatting) is unchanged.
- **Jest realm issue:** `structuredClone` + `isDeepStrictEqual` fails under Jest; replaced with `cloneData`/`sameData`.
- **Profile example:** the design's draft `bitbrat-legacy` profile was revised after trying it on real data (BitBrat `tasks` backlogs use `pending`/`completed`, and `name` or `title`). The documented profile is the one that was exercised.
- **MCP target fallback:** with no path, sprint or worktree, the MCP tools use the only active sprint (as the other tools do); documented.

## Completion

- Human declared "Sprint complete" for sprint-28-cv773z on 2026-12-17 (REQ-005).
- `origin/main` unchanged at 022eb50 at completion; no rebase. The validation result (exit 0, 778 passed / 1 skipped) applies to the final code; later commits change planning documents only.
- No PR opened (not assigned, S14); the human accepted closure without one (S13). The branch is pushed for the human to merge.
- After merge: rebuild the MCP server in the main checkout (`npm ci && npm run build`) and restart so `backlog-read` / `backlog-write` load; then `regenerate-sprint-index` and `cleanup-sprint`.
