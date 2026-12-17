# Deliverable Verification – sprint-26-ea3pin

Sprint: Concurrent Sprints Phase 2. Branch `feature/sprint-26-ea3pin-concurrent-sprints-phase-2`, created from `origin/main` ac7f0f0 and rebased at completion onto `origin/main` 474ca23 (Sprint 24 merged meanwhile; docs and planning only, no conflicts). Validation: `planning/sprint-26-ea3pin/validate_deliverable.sh` passes before and after the rebase (install, build, 620/620 tests, compress:check, repository checks). Test count went from 563 at sprint start to 620.

## Completed

- [x] **BL-001 Cancel with reason** — `update-sprint-status` accepts `cancelled` only with a `reason`; records `cancelledAt` / `cancellationReason`; terminal both ways; frees the S3 slot. Evidence: af68460; update-sprint-status.test.ts "Cancellation (BL-001)" (4), concurrent-sprints.test.ts slot test.
- [x] **BL-002 Post-merge location text** — `start-sprint`, AGENTS-uncompressed.md "After PR Merge", CLAUDE.md, architecture.yaml say `planning/<id>/`. Evidence: b389f2d; start-sprint.test.ts BL-002; validation stale-text check.
- [x] **BL-003 Archive from the flat layout** — `archive-sprint` archives complete or cancelled sprints from `planning/<id>/` or `planning/active/<id>/`; refuses unmerged, already archived, and worktrees with unmerged work; move + index under the repo lock. Evidence: 2f7d70f; archive-flat-layout.test.ts (5).
- [x] **BL-004 Auto-archive both layouts** — candidates from both layouts, skipping worktrees with unmerged work. Evidence: 8d7b8cf; archive-flat-layout.test.ts auto-archive case.
- [x] **BL-005 Cleanup guard** — cleanup only for merged (squash-aware, content check against the merge commit) or cancelled sprints with no uncommitted or missing work; `--force` overrides. Acceptance item 1 was refined during the sprint to use the content check (remote branches are deleted after squash merges). Evidence: 691d926; sprint-merge-status.test.ts (8), cleanup-sprint.test.ts BL-005 (6); real repo: sprint-24 kept (PR #24 open), sprint-25 removable.
- [x] **BL-006 Worktree classification** — `check-sprint-status` verdicts replace "orphaned". Evidence: a17a1d8; check-sprint-status.test.ts; real-repo read-only run.
- [x] **BL-007 `touches` field** — types, index copy, `INVALID_TOUCHES` warning, manifest example. Evidence: f1b72fe; sprint-touches.test.ts (4).
- [x] **BL-008 Overlap module** — `src/common/sprint-overlap.ts`, minimatch ^9 as a direct dependency. Evidence: 5dd1940; sprint-overlap.test.ts (10).
- [x] **BL-009 Overlap warnings** — `check-sprint-status` pairs with shared and hot files; `start-sprint` footprints. Evidence: 11eb452; concurrent-sprints.test.ts BL-009.
- [x] **BL-010 Hot-file policy** — AGENTS-uncompressed.md "Hot files"; architecture.yaml `llm_guidance.hot_file_policy`; test and validation check that the code list matches. Evidence: c660744.
- [x] **BL-011 Changelog fragments** — `changelog.d/`, `npm run changelog:compose [-- --dry-run]`, this sprint's fragment. Evidence: c660744; changelog-compose.test.ts (7); dry run on the real CHANGELOG.md leaves it unchanged.
- [x] **BL-012 Key-free compress:check** — hash, sections, rule IDs, references. Evidence: be72f5e; freshness-check.test.ts (7); passes on this branch after BL-016.
- [x] **BL-013 CI workflow** — `.github/workflows/ci.yml` (install, build, test, compress:check; Node 20/22; no secrets). First attempt was refused by the session permission check; created after the human asked for a retry (REQ-005). Evidence: 1d8812e; YAML parse; same commands pass locally. Not yet run on GitHub (runs when a PR is opened or on push to main).
- [x] **BL-014 Protocol text** — cancellation, cleanup and archive order, touches and overlap, hot files, compress:check. Section numbers and rule IDs preserved (compress:check). Evidence: c660744.
- [x] **BL-015 architecture.yaml and CLAUDE.md** — tool entries, directory structure, references, CI. Evidence: f7ec0ef, 1d8812e.
- [x] **BL-016 Recompress AGENTS.md** — `compress:all` PASS: 60/60 semantic, sections, rules, references; hash recorded. Key used only from the human's shell. Evidence: 92ac3f2.
- [x] **BL-017 User guide** — `documentation/getting-started/developers/running-sprints-in-parallel.md`, linked from documentation/README.md; stale cleanup descriptions fixed. Evidence: a5847c2.
- [x] **BL-018 Quickstart** — `planning/sprint-26-ea3pin/next-sprints-quickstart.md`; messages grep-verified. Evidence: 4f3f2b3.
- [x] **BL-019 Merged-branch report** — `npm run sprint:branches`, read-only. Evidence: 02c6467; sprint-branch-report.test.ts (2); real repo: 13 deletable, 14 kept.
- [x] **BL-021 Validation and handoff** — validate_deliverable.sh passes; this report, retro, key learnings; branch pushed (recorded in the manifest `publication` field and request log).

## Partial

- None.

## Deferred or Cancelled

- [ ] **BL-020 Repository tidy-up (owner: human)** — not an LLM task. Open human actions: merge or close PR #24; merge `feature/next`; commit or drop the sprint-18 manifest edit in the main checkout; remove the sprint 25 worktree; optionally delete the branches `npm run sprint:branches` lists. Tracked in the quickstart §2.

## Deviations

- **BL-005 acceptance refined:** "merged" for cleanup is decided by a content check against the merge commit, not by unpushed-commit counts, because remote branches are deleted after squash merges. Recorded in the backlog history (REQ-003).
- **Order changed:** BL-010 and BL-011 were done before BL-014 so the protocol text was written once; BL-013 was done before finishing BL-015 so architecture.yaml describes an existing workflow. No scope change.
- **Additions found while checking:** stale `cleanup-sprint` / `--force` descriptions in `src/index.ts` and `scripts/sprint-cleanup.js`, and a stale `git worktree remove` instruction in `05-understanding-protocol.md`, were corrected under BL-017. `checkMergedContent` gained an optional `headRef` for BL-019.
- **CI install:** the plan said `npm ci`; the workflow uses `npm install` because `package-lock.json` is gitignored (follow-up in the quickstart).

## Backlog Reconciliation

- 20 items `done`, each with acceptance evidence in `backlog.yaml`; BL-020 is owned by the human and listed above with its open actions.
- No item is `blocked`. BL-013 and BL-016 were temporarily blocked (permission check; API key not exported) and were unblocked by the human (REQ-005, REQ-004).
- No item was deferred or cancelled by the LLM.
