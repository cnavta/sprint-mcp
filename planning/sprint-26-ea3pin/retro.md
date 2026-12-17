# Retrospective – sprint-26-ea3pin

## Outcome Summary

Goal: Phase 2 of concurrent sprints — make finishing, cancelling, cleaning up and archiving sprints safe when several run at once, warn about overlapping work, and keep `AGENTS.md` checkable without an API key. Delivered: all 20 LLM-owned backlog items (BL-001…BL-019, BL-021) with tests (563 → 620) and a passing `validate_deliverable.sh`; `AGENTS.md` recompressed with a full PASS; CI workflow added. BL-020 (repository tidy-up) is the human's. No exceptions were needed. Sprint 24 merged into main after the first handoff push; the branch was rebased onto it (no conflicts), validation re-run (620/620), and force-pushed with lease before completion.

## Observations

### OBS-001 – Squash merges defeat branch-based merge detection
- Type: surprise
- Evidence: REQ-003 / BL-005; commit 691d926; real repo sprint-25 initially reported "25 commit(s) not on any remote"
- Observation: After a squash merge the remote branch is usually deleted, so the sprint branch's commits are on no remote and are not ancestors of main. The first cleanup guard refused the merged sprint 25 for that reason.
- Interpretation: Merge state has to be judged by content (is every file the branch changed identical in the merge commit?), not by ancestry or pushed state.
- Impact: The guard was rebuilt around a content check against the commit that first added the manifest to main; the same check later powered BL-019's branch report.

### OBS-002 – Running the new code read-only against the real repository caught problems tests did not
- Type: worked
- Evidence: BL-005 (sprint-25 false positive), BL-006 and BL-019 read-only runs from the main checkout using this branch's `dist/`
- Observation: Temp-repo tests passed while the real repository (squash merges, deleted remote branches, old sprints) exposed a false positive and confirmed the verdicts for sprints 24 and 25.
- Interpretation: Fixtures model the intended git history; the real history is messier.
- Impact: One defect fixed before commit; verdict wording checked against real data.

### OBS-003 – Stale protocol text was spread across code, docs and configuration
- Type: friction
- Evidence: BL-002 (start-sprint strings, AGENTS-uncompressed.md, CLAUDE.md, architecture.yaml); BL-017 (index.ts descriptions, sprint-cleanup.js help, 05-understanding-protocol.md)
- Observation: The `planning/active/` claim and "remove with git worktree remove" advice appeared in at least seven places, including tool descriptions the agent reads.
- Interpretation: Behavior changes need a repository-wide grep for the old wording, not only the files named in the plan.
- Impact: validate_deliverable.sh now fails on non-legacy `planning/active/` text and on the old "orphaned" wording.

### OBS-004 – Tests found two small bugs in new code
- Type: worked
- Evidence: changelog-compose idempotence test (Unreleased regex `\s*$` swallowed a newline); validate_deliverable.sh secrets check matched the comment "Needs no secrets."
- Observation: Both were caught by the sprint's own checks before commit.
- Interpretation: Idempotence tests and running the validation script early pay off for text-processing code.
- Impact: No defect shipped.

### OBS-005 – Two items waited on the human, and both were unblocked quickly
- Type: friction
- Evidence: BL-013 (permission check refused creating `.github/workflows/ci.yml`; REQ-005 retry succeeded); BL-016 (API key not exported; REQ-004 "Look for the key now.")
- Observation: Work continued on other items while each was blocked; both were marked `blocked` with a reason and closed after the human acted.
- Interpretation: Marking the item blocked and continuing kept the sprint moving; asking once at a natural stopping point was enough.
- Impact: No idle time; the final state is complete.

### OBS-006 – The lockfile is gitignored
- Type: surprise
- Evidence: BL-008 (`npm install minimatch` changed only package.json in git); BL-013 workflow uses `npm install`
- Observation: `package-lock.json` is listed in .gitignore, so CI cannot use `npm ci` and builds resolve dependency versions at install time.
- Interpretation: CI results can change without any code change.
- Impact: Recorded as a follow-up; CI and validation use `npm install`.

## Partnership Review

### PART-001 – Five decisions settled the plan in one turn
- Human contribution: Approved the plan with decisions D1–D5 (archive from the flat layout, add CI, changelog fragments, cancellation requires a reason, key exported in the shell).
- LLM contribution: Wrote the plan with findings F1–F8 and framed the open questions as yes/no decisions with consequences.
- Handoff quality: effective
- Improvement: Keep presenting open questions as numbered decisions with a recommended default.

### PART-002 – Unblocking actions
- Human contribution: Exported the API key and asked for the key check; asked for the CI file retry.
- LLM contribution: Checked only that the key existed, never its value; recorded each block in the backlog with a reason; did other items in the meantime.
- Handoff quality: effective
- Improvement: State at the start of a sprint which steps will need the key or a permission, so the human can prepare them up front.

## Follow-up Candidates

### FOLLOW-001 – Commit package-lock.json
- Rationale: Reproducible installs and `npm ci` in CI (OBS-006).
- Suggested owner: human
- Priority: medium
- Related evidence: OBS-006; .gitignore; .github/workflows/ci.yml

### FOLLOW-002 – Sprint dependencies (R7)
- Rationale: Stacked sprints need a non-main base and `dependsOn`; `start-sprint` always uses main.
- Suggested owner: partnership
- Priority: medium
- Related evidence: planning/sprint-25-96y05s/concurrent-sprints-recommendation.md R7; quickstart §6

### FOLLOW-003 – Runtime isolation (R9)
- Rationale: Projects with a local runtime need per-sprint ports and env.
- Suggested owner: partnership
- Priority: low (sprint-mcp itself is a stdio server)
- Related evidence: recommendation R9; quickstart §6

### FOLLOW-004 – Commit the archive move
- Rationale: `archive-sprint` leaves an uncommitted move in the main checkout.
- Suggested owner: LLM
- Priority: low
- Related evidence: BL-003; archive-sprint result text

### FOLLOW-005 – LLM validation of protocol changes in CI
- Rationale: CI runs only the key-free check; semantic validation needs a repository secret.
- Suggested owner: human (secret decision), then LLM
- Priority: low
- Related evidence: BL-012, BL-013
