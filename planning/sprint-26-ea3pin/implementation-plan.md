# Implementation Plan – sprint-26-ea3pin

**Sprint:** Concurrent Sprints Phase 2
**Base:** `origin/main` at ac7f0f02c0c9b28993c7d5933f80ff08c9e4aa0f (includes sprint 25)
**Status:** awaiting human approval. No code changes until this plan is approved.
**Backlog:** `planning/sprint-26-ea3pin/backlog.yaml` (21 items, prioritized P0–P3)

Inputs:
- `planning/sprint-25-96y05s/next-sprints-quickstart.md` §6 (recommended next sprints)
- `planning/sprint-25-96y05s/concurrent-sprints-recommendation.md` (R6 and R10 are Phase 2; R7 and R9 are Phase 3)
- `planning/sprint-25-96y05s/retro.md` (FOLLOW-001…004)
- Gaps found while starting this sprint (listed under Findings)

## Objective

Make concurrent sprints safe to finish, not just safe to start:
- a sprint can be cancelled;
- completed sprints can be archived and cleaned up without touching a sprint whose branch hasn't merged;
- active sprints that change the same files are flagged early;
- a stale or broken `AGENTS.md` is caught without needing an API key.

## Findings That Shape the Plan

These were found on 2026-12-17 while checking state and starting this sprint.

| # | Finding | Evidence | Backlog |
|---|---------|----------|---------|
| F1 | No tool can set `cancelled`, although it is a terminal status that frees capacity | `validStatuses` in `src/tools/update-sprint-status.ts:54` | BL-001 |
| F2 | Merged sprints land in `planning/<id>/`, but `archive-sprint` and `auto-archive-sprints` only accept `planning/active/<id>/`. No sprint after 12 can be archived (sprints 13–25 are in the flat layout) | `archive-sprint.ts:161`, `auto-archive-sprints.ts:57`; `ls planning/active` = sprints 11, 12 | BL-003, BL-004 |
| F3 | The start-sprint message says "After PR merge, planning artifacts will be in main repo at planning/active/…". `AGENTS-uncompressed.md` "After PR Merge" and `CLAUDE.md` "Archive System" ("all new sprints go to planning/active/") say the same. All are wrong for the flat layout | `start-sprint.ts:319, 555`; `AGENTS-uncompressed.md:220–225`; `CLAUDE.md` Archive System; sprint 26 `request-log.md` | BL-002 |
| F4 | `cleanup-sprint` treats every `complete` sprint with a worktree as removable. It doesn't check whether the branch merged, so it would remove sprint 24's worktree while PR #24 is open (R10) | `sprint-cleanup-utils.ts:203` | BL-005 |
| F5 | `check-sprint-status` calls the worktrees of sprints 24 (PR open) and 25 (merged) "orphaned" and says both "can be removed" | check-sprint-status output, 2026-12-17 | BL-006 |
| F6 | No CI exists (`.github/workflows` is absent), and checking `AGENTS.md` needs an API key | FOLLOW-004 | BL-012, BL-013 |
| F7 | `package.json` `release` points to `scripts/release.js`, which doesn't exist | `ls scripts/release.js` fails | Out of scope; reported |
| F8 | The forced completion of sprint 18 (this session) is an uncommitted edit in the main checkout. `feature/next` (b68bb14) already completes sprint 18 and fixes sprints 1, 2 and 21 | `git status` in the main checkout | BL-020 (human) |

## Human Decisions Needed

| # | Decision | Recommendation |
|---|----------|----------------|
| D1 | Where merged sprints live before they are archived | **Keep the flat `planning/<id>/` layout.** Teach `archive-sprint` and `auto-archive-sprints` to archive from it, alongside `planning/active/`. No migration of sprints 13–25 is needed. The alternative (worktrees write to `planning/active/<id>/`) changes every sprint's paths and the tests. |
| D2 | Add a GitHub Actions workflow | **Yes:** build, test, and the new key-free `AGENTS.md` check (BL-012) on PRs. LLM-based semantic validation stays a manual step for whoever changes the protocol. |
| D3 | Changelog fragments (`changelog.d/<sprint-id>.md`, R6 hot-file policy) | **Include the convention and a combine script (BL-011, P3).** Drop it first if time runs short. |
| D4 | Cancelling a sprint | **Allowed only through `update-sprint-status` with a required `reason`**, recorded in the manifest (`cancelledAt`, `cancellationReason`). Never inferred by an agent. |
| D5 | `AGENTS.md` recompression (BL-016) | **Needs `ANTHROPIC_API_KEY` exported in your shell** before that item runs. Don't paste it into chat. |

## Concurrent Sprints

- **Other active sprints at planning time:** none. `check-sprint-status` on 2026-12-17 shows sprint 26 as 1 of 3. Sprint 18 was force-closed earlier in this session at your request.
- **Known overlap:** none active. Branch `feature/next` and PR #24 aren't sprints in progress. `feature/next` touches four manifests; PR #24 touches `documentation/`. Neither overlaps this sprint's files.
- **Protocol files:** this sprint changes `AGENTS-uncompressed.md`, `AGENTS.md` and `architecture.yaml`. No other active sprint changes them (Protocol-file rule).
- **`touches` (dogfooding BL-007):** `src/tools/**`, `src/common/**`, `src/types/**`, `AGENTS-uncompressed.md`, `AGENTS.md`, `architecture.yaml`, `CLAUDE.md`, `documentation/**`, `.github/**`, `scripts/**`, `config/compression-config.json`.

## Scope

### In scope

- **Stage A, Phase 1 gaps:** `cancelled` status (F1); correct post-merge paths (F3); archiving from the flat layout (F2).
- **Stage B, R10 cleanup and archive guards:** cleanup only for merged sprints, using merge detection that also works for squash merges; honest worktree status in `check-sprint-status`.
- **Stage C, R6 overlap awareness:**
  - an optional `touches` manifest field;
  - overlap detection from declared `touches` and from each active sprint's actual diff against its `baseCommit`;
  - warnings in `check-sprint-status` and `start-sprint`;
  - hot-file policy (versions only change at release; changelog fragments).
- **Stage D, compression safety (FOLLOW-004):** a key-free `AGENTS.md` check (references, sections, rule IDs, and whether `AGENTS.md` is out of date with `AGENTS-uncompressed.md`); a CI workflow.
- **Stage E, documentation:** `AGENTS-uncompressed.md`, `architecture.yaml`, `CLAUDE.md`, recompressed `AGENTS.md`; a "Running sprints in parallel" user guide (R11); an updated quickstart.
- **Stage F:** validation script and completion handoff.

### Out of scope

- R7, sprint dependencies and stacked sprints (`dependsOn`) — Phase 3.
- R9, per-sprint port and resource isolation helpers — Phase 3.
- Deleting old `feature/sprint-*` / `feat/*` branches: destructive and up to you. BL-019 only reports them.
- The missing release tool (F7), beyond what BL-011 needs.
- Merging `feature/next`, PR #24, or the main-checkout branch tidy-up: yours to do (BL-020 lists the steps).

## Work Breakdown (backlog order)

### Stage A: Phase 1 gaps
| ID | P | Item |
|----|---|------|
| BL-001 | P0 | `update-sprint-status` supports `cancelled` with a required reason; the manifest records `cancelledAt` and `cancellationReason`; the index treats it as terminal |
| BL-002 | P1 | Correct post-merge path text in `start-sprint` (both places), `AGENTS-uncompressed.md` "After PR Merge", and the `CLAUDE.md` "Archive System" section |
| BL-003 | P0 | `archive-sprint` archives a complete sprint from `planning/<id>/` as well as `planning/active/<id>/` (D1) |
| BL-004 | P1 | `auto-archive-sprints` considers complete sprints in both layouts, and never one that still has a worktree with unmerged work |

### Stage B: R10 guards
| ID | P | Item |
|----|---|------|
| BL-005 | P0 | `cleanup-sprint` removes a worktree only if the sprint is complete or cancelled, its manifest is on `origin/main` (merged, squash-safe), and it has no uncommitted or unpushed work. `force` overrides with an explicit warning |
| BL-006 | P1 | `check-sprint-status` classifies worktrees: "merged — safe to clean up", "complete, not merged — keep", "cancelled", "unknown" |

### Stage C: R6 overlap
| ID | P | Item |
|----|---|------|
| BL-007 | P1 | Optional `touches: [glob]` manifest field (type, manifest example, schema docs) |
| BL-008 | P1 | `src/common/sprint-overlap.ts`: each sprint's footprint = `touches` globs ∪ `git diff --name-only <baseCommit>...<branch>`; pairwise overlap with glob matching; hot files flagged |
| BL-009 | P1 | `check-sprint-status` lists overlaps between active sprints; `start-sprint` lists other active sprints' footprints |
| BL-010 | P2 | Hot-file policy in the protocol: one protocol-changing sprint at a time (already in place), versions only at release, changelog via fragments |
| BL-011 | P3 | `changelog.d/<sprint-id>.md` convention and `npm run changelog:compose` to merge fragments into `CHANGELOG.md` (D3) |

### Stage D: Compression safety
| ID | P | Item |
|----|---|------|
| BL-012 | P1 | `npm run compress:check`, needing no key: runs the structural checks (sections, rule IDs, references) and fails if `AGENTS-uncompressed.md` changed after `AGENTS.md` was generated (source hash recorded at compression time) |
| BL-013 | P2 | `.github/workflows/ci.yml`: `npm ci`, build, test, `compress:check` on PRs and pushes to `main` (D2) |

### Stage E: Protocol and documentation
| ID | P | Item |
|----|---|------|
| BL-014 | P1 | `AGENTS-uncompressed.md`: cancellation, archive and cleanup flow (R10 order), `touches` and overlap (§2.4 Concurrent Sprints), hot-file policy, `compress:check` |
| BL-015 | P1 | `architecture.yaml` and `CLAUDE.md` aligned with BL-014 and the tool changes |
| BL-016 | P2 | Recompress `AGENTS.md` and validate (needs D5); `compress:check` passes |
| BL-017 | P2 | User guide "Running sprints in parallel" in `documentation/getting-started/` (R11) |
| BL-018 | P2 | Sprint 26 quickstart for the next sprints (replaces sprint 25's, which becomes out of date) |

### Stage F: Hygiene, validation and handoff
| ID | P | Item |
|----|---|------|
| BL-019 | P3 | Read-only report of sprint branches whose sprint is complete and merged (candidates for deletion); deletion stays with you |
| BL-020 | P1 | **Owner: human.** Repo tidy-up: discard the uncommitted sprint 18 edit in the main checkout; merge `feature/next` (fixes sprints 1, 2, 18 and 21); merge PR #24; put the main checkout back on `main`. Tracked here; not done by the LLM |
| BL-021 | P1 | `validate_deliverable.sh`, verification report, retro, key learnings, rebase onto `origin/main`, push |

## Technical Approach

- **Merge detection (BL-005, BL-006, BL-004):** sprints are squash-merged (sprint 25 = 9d0da33), so branch ancestry can't be used. A sprint counts as merged when `origin/main` contains `planning/<id>/sprint-manifest.yaml` (`git cat-file -e origin/main:<path>`) with a terminal status. This follows R10 ("the merged copy").
- **Unpushed work:** `git rev-list @{u}..HEAD` in the worktree. If there's no upstream, the work counts as unpushed.
- **Overlap (BL-008):** add `minimatch` as a direct dependency. It is currently only indirect, and `path.matchesGlob` needs Node 22+ while `package.json` supports Node 18 and later. Match `touches` globs against the other sprint's actual files and globs. Glob-against-glob compares literal prefixes and is reported as "possible overlap".
- **Cancellation (BL-001):** `cancelled` joins `validStatuses`; `reason` is required for it; manifest fields are added; `TERMINAL_STATUSES` already contains `cancelled`.
- **`compress:check` (BL-012):** reuses `performStructuralValidation` and `findMissingReferences` from `src/compression/validation-engine.ts`. The compress step writes `config/agents-source.sha256` (committed); the check compares it with the hash of `AGENTS-uncompressed.md`.
- All repo-level writes keep using `withRepoLock`.

## Acceptance Criteria (sprint-level)

1. A sprint can be cancelled with a reason, frees a slot, and is excluded from active counts.
2. `archive-sprint` and `auto-archive-sprints` work on sprints in `planning/<id>/`. Archiving a real merged sprint in a test repo moves it to `planning/archive/<year>/<id>/`.
3. `cleanup-sprint` refuses an unmerged or dirty sprint without `force`, and accepts a merged clean one, including after a squash merge.
4. `check-sprint-status` reports overlapping footprints between two active sprints in a test repo, and classifies worktrees correctly.
5. `npm run compress:check` passes on this branch and fails when `AGENTS-uncompressed.md` is edited without recompressing.
6. The protocol files and `CLAUDE.md` describe the new behavior; `AGENTS.md` is recompressed and validated.
7. `npm test` passes; `validate_deliverable.sh` exits 0.

## Testing Strategy

- Unit tests per new module: overlap, merge detection, cancellation validation, `compress:check`.
- Integration tests in temp git repos (the pattern from sprint 25's `concurrent-sprints.test.ts`): squash-merge then cleanup; two sprints with overlapping diffs; archive from the flat layout.
- Never write into the real main checkout. Check that `git status` there is unchanged after test runs.

## Deployment Approach

npm-distributed stdio MCP server: no deployment. After merge, run `npm run build` in the main checkout and restart the session.

## Completion Handoff and PR Policy

Push the branch after rebasing onto `origin/main` and re-validating (§2.8). The LLM doesn't open a PR unless you assign it (S14).

## Release Decision

None in this sprint. Versions don't change (hot-file policy, BL-010).

## Dependencies and Risks

- BL-016 depends on D5 (API key in your shell). If that isn't available, BL-016 is blocked; `compress:check` still verifies structure.
- BL-013 (CI) runs only once pushed to GitHub. Verify locally with the same commands; the first CI run happens on the PR.
- BL-020 is yours. If `feature/next` is not merged, the index keeps 3 validation warnings (sprints 1, 2, 21). That doesn't block this sprint.
- Merge detection relies on `origin/main` being fetched. The tools fetch first; if offline, they fall back to local `main` and say so.

## Definition of Done

All P0–P2 items are `done` with evidence, or deferred by your explicit decision. Tests pass, `validate_deliverable.sh` exits 0, the verification report, retro and key learnings are written, and the branch is rebased and pushed.
