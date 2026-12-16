# Deliverable Verification – sprint-25-96y05s

Completion: the human said "Sprint complete" on 2026-12-16 (REQ-008). Normal completion, no accepted exceptions.

Goal: allow up to three sprints to be active at once, each in its own worktree (Phase 1 of `concurrent-sprints-recommendation.md`).

Validation: `validate_deliverable.sh` exits 0. It builds the project, runs 31 suites and 563 tests, and performs 7 repository checks. The negative test (single-active-sprint text added to `CLAUDE.md`) exits 1.

## Completed

- [x] BL-001 – Sprint branch rebased onto main. `baseCommit` is 269164d4594df9f10b5b76754c52bd73cb6fb785. Commit 5fd9b81.
- [x] BL-002 – `getProjectRoot` maps a linked worktree to the main checkout (`src/common/project-config.ts`). There are 6 worktree tests in `project-config.test.ts`. Commit 3159ba1.
- [x] BL-003 – `sprint-index.yaml`, its backups, the `.tmp` file, and `.sprint.lock` are untracked and gitignored. The index regenerates when missing. Validation script checks this. Commit 174d01c.
- [x] BL-004 – `withRepoLock` (`src/common/repo-lock.ts`) uses O_EXCL create, is re-entrant, reclaims stale locks, and its timeout error names the holder. `repo-lock.test.ts` has 10 tests. Commit 0b376b7.
- [x] BL-005 – Index updates run under the lock. `selectAuthoritativeEntries` keeps one entry per sprint: the worktree copy while active, the merged copy once terminal. There are 6 concurrency tests. Commit a60d9f3.
- [x] BL-006 – Sprints that exist only on a branch are indexed from git with `location: branch-only` and count toward S3. `branch-only-sprints.test.ts` has 9 tests. Commit 100014f.
- [x] BL-007 – `planning/sprint-config.yaml` sets `concurrency.maxActiveSprints: 3`. The loader defaults invalid values to 3. `sprint-config.test.ts` has 9 tests. Commit 4d828e4.
- [x] BL-008, BL-009, BL-010 – `start-sprint` checks capacity and allocates the sprint number (from directories, index, and branches) under the lock. It creates the worktree from the fetched `origin/main`, or from `main`, and records `baseCommit`. Tested in `start-sprint.test.ts` and `git-utils.test.ts`. Commit 9fe8405.
- [x] BL-011 – `update-sprint-status` and `complete-sprint` find the target sprint from `sprintId`, then `cwd`, then the server cwd, then a single active sprint. Otherwise they refuse and list the candidates. `sprint-context.test.ts` has 13 tests. Commit 6f6fc50.
- [x] BL-012 – `check-sprint-status` lists every active sprint with its base commit and how far it is behind main, and reports capacity. Commit f975618.
- [x] BL-013 – Tool messages name their sprint. Single-sprint S3 text was removed. Commit 27b6006.
- [x] BL-014 – End-to-end test in `src/__tests__/integration/concurrent-sprints.test.ts`. Commit af5ebed.
- [x] BL-015 – `architecture.yaml` has the new rules and tool entries. It now parses as YAML (it was invalid before this sprint). Commit 3c217c8.
- [x] BL-016 – `AGENTS-uncompressed.md`: §2 intro, §2.1, §2.2, §2.2.1, §2.3.2, §2.4, §2.8, §2.9. Commits c036f2c and 100014f.
- [x] BL-017 – `CLAUDE.md`: S3–S6, the protocol-file rule, the start procedure, and a "Running Sprints in Parallel" section. Commit 730ae14.
- [x] BL-018 – `AGENTS.md` regenerated: 38.0% reduction. Validation passes sections, rules, and references, plus 50 of 50 semantic checks. Commits a78a613 and 24d296e.
- [x] BL-019 – `validate_deliverable.sh`. Commit 8c9450b.
- [x] BL-021 – `next-sprints-quickstart.md`: a guide for sprint 26 and later. Quoted tool names, arguments and messages were checked against the code. Commit f357d0f (REQ-007).
- [x] BL-020 – This report, `retro.md`, `key-learnings.md`, the rebase check, and the push. See the manifest and the request log.

## Partial

- None.

## Deferred or Cancelled

- [ ] Phase 2/3 recommendations R6 (`touches` overlap detection), R7 (`dependsOn`), R9 (runtime isolation), and R10 (archive and cleanup guards). These were out of scope by human decision 5 ("Phase 1"), recorded in REQ-003 and `implementation-plan.md`.

## Deviations

- BL-021 (quickstart document) was added at the human's request after the handoff (REQ-007), as a scope amendment.
- The human asked whether `maxActiveSprints` belongs in `architecture.yaml`. It stays in `planning/sprint-config.yaml`; `architecture.yaml` states the S3 rule and points to that file. No change (REQ-007).
- BL-006 was planned as deferrable P3. The human chose "Do it now" (REQ-006), and it was delivered.
- BL-018 was expanded with the human's approval of the work, recorded as a material revision in REQ-005. Running the compressor exposed five pre-existing tooling defects, all fixed:
  - The model ID had been retired, so it moved to the `claude-sonnet-5-5` constant.
  - The section check failed on headings with markdown emphasis.
  - The compressor invented reference file names.
  - It cited a deprecated example file.
  - It read its config from the main checkout instead of the worktree.
- `AGENTS.md` reduction is 38.0%, against the compressor's 60% target. The previous `AGENTS.md` was about 48%. All validation checks pass, so the lower ratio was accepted as a quality trade-off.
- `validate_deliverable.sh` uses `npm install` when there is no `package-lock.json`, because the lock file is gitignored in this repo. There is no local runtime or deployment step: sprint-mcp is an npm-distributed stdio MCP server.
- `architecture.yaml` had two invalid unquoted values (`LOG_LEVEL`, `NODE_ENV`). Both were quoted so the file parses.

## Backlog Reconciliation

- 21 of 21 items are `done`, each with acceptance evidence in `backlog.yaml` history. There are no blockers.
- Known limitation, not in the backlog: `update-sprint-status` cannot set `cancelled`, so a sprint can only be cancelled by editing its manifest. Recorded as FOLLOW-002 in `retro.md`.
- The running MCP server uses the main checkout's `dist/`. The new behavior takes effect only after merge and rebuild.
