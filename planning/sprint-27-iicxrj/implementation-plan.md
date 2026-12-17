# Implementation Plan – sprint-27-iicxrj

**Sprint:** Sprint Dependencies and Post-Merge Hygiene
**Base:** `origin/main` at 94b3bbf4b96ab333e93283ab9c67778a2d68f2e2 (includes sprints 24, 25 and 26)
**Status:** awaiting human approval. No code changes until this plan is approved.
**Backlog:** `planning/sprint-27-iicxrj/backlog.yaml` (18 items, prioritized P0–P3)

Inputs:
- `planning/sprint-26-ea3pin/next-sprints-quickstart.md` §2 (state), §3 (post-merge setup), §6 (recommended next sprints)
- `planning/sprint-26-ea3pin/retro.md` (FOLLOW-001…005)
- `planning/sprint-25-96y05s/concurrent-sprints-recommendation.md` R7 (dependencies) and R9 (runtime isolation)
- Gaps found while starting this sprint (listed under Findings)

## Objective

Let sprints that depend on each other run concurrently without surprises, and close the gaps left after sprint 26 merged:
- a sprint can declare that it depends on another sprint, and, with your approval, start from that sprint's branch instead of `main`;
- a dependent sprint can't be handed off until what it depends on has merged and it has been rebased onto `main`;
- a plan must say how it handles overlap with other active sprints before work starts;
- after a merge, archiving, the changelog and installs need no manual cleanup.

## Findings That Shape the Plan

These were found on 2026-12-17 while checking state and starting this sprint.

| # | Finding | Evidence | Backlog |
|---|---------|----------|---------|
| F1 | `feature/next` was deleted without merging. Its manifest fixes are lost from all branches: sprint 18 is still `published`, so it counts as active and takes one of the 3 slots, and the index keeps 3 warnings (sprints 1, 2, 21). The commit still exists locally as `b68bb14` | `regenerate-sprint-index` and `check-sprint-status` output; `git show b68bb14` | BL-001 |
| F2 | `package-lock.json` is gitignored, but `start-sprint` and the hook messages tell you to run `npm ci`, which fails without a lockfile. Sprint 26 had to use `npm install` in CI and validation | `.gitignore:3`; `start-sprint.ts:512–513`; `hook-message-templates.ts:351` | BL-003 |
| F3 | `complete-sprint` still says "Optionally clean up worktree: `git worktree remove …`", which bypasses sprint 26's cleanup checks and the merge order | `complete-sprint.ts:398` (seen in sprint 26's completion output) | BL-002 |
| F4 | `changelog.d/sprint-26-ea3pin.md` has not been composed into `CHANGELOG.md` | `ls changelog.d` | BL-004 |
| F5 | `archive-sprint` leaves the move as an uncommitted change in the main checkout, which drifts unless someone commits it | sprint 26 FOLLOW-004 | BL-005 |
| F6 | `start-sprint` always branches from `main`; there is no way to record that a sprint depends on another or to stack it on another sprint's branch | `resolveSprintBase` in `git-utils.ts:308`; R7 | BL-006…BL-010 |
| F7 | Overlap is reported but nothing makes a plan deal with it | sprint 26 FOLLOW (quickstart §6 #6) | BL-012 |
| F8 | The main checkout is on branch `unjust/floamy-sweet` (same commit as `origin/main`), not `main`; the worktrees of sprints 24, 25 and 26 are merged and safe to remove | `git branch --show-current`; `check-sprint-status` | BL-017 (human) |

## Human Decisions Needed

| # | Decision | Recommendation |
|---|----------|----------------|
| D1 | Restore `b68bb14`'s manifest fixes (sprint 18 → `complete` with its recorded `completedAt`/`completionMode`; `completedAt` for sprints 1 and 2; `completion_mode` → `completionMode` for sprint 21) on this branch | **Yes.** These are finished sprints' metadata, not active work (S3b); you already approved these values when `feature/next` was made. The committed index file is not restored (it is gitignored now). |
| D2 | Compose `changelog.d/` into `CHANGELOG.md` on this branch | **Yes.** Changes reach `main` only through PRs, and no other active sprint changes `CHANGELOG.md`. This sprint's own fragment is added and stays a fragment until the next compose. |
| D3 | Commit `package-lock.json` | **Yes.** Reproducible installs; CI and validation switch to `npm ci`, and the existing `npm ci` advice becomes correct. Dependency versions don't change in this sprint. |
| D4 | How `archive-sprint` commits the move | **Opt-in `commit: true`.** Commits only the moved paths, on the main checkout's current branch, never pushes, and refuses if other changes are already staged. Default behavior is unchanged. |
| D5 | Overlap acknowledgement | **Enforce at `planning → in-progress`.** `update-sprint-status` refuses to start work while another active sprint overlaps and the plan's "Concurrent Sprints" section doesn't name that sprint (and any shared hot file). Naming it is enough; the tool doesn't judge the handling. |
| D6 | Stacking a sprint on another sprint's branch | **Only with your explicit approval** in the conversation, passed to `start-sprint` as `stackApproved: true` and logged in the request log. Plain `dependsOn` (still based on `main`) needs no approval. Forced completion can bypass the handoff gate, as with other gates. |
| D7 | `AGENTS.md` recompression (BL-014) | **Needs `ANTHROPIC_API_KEY` exported in your shell** before that item runs. Don't paste it into chat. |
| D8 | Runtime isolation (R9) and LLM validation in CI | **R9: only the hook environment part, as a P3 stretch** (BL-016). **LLM validation in CI: deferred**; it needs a repository secret, which is your call. |

## Concurrent Sprints

- **Other active sprints at planning time:** `sprint-18-y4v2xi` (status `published`, no worktree, no `baseCommit`, no changes). It is a finished sprint whose closing fix was lost (F1); BL-001 sets it to `complete`. No sprint is doing work alongside this one.
- **Known overlap:** none. Sprint 18 has no footprint. BL-001 edits sprint 18's manifest only to restore the completion you already approved (D1).
- **Protocol files:** this sprint changes `AGENTS-uncompressed.md`, `AGENTS.md` and `architecture.yaml`. No other active sprint changes them (Protocol-file rule).
- **Hot files:** `CHANGELOG.md` (BL-004, D2), `package.json` (scripts only; no version change), protocol files. No other sprint touches them.
- **`touches`:** `src/**`, `scripts/**`, `.github/**`, `.gitignore`, `package.json`, `package-lock.json`, `CHANGELOG.md`, `changelog.d/**`, `AGENTS-uncompressed.md`, `AGENTS.md`, `architecture.yaml`, `CLAUDE.md`, `config/**`, `documentation/**`, `planning/archive/2026/sprint-1-a9f3c2/sprint-manifest.yaml`, `planning/archive/2026/sprint-2-b7e4d1/sprint-manifest.yaml`, `planning/sprint-18-y4v2xi/sprint-manifest.yaml`, `planning/sprint-21-0oh8mw/sprint-manifest.yaml`.

## Scope

### In scope

- **Stage A, post-merge hygiene:** lost manifest fixes (F1), `complete-sprint` cleanup text (F3), lockfile (F2), changelog compose (F4), committing the archive move (F5).
- **Stage B, R7 sprint dependencies:** `dependsOn`, stacked sprints (`baseSprint`/`baseBranch`), dependency state, status reporting, handoff gate; cross-sprint backlog dependency check (stretch).
- **Stage C, overlap acknowledgement** at the start of implementation (F7).
- **Stage D, protocol and docs:** protocol text, `architecture.yaml`, `CLAUDE.md`, recompressed `AGENTS.md`, user guide, next quickstart; R9 hook environment (stretch).
- **Stage E, validation and handoff.**

### Out of scope

- LLM semantic validation in CI (D8; needs a secret).
- Full runtime isolation for projects with a local runtime (ports for services, container names); only the hook environment is in scope (BL-016).
- Merging or rebasing branches automatically. The tools report what to run; you or the sprint's agent runs it.
- Dependency version upgrades and release/version changes (hot-file policy).
- Deleting branches or worktrees (yours, BL-017).

## Work Breakdown (backlog order)

### Stage A: Post-merge hygiene

| ID | P | Item |
|----|---|------|
| BL-001 | P0 | Restore `b68bb14`'s fixes to the manifests of sprints 1, 2, 18 and 21 (D1). Index validation has no warnings; sprint 18 is no longer active |
| BL-002 | P1 | `complete-sprint` next steps: merge → update main → `regenerate-sprint-index` → `cleanup-sprint` → optional `archive-sprint`; no `git worktree remove` |
| BL-003 | P1 | Commit `package-lock.json` (D3); CI and `validate_deliverable.sh` use `npm ci` |
| BL-004 | P2 | Compose `changelog.d/` into `CHANGELOG.md` (D2); add this sprint's fragment |
| BL-005 | P2 | `archive-sprint` `commit: true` (D4), also for `auto-archive-sprints` |

### Stage B: R7 sprint dependencies

| ID | P | Item |
|----|---|------|
| BL-006 | P0 | Manifest fields `dependsOn`, `baseSprint`, `baseBranch`; index copy; validator warnings for unknown, self, cyclic and invalid dependencies |
| BL-007 | P0 | `src/common/sprint-dependencies.ts`: state of each dependency (merged / complete, not merged / active / cancelled / unknown) and, for stacked sprints, whether the branch has been rebased onto `main` |
| BL-008 | P1 | `start-sprint` `dependsOn` and `stackOn` + `stackApproved` (D6): base on the other sprint's branch, record `baseCommit`, `baseSprint`, `baseBranch` |
| BL-009 | P1 | `check-sprint-status` shows each sprint's dependencies and, once a base sprint merges, the exact rebase command (`git rebase --onto origin/main <baseCommit>`) |
| BL-010 | P0 | Handoff gate: `update-sprint-status` (to `verifying`, `published`, `complete`) and `complete-sprint` (normal mode) refuse while a dependency isn't merged into `main` or a stacked branch isn't rebased onto it |
| BL-011 | P3 | `npm run backlog:check`: validates a sprint's `backlog.yaml` against §2.3.1, including cross-sprint dependencies (`sprint-<id>:BL-<n>`) |

### Stage C: Overlap acknowledgement

| ID | P | Item |
|----|---|------|
| BL-012 | P1 | `update-sprint-status` `planning → in-progress` refuses while another active sprint overlaps and the plan's "Concurrent Sprints" section doesn't name it and the shared hot files (D5) |

### Stage D: Protocol and documentation

| ID | P | Item |
|----|---|------|
| BL-013 | P1 | `AGENTS-uncompressed.md`, `architecture.yaml`, `CLAUDE.md`: manifest schema, stacking approval (§2.2), cross-sprint dependencies (§2.3.1), plan template, handoff for dependent sprints (§2.8), overlap acknowledgement, archive commit, `npm ci` |
| BL-014 | P1 | Recompress `AGENTS.md` (D7); `compress:check` passes |
| BL-015 | P2 | User guide `running-sprints-in-parallel.md` (dependencies, stacking, acknowledgement) and `next-sprints-quickstart.md` for sprint 28 |
| BL-016 | P3 | R9 hook environment: `SPRINT_NUMBER`, `SPRINT_SLUG`, `SPRINT_PORT_BASE` (= 4000 + 10 × sprint number) passed to hooks; documented |

### Stage E: Human tidy-up, validation and handoff

| ID | P | Item |
|----|---|------|
| BL-017 | P2 | **Owner: human.** Put the main checkout on `main`; remove the merged worktrees of sprints 24, 25, 26 (`npm run sprint:cleanup -- --sprint=<id>`); optionally delete the branches `npm run sprint:branches` lists |
| BL-018 | P1 | `validate_deliverable.sh`, verification report, retro, key learnings, rebase onto `origin/main`, push |

## Technical Approach

- **Manifest fields (BL-006):** `dependsOn?: string[]` (sprint IDs); `baseSprint?: string` and `baseBranch?: string`, set only for a stacked sprint. A stacked sprint always lists its base sprint in `dependsOn`. The index copies the fields; the validator warns (never errors) so an old or hand-edited manifest doesn't block regeneration.
- **Dependency state (BL-007):** reuse `resolveMainRef` and `findMergedManifest` from `sprint-merge-status.ts`, so a squash-merged dependency counts as merged. "Rebased onto main" means `git merge-base --is-ancestor <mainRef> <branch>`.
- **Stacking (BL-008):** the base is `origin/<baseBranch>` if it exists, else the local branch. `start-sprint` refuses an unknown target, a target that is `complete`/`cancelled` or already merged (use `main`), and `stackOn` without `stackApproved: true`. Everything stays under `withRepoLock`.
- **Rebase after a squash merge (BL-009):** after the base sprint is squash-merged, `git rebase origin/main` would replay the base sprint's commits. The correct command is `git rebase --onto origin/main <baseCommit-of-the-stacked-sprint-at-the-base-tip>`; the tool prints it with the recorded SHA. After rebasing, the agent sets `baseCommit` to the new base (as §2.8 step 4 already says).
- **Handoff gate (BL-010):** one shared function used by both tools. A cancelled or unknown dependency also blocks, with a message telling the human to remove it from `dependsOn` or cancel this sprint. `complete-sprint` in `forced` mode records the unmet dependencies in its output instead of refusing.
- **Overlap acknowledgement (BL-012):** reuse `detectSprintOverlaps`; read `implementation-plan.md` in the sprint's worktree; look only inside the "## Concurrent Sprints" section; match sprint IDs and hot-file paths literally.
- **Archive commit (BL-005):** `git add -A -- <source> <dest>` then `git commit -m "Archive <id>" -- <source> <dest>`, run under the repo lock; refuse if `git diff --cached --name-only` is non-empty before staging.
- **Lockfile (BL-003):** generated with `npm install` on the current dependency ranges; `npm ci` verified in a fresh clone of the branch.

## Acceptance Criteria (sprint-level)

1. After BL-001, index validation on this branch's manifests has 0 warnings, and sprint 18 is `complete`.
2. In a test repo: a stacked sprint starts from the other sprint's branch only with `stackApproved`; its handoff is refused until the base sprint is squash-merged and the branch is rebased; `check-sprint-status` prints the rebase command.
3. `update-sprint-status` refuses `planning → in-progress` when an overlap isn't named in the plan, and accepts it once named.
4. `archive-sprint` with `commit: true` creates one commit with exactly the moved paths.
5. `npm ci` works in a fresh clone; CI and validation use it.
6. Protocol files, `CLAUDE.md` and the guide describe the new behavior; `AGENTS.md` is recompressed; `compress:check` passes.
7. `npm test` passes; `validate_deliverable.sh` exits 0.

## Testing Strategy

- Unit tests: dependency validation (cycles, unknown, self), dependency state, plan-section parsing for acknowledgement.
- Integration tests in temp git repos (pattern from `concurrent-sprints.test.ts`): stacked start → base squash-merged → gate refuses → `rebase --onto` → gate passes; overlap acknowledgement; archive commit.
- Never write into the real main checkout; check that its `git status` is unchanged after test runs.

## Deployment Approach

npm-distributed stdio MCP server: no deployment. After merge, run `npm ci && npm run build` in the main checkout and restart the session.

## Completion Handoff and PR Policy

Rebase onto `origin/main`, re-run `validate_deliverable.sh`, push the branch, and record the push in the manifest (§2.8). The LLM doesn't open a PR unless you assign it (S14).

## Release Decision

None in this sprint. Versions don't change (hot-file policy).

## Dependencies and Risks

- BL-014 depends on D7 (API key in your shell). Without it, BL-014 is blocked and `compress:check` fails in CI until recompressed, so this item must land before handoff.
- BL-001 relies on `b68bb14` still existing locally. If it has been garbage-collected, the values are re-entered from the sprint 26 records (same values).
- The lockfile (BL-003) pins today's resolved versions; a dependency released since sprint 26 could change test behavior. If the suite fails on the new lockfile, versions are pinned to what passed in sprint 26.
- `stackOn` targets an active sprint's branch. Stacking only reads that branch; it never modifies another sprint's worktree or branch (S3b).

## Definition of Done

All P0–P2 items are `done` with evidence, or deferred by your explicit decision. Tests pass, `validate_deliverable.sh` exits 0, the verification report, retro and key learnings are written, and the branch is rebased and pushed.
