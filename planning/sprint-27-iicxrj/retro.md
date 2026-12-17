# Retrospective – sprint-27-iicxrj

## Outcome Summary

Goal: add sprint dependencies and stacked sprints (R7), require plans to acknowledge overlaps with other active sprints, close post-merge gaps (archive commits, changelog compose, lost manifest fixes) and make installs reproducible. Delivered: all 17 LLM-owned backlog items (BL-001…BL-016, BL-018) with tests (620 → 667) and a passing `validate_deliverable.sh`; `AGENTS.md` recompressed with a full PASS. BL-017 is the human's. No exceptions were needed. `origin/main` did not move during the sprint, so the handoff needed no rebase.

## Observations

### OBS-001 – Work lost with a deleted branch came back only because its commit was still local
- Type: surprise
- Evidence: BL-001 (9db469d); commit b68bb14 from the deleted `feature/next`
- Observation: The manifest fixes for sprints 1, 2, 18 and 21 lived only on `feature/next`, which was deleted unmerged. Sprint 18 showed as active again after sprint 26 merged.
- Interpretation: Repository-data fixes made outside a sprint branch are easy to lose; they need to travel with a sprint that merges.
- Impact: Restored by applying the commit's diff to the four manifests only.

### OBS-002 – Validating from the sprint worktree exposed a pre-existing index bug
- Type: failure
- Evidence: BL-018; e645ad3; index-root-in-worktree.test.ts
- Observation: The new validation step built the index with `SPRINT_ROOT` at the worktree and reported MANIFEST_NOT_FOUND for sprints 13–15. The builder classified any path containing `.worktrees` as a worktree sprint. BL-001's earlier check printed only warnings and missed the errors.
- Interpretation: A check that filters to one severity can report "clean" while errors exist; verification should count errors and warnings together.
- Impact: Fixed with a regression test that fails on the old code; BL-001 evidence corrected.

### OBS-003 – Doing small enablers first meant the protocol text was written once
- Type: worked
- Evidence: request log (BL-012 entry); BL-016 and BL-011 before BL-013
- Observation: Hook variables and backlog:check had to be described in the protocol. Doing them before BL-013 avoided a second protocol edit and a second recompression.
- Interpretation: Order work that changes protocol files last, after everything it documents exists.
- Impact: One recompression (BL-014), one key use.

### OBS-004 – The API key was ready when needed
- Type: worked
- Evidence: BL-014; D7
- Observation: D7 asked the human to export the key before BL-014; it was present (checked by length only), and compression ran without a block.
- Interpretation: Naming key-dependent steps as plan decisions removes mid-sprint waits.
- Impact: No blocked items this sprint.

### OBS-005 – A repository-wide grep found stale advice outside the plan again
- Type: friction
- Evidence: cc02aca (`02-project-setup.md`)
- Observation: Sprint 26 fixed `git worktree remove --force` advice in one guide; another guide written in sprint 24 still had it.
- Interpretation: Validation should check the whole documentation tree for retired commands, not named files.
- Impact: Fixed; validate_deliverable.sh checks that guide.

## Partnership Review

### PART-001 – Eight decisions approved in one turn
- Human contribution: Approved D1–D8 as recommended and asked for backlog upkeep.
- LLM contribution: Framed each open question as a decision with a recommended default and its consequence.
- Handoff quality: effective
- Improvement: Keep the numbered-decision format; it let a large sprint start in one approval.

### PART-002 – Human-only steps kept separate
- Human contribution: Owns repository tidy-up (BL-017) and branch deletion.
- LLM contribution: Reported each worktree's verdict from `check-sprint-status` instead of removing anything.
- Handoff quality: effective
- Improvement: The quickstart's "Where things stand" table should stay the single list of human actions.

## Follow-up Candidates

### FOLLOW-001 – Runtime values for validation scripts
- Rationale: Hooks get `SPRINT_PORT_BASE`; validation scripts don't (rest of R9).
- Suggested owner: LLM
- Priority: medium
- Related evidence: BL-016; quickstart §6

### FOLLOW-002 – backlog:check in CI
- Rationale: Catch backlog contract drift in review.
- Suggested owner: LLM
- Priority: low
- Related evidence: BL-011

### FOLLOW-003 – Release script
- Rationale: `npm run release` points to a missing `scripts/release.js`.
- Suggested owner: partnership
- Priority: medium
- Related evidence: quickstart §2

### FOLLOW-004 – LLM validation on protocol PRs
- Rationale: CI only runs the key-free check (D8 deferral).
- Suggested owner: human (secrets decision)
- Priority: low
- Related evidence: D8
