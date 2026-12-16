# Retrospective – sprint-25-96y05s

## Outcome Summary
Goal: allow several sprints to be active at once in separate worktrees (Phase 1). Delivered all 21 backlog items (20 planned, plus the BL-021 quickstart):
- A configurable limit of 3 active sprints
- A repo lock
- An untracked, self-healing sprint index that also covers branch-only sprints
- Locked sprint ID allocation, with sprint starts based on main
- Sprint ID inference for the status and completion tools
- Protocol updates in `architecture.yaml`, `AGENTS-uncompressed.md`, `CLAUDE.md`, and a regenerated `AGENTS.md`

Validation passes: 563 tests plus the repository checks. Phase 2/3 work was deferred by human decision. The human completed the sprint normally ("Sprint complete", REQ-008). No exceptions were accepted. No PR was created by the LLM (S14).

## Observations
### OBS-001 – Sprint index tracked in git blocked concurrent branches
- Type: friction
- Evidence: REQ-002, `concurrent-sprints-recommendation.md`, commit 174d01c
- Observation: Each branch committed `planning/sprint-index.yaml`, a derived file, so any two sprint branches conflicted on it. `feature/next` and PR #24 still conflict on that file.
- Interpretation: Derived caches must not be versioned when several branches write them.
- Impact: The index was untracked and now regenerates when missing. Pending branches must resolve the conflict by keeping the deletion.

### OBS-002 – MCP server cwd is not the agent's worktree
- Type: surprise
- Evidence: commit 6f6fc50, `src/common/sprint-context.ts`
- Observation: The MCP server's `process.cwd()` is the directory it was launched from, not the agent's worktree, so the tools could not tell which sprint a caller meant.
- Interpretation: When the server runs per session rather than per sprint, it needs a caller-supplied `cwd` or `sprintId`.
- Impact: The tools take an optional `cwd`, and sprint inference refuses to guess when the request is ambiguous.

### OBS-003 – Compression pipeline had decayed unnoticed
- Type: failure
- Evidence: REQ-005, commit a78a613
- Observation: The first recompression since Sprint 20 failed on a retired model ID. Then it produced references to 5 files that do not exist. The validator reported a false section failure and did not check references at all.
- Interpretation: Tooling that runs rarely accumulates failures, and its validation covered meaning but not file links.
- Impact: BL-018 grew in scope. The fixes added a model constant, emphasis-insensitive matching, a reference allowlist with a validator check, and worktree-relative config.

### OBS-004 – Pre-existing invalid YAML in architecture.yaml
- Type: surprise
- Evidence: BL-015, commit 3c217c8
- Observation: `architecture.yaml` did not parse before this sprint because of unquoted `LOG_LEVEL`/`NODE_ENV` values.
- Interpretation: Nothing parsed the highest-precedence file in validation.
- Impact: The values were quoted, and `validate_deliverable.sh` now parses the file.

### OBS-005 – Backlog with per-item evidence kept scope visible
- Type: worked
- Evidence: `backlog.yaml` history, REQ-004 through REQ-006
- Observation: Each transition recorded a reason, turn, and evidence. Scope growth in BL-018 and the BL-006 decision were recorded as they happened.
- Interpretation: Item-level history made deviations easy to report.
- Impact: The verification report was assembled directly from the backlog.

## Partnership Review
### PART-001 – Six scoping decisions up front
- Human contribution: Decided on limit 3, an untracked index, rebase integration, the protocol-file rule, Phase 1 scope, and rebasing this branch.
- LLM contribution: A recommendation document with options and trade-offs for each decision.
- Handoff quality: effective
- Improvement: Keep presenting numbered decisions with a recommended default.

### PART-002 – Credential for compression supplied in chat
- Human contribution: Provided an API key to unblock BL-018.
- LLM contribution: Used the key only as an inline environment variable. It never wrote the key to a file, log, or commit, and checked the worktree for leaks.
- Handoff quality: mixed
- Improvement: Keys pasted into chat stay in the transcript. Prefer an `ANTHROPIC_API_KEY` that the human exports in their shell, or a secrets manager. Consider rotating the key used this sprint.

### PART-003 – Optional item decided explicitly
- Human contribution: Chose "Do it now" for BL-006.
- LLM contribution: Asked instead of deferring on its own, as the protocol requires.
- Handoff quality: effective
- Improvement: none

## Follow-up Candidates
### FOLLOW-001 – Phase 2/3 concurrency features
- Rationale: R6 overlap detection, R7 dependencies, R9 runtime isolation, and R10 archive and cleanup guards are still open.
- Suggested owner: partnership
- Priority: medium
- Related evidence: `concurrent-sprints-recommendation.md`, `implementation-plan.md` (Out of scope)

### FOLLOW-002 – Support `cancelled` in update-sprint-status
- Rationale: `cancelled` is a terminal status that frees capacity, but no tool can set it.
- Suggested owner: LLM
- Priority: medium
- Related evidence: `src/tools/update-sprint-status.ts`, `src/common/sprint-status.ts`

### FOLLOW-003 – Resolve feature/next and PR #24 against the untracked index
- Rationale: Both branches modify `planning/sprint-index.yaml`, which this sprint deletes from git.
- Suggested owner: human
- Priority: high
- Related evidence: OBS-001, commit 174d01c

### FOLLOW-004 – Run compression in CI or on every protocol change
- Rationale: A recompression that fails only when run catches decay too late.
- Suggested owner: partnership
- Priority: low
- Related evidence: OBS-003
