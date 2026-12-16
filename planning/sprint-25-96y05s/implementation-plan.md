# Implementation Plan – sprint-25-96y05s

**Title:** Concurrent Active Sprints (Phase 1)
**Status:** Awaiting human approval
**Inputs:** `concurrent-sprints-recommendation.md` (REQ-002), human decisions (REQ-003)
**Backlog:** `backlog.yaml` (20 items, BL-001 … BL-020)

---

## Objective

Allow up to three sprints to be active at once, each in its own git worktree, without the sprints corrupting shared state or conflicting with each other. This is Phase 1 of the recommendation: R1, R2, R3, R4, R5, R8, and R11.

## Human Decisions (REQ-003)

| # | Decision | Effect on plan |
|---|---|---|
| 1 | `maxActiveSprints` = **3** | Default value for the new capacity check (BL-007, BL-008). |
| 2 | Remove `sprint-index.yaml` and its backups from git | BL-003. |
| 3 | Bring branches up to date with `main` by **rebasing** | Protocol §2.8 integration step (BL-016) and this sprint's own handoff (BL-020). |
| 4 | Only one active sprint may change the protocol files at a time | Written into the protocol (BL-015, BL-016). |
| 5 | Scope = **Phase 1** | Phases 2–3 (R6 overlap detection, R7 dependencies, R9 runtime isolation, R10 archive guards) are out of scope. |
| 6 | **Rebase** this sprint's branch onto `main` | BL-001, done first so all work sits on the correct base. |

**Decision I made that needs your confirmation:** where the concurrency limit is configured. You chose the value (3) but not the location. I plan to put it in `planning/sprint-config.yaml` (`concurrency.maxActiveSprints`). If that file is missing, the default is 3. That follows the existing `planning/archive-config.yaml` pattern and works in any repository that uses sprint-mcp. `architecture.yaml` will state the *rule* (S3 with a configurable limit), not the value.

## Scope

**In scope**
- Protocol rules: replace S3 with S3 (limit) plus S3a binding, S3b isolation, and S3c shared state; amend S4, S5, and S6. Updated in `architecture.yaml`, `AGENTS-uncompressed.md`, and `CLAUDE.md`, with `AGENTS.md` recompressed.
- Remove the sprint index (and its backups) from git, and resolve it only from the main checkout.
- One project-root resolver that maps a worktree back to the main checkout.
- A repo-level advisory lock around sprint ID allocation, index updates, and worktree creation.
- `start-sprint`: structured capacity check, sprint ID allocation under the lock, worktree created from an explicit `origin/main` or `main` base, `baseCommit` recorded in the manifest.
- Index regeneration: rule for which manifest copy wins, so no sprint is listed twice.
- Sprint ID inferred from the session's working directory for tools that act on one sprint.
- `check-sprint-status`: structured list of all active sprints.
- Protocol §2.8: rebase onto the latest `main` and re-validate before handoff.
- Tests for every behavior change, including a multi-sprint integration test.

**Out of scope (Phase 2/3 follow-ups)**
- `touches` overlap detection and changelog fragments (R6, except the protocol-file rule, decision 4)
- `dependsOn` and stacked sprints (R7)
- Per-sprint ports and runtime isolation helpers (R9)
- Archive and cleanup guards for non-terminal sprints (R10)
- Listing sprints that exist only as a branch, after their worktree was removed (BL-006 is P3 and will be deferred if time runs short)

## Work Breakdown (backlog order)

Work follows the backlog order with a WIP limit of 1. Each item has its own acceptance criteria in `backlog.yaml`.

### Stage A: Fix the branch base
| ID | Pri | Item |
|---|---|---|
| BL-001 | P0 | Rebase the sprint branch onto `origin/main` and record `baseCommit` |

### Stage B: Shared-state foundations
| ID | Pri | Item |
|---|---|---|
| BL-002 | P0 | Single project-root resolver (maps a worktree to the main checkout) |
| BL-003 | P0 | Remove the sprint index and its backups from git; add them to `.gitignore` |
| BL-004 | P0 | Repo-level advisory lock utility |
| BL-005 | P0 | Locked index read–modify–write, plus the rule for which manifest copy wins |
| BL-006 | P3 | List sprints that exist only as a branch in the index (stretch goal) |

### Stage C: Concurrency in the tools
| ID | Pri | Item |
|---|---|---|
| BL-007 | P0 | `sprint-config.yaml` loader with `maxActiveSprints` (default 3) |
| BL-008 | P0 | `start-sprint` structured capacity check (replaces the substring match) |
| BL-009 | P0 | `start-sprint` sprint ID allocation under the lock (manifests + index + branches) |
| BL-010 | P0 | Worktree from an explicit `origin/main`/`main` base; record `baseCommit` |
| BL-011 | P1 | Infer the sprint ID from the working directory for tools that act on one sprint |
| BL-012 | P1 | `check-sprint-status` structured list of active sprints |
| BL-013 | P1 | Update S3 references in tool responses and the protocol phase map |
| BL-014 | P1 | Integration test: concurrent sprints end to end |

### Stage D: Protocol and documentation
| ID | Pri | Item |
|---|---|---|
| BL-015 | P1 | Update `architecture.yaml` (S3 rules, tool descriptions) |
| BL-016 | P1 | Update `AGENTS-uncompressed.md` (§2.1, §2.2, §2.2.1, §2.3.2, §2.8, §2.9) |
| BL-017 | P1 | Update `CLAUDE.md` sprint control and start procedure |
| BL-018 | P2 | Recompress `AGENTS.md` and validate it |

### Stage E: Validation and handoff
| ID | Pri | Item |
|---|---|---|
| BL-019 | P1 | `validate_deliverable.sh` |
| BL-020 | P1 | Verification, retro, learnings; rebase onto latest `main`; push |

## Technical Approach

- **Project-root resolver (BL-002).** Merge `src/common/path-utils.ts` and `src/common/project-config.ts` into one implementation. Order of precedence: `SPRINT_ROOT` first, then the parent of `git rev-parse --path-format=absolute --git-common-dir` when inside a worktree, then `process.cwd()`. Keep re-exports so existing imports keep working.
- **Lock (BL-004).** New file `src/common/repo-lock.ts`. `withRepoLock(name, fn)` creates `planning/.sprint.lock` with the `wx` flag. The file holds `{pid, host, acquiredAt, operation}`. The lock retries with backoff up to a timeout, and treats it as stale (overridable) if the PID is no longer running or it is older than 10 minutes. No new dependency is needed.
- **Index (BL-003, BL-005).** `saveSprintIndex`/`updateSprintInIndex`/`addSprintToIndex` run inside `withRepoLock('index')`. When regenerating, results are grouped by sprint ID. If the sprint isn't terminal, the copy in the worktree wins; otherwise the copy in the main checkout wins. Each group produces exactly one entry.
- **Start (BL-007 to BL-010).** Capacity = count of manifests with status not in `{complete, cancelled}`, compared against `maxActiveSprints`. Sprint numbers come from the max across manifest directories, index entries, and `git branch -a --list '*sprint-*'`. The ID is allocated and the worktree created inside the same lock. `createWorktree(path, branch, base)` runs `git fetch origin main` (failure is non-fatal and logged), then uses `origin/main`, falling back to `main`. The manifest gets `baseCommit: <sha>`.
- **Sprint inference (BL-011).** New `resolveSprintId(args)`: use the explicit argument if given, otherwise match the working directory against `.worktrees/sprint-*`. If neither works, return an error listing the active sprints.
- **Status (BL-012).** For each active sprint: id, title, status, worktree, branch, `baseCommit`, and number of commits behind `main` (`git rev-list --count <base>..main`). Exceeding capacity is reported as a warning, not as an S3 violation.

## Acceptance Criteria (sprint-level)

1. With 2 sprints active, `start-sprint` succeeds and creates a third. With 3 active, it refuses and lists them.
2. Every new sprint branch starts from `origin/main` (or `main`), whatever the main checkout has checked out, and records `baseCommit` in its manifest.
3. Two `start-sprint` calls at the same time never produce the same sprint number. This is proven by a test that races two concurrent calls.
4. `git ls-files planning | grep sprint-index.yaml` returns nothing, and running any MCP tool from inside a worktree leaves that worktree with no changes to an index file.
5. Regenerating the index never lists a sprint twice.
6. `architecture.yaml`, `AGENTS-uncompressed.md`, and `CLAUDE.md` no longer state a single-active-sprint rule. They state S3/S3a/S3b/S3c, the protocol-file rule, and the rebase step. `AGENTS.md` is recompressed and passes `compress:validate`.
7. `npm run build` and `npm test` pass, with the current 479 tests plus new ones.

## Testing Strategy

- **Unit (Jest):** each new or changed module (`repo-lock`, the resolver, index precedence, config loader, capacity check, ID allocation, worktree base, `resolveSprintId`, status formatting). Git and filesystem are mocked or use temporary directories. Tests never touch the real `planning/`.
- **Integration (Jest):** a temporary git repository with a bare `origin`. Start 3 sprints from a main checkout that's on a non-main branch, assert all of them branch from `main`, assert the 4th is refused, race two starts, regenerate the index, and check there are no duplicates.
- **Regression:** the full existing suite (479 tests) must stay green.

## Deployment Approach

None: this is an npm-distributed MCP server and no deployment happens in this sprint. `validate_deliverable.sh` runs install, build, test, the protocol-text checks, and a git-tracking check.

## Completion Handoff and PR Policy

- Push the feature branch at handoff, after rebasing onto the latest `origin/main` (decision 3).
- PR: the protocol makes it optional. Prior sprints opened PRs (#18–#24). I'll prepare the PR only if you assign it to me at handoff.

## Release Decision

No release in this sprint. Version fields are not changed.

## Dependencies and Risks

- **Pending `feature/next` work.** `feature/next` (`b68bb14`) holds manifest fixes for sprints 1, 2, 18, and 21, plus a regenerated index. After BL-001 this branch won't include that commit. If `feature/next` merges *after* this sprint, it will conflict, because it modifies `planning/sprint-index.yaml` and this sprint deletes it. The fix is to keep the deletion. If `feature/next` merges *first*, the BL-020 rebase handles it. Recommendation: open and merge a PR for `feature/next` early.
- **Sprint 24's open PR (#24)** commits an index copy too. The same resolution applies: keep the deletion.
- **This sprint changes protocol files**, so under decision 4 no other active sprint may change `AGENTS-uncompressed.md`, `AGENTS.md`, or `architecture.yaml` until this one merges.

## Definition of Done

The project-wide DoD (AGENTS-uncompressed.md §3) applies without overrides.
