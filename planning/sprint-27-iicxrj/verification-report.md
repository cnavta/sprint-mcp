# Deliverable Verification – sprint-27-iicxrj

Sprint: Sprint Dependencies and Post-Merge Hygiene. Branch `feature/sprint-27-iicxrj-sprint-dependencies-and-post-m`, created from `origin/main` 94b3bbf (Sprint 26). `origin/main` had not moved at handoff (fetched; 0 commits behind), so no rebase was needed. Validation: `planning/sprint-27-iicxrj/validate_deliverable.sh` passes (npm ci from the committed lockfile, build, 667/667 tests in 47 suites, compress:check, backlog:check, index validation 0 errors / 0 warnings, repository checks). Tests went from 620 at sprint start to 667.

## Completed

- [x] **BL-001 Restore lost manifest fixes (D1)** — sprints 1 and 2 `completedAt`; sprint 18 `complete` (normal, 2026-08-11); sprint 21 `completionMode`. Evidence: 9db469d; validation step "Lost manifest fixes restored". Evidence corrected during BL-018 (see Deviations).
- [x] **BL-002 complete-sprint next steps** — merge → `regenerate-sprint-index` → `cleanup-sprint` → optional `archive-sprint`; no `git worktree remove`. Evidence: 0c67cae; complete-sprint.test.ts.
- [x] **BL-003 Lockfile and npm ci (D3)** — `package-lock.json` committed; CI uses `npm ci` with npm cache. Evidence: e28b893, 6dde868; fresh clone: `npm ci` exit 0, clean tree, 622/622 tests.
- [x] **BL-004 Changelog (D2)** — sprint 26 fragment composed into `CHANGELOG.md`; `changelog.d/sprint-27-iicxrj.md` lists all sprint 27 changes. Evidence: eaf5950, 13976e0.
- [x] **BL-005 Archive commit (D4)** — `archive-sprint` / `auto-archive-sprints` `commit: true` commit only the moved paths and knowledge base; never push; refuse with staged changes. Evidence: bbdf5d4; archive-commit.test.ts (4).
- [x] **BL-006 Manifest dependency fields** — `dependsOn`, `baseSprint`, `baseBranch`; index copies them; six validation warnings. Evidence: 98880c7; sprint-dependencies-validation.test.ts (9).
- [x] **BL-007 Dependency state** — `src/common/sprint-dependencies.ts` (merged / complete-not-merged / active / cancelled / unknown; stack status and rebase command). Evidence: a6de563; sprint-dependencies.test.ts (4).
- [x] **BL-008 start-sprint dependsOn and stacking (D6)** — `stackOn` refused without `stackApproved` and for complete, cancelled, merged or branchless targets. Evidence: 8d32e2c; stacked-sprints.test.ts.
- [x] **BL-009 Status shows dependencies** — dependency report, "Behind base", `git rebase --onto` command after the base merges. Evidence: 5a90f74; stacked-sprints.test.ts; read-only run on the real repository.
- [x] **BL-010 Handoff gate** — `update-sprint-status` (verifying, published, complete) and `complete-sprint` normal mode refuse unmet dependencies; forced completion lists them. Evidence: 1913b95; stacked-sprints.test.ts (9 total).
- [x] **BL-011 backlog:check** — `npm run backlog:check`, including cross-sprint item dependencies. Evidence: 2f03595; backlog-check.test.ts (6); passes on sprints 26 and 27.
- [x] **BL-012 Overlap acknowledgement (D5)** — `planning → in-progress` refused until the plan's Concurrent Sprints section names each overlapping sprint and shared hot file. Evidence: fc9d897; overlap-acknowledgement unit (5) and integration (3) tests.
- [x] **BL-013 Protocol text** — AGENTS-uncompressed.md (new "Sprint Dependencies and Stacked Sprints" subsection and related rules), architecture.yaml, CLAUDE.md. Section numbers and rule IDs unchanged. Evidence: be9c4c8.
- [x] **BL-014 Recompress AGENTS.md (D7)** — `compress:all` PASS: 44/44 semantic, structure PASS, 33.64% reduction; key used only from the human's shell. Evidence: 632dba5.
- [x] **BL-015 Guide and quickstart** — running-sprints-in-parallel.md new §5 and updates; `next-sprints-quickstart.md`; 15/15 quoted messages found in src. Evidence: 13976e0.
- [x] **BL-016 Hook runtime values (D8 stretch)** — hooks get `SPRINT_NUMBER`, `SPRINT_SLUG`, `SPRINT_PORT_BASE`. Evidence: 884a10e; sprint-runtime.test.ts (3), hook-manager.test.ts (+1).
- [x] **BL-018 Validation and handoff** — validate_deliverable.sh, this report, retro, key learnings; branch pushed (manifest `publication`, request log).

## Partial

- None.

## Deferred or Cancelled

- [ ] **BL-017 Human tidy-up (owner: human)** — main checkout back on `main`; remove the merged worktrees of sprints 24, 25 and 26 (`check-sprint-status` reports each as safe to remove); optionally delete the branches `npm run sprint:branches` lists. Tracked in the quickstart §2–§3.
- LLM semantic validation in CI (D8): deferred by decision; listed as a next-sprint candidate.

## Deviations

- **Order changed:** BL-016 and BL-011 were done before BL-013 so the protocol text was written once. No scope change.
- **Stack base resolution:** `resolveStackBase` prefers the local branch, then `origin/<branch>`; the plan said origin first. The local branch is the other session's latest work; logged in REQ-003.
- **BL-005 acceptance refined** to include the knowledge base file in the archive commit (history recorded).
- **Defect found by validation (pre-existing):** with the project root inside `.worktrees/`, the index builder gave every merged sprint the root sprint's manifest path. Fixed in `sprint-index-manager.ts` with a regression test (e645ad3). BL-001's first check printed only warnings and missed these errors; its evidence was corrected.
- **Doc fix outside the plan:** `02-project-setup.md` advised `git worktree remove --force`; now `npm run sprint:cleanup` (cc02aca).
- **Not exercised on GitHub:** the CI change (`npm ci`) runs when a PR is opened; the same commands pass locally and in a fresh clone.

## Completion

- Human declared "Sprint complete" for sprint-27-iicxrj on 2026-12-17 (REQ-004).
- `origin/main` unchanged at 94b3bbf at completion; no rebase; validation result (exit 0, 667/667) applies to the final commit, whose later changes are planning documents only.
- No PR opened (not assigned, S14); the human accepted closure without one (S13). The branch is pushed for the human to merge.
- BL-017 (human tidy-up) remains open with the human, as listed above.
