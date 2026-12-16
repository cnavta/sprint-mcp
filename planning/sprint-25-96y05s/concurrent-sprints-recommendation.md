# Recommendation: Concurrent Active Sprints

**Sprint:** sprint-25-96y05s · **Request:** REQ-002 · **Date:** 2026-12-16 · **Status:** Draft for human review
**Source analyzed:** `AGENTS-uncompressed.md` (Human–LLM Sprint Protocol v3.0) and the `sprint-mcp` tools in `src/`

---

## 1. Summary

The protocol is already set up for running sprints side by side. Since Sprint 16, every sprint has its own git worktree, its own feature branch, and its own planning directory on that branch. What prevents concurrency is one rule (**S3**: "Only one sprint may be active at a time") and a handful of assumptions built on top of it. They fall into five areas:

1. **Shared mutable state.** `planning/sprint-index.yaml` and its `.backup` are committed to git and are rewritten by every MCP tool call. With two or more sprints, they cause merge conflicts and lost updates.
2. **Sprint identity.** Sprint numbers are assigned as *max number found on disk + 1*. Two sprints starting at the same time can get the same number, and a sprint whose worktree has been removed but whose PR is unmerged is invisible to that scan.
3. **Branch base.** `createWorktree` runs `git worktree add <path> -b <branch>` with no start point, so the new branch starts from whatever is checked out in the main checkout. That's not necessarily `main`, despite §2.2's claim that sprints start "from the main branch baseline". This sprint shows the problem: it was branched from `feature/next`.
4. **Context resolution.** Rule S4 ("prompts belong to the sprint") assumes there is only one sprint for a prompt to belong to.
5. **Integration.** Nothing coordinates two sprints that change the same files, or the same version and changelog.

**Recommendation:** Replace S3 with a set of rules that bind each session to one sprint, keep sprints isolated from each other, and limit how many can be active at once. Turn the sprint index into a local cache that isn't committed. Make branch base, numbering, and index writes safe when sprints run concurrently. Add an "integrate with latest `main`" step to the completion handoff. The work can be split into three phases (§6), and phase 1 alone is enough to allow concurrent sprints safely.

---

## 2. Current-State Analysis

### 2.1 Single-sprint assumptions in the protocol

| Section | Current text / behavior | Concurrency impact |
|---|---|---|
| §2.1 **S3** | "Only one sprint may be active at a time." | The rule to replace. |
| §2.1 **S4** | Human prompts about this repo are in sprint scope. | Doesn't say *which* sprint a prompt belongs to. |
| §2.1 **S5** | Ask once if sprint state is unclear. | Still applies, but "unclear" now includes "which sprint". |
| §2.1 **S6** | Approval is specific to the plan presented. | Needs to name the sprint, so approving sprint A can't be read as approving sprint B. |
| §2.2 step 2 | Refuse to start if any manifest is not `complete`. | Blocks concurrency outright. |
| §2.2 step 3 | `sprint-<number>-<hash>` with no allocation rule. | Numbering isn't safe when two sprints start at once (see §2.2 below). |
| §2.2 step 5 / ¶146 | "Sprint worktree starts clean from the main branch baseline." | The tooling doesn't do this; the branch comes from the main checkout's current `HEAD`. |
| §2.2.1 | "Never cd back to main repository during sprint." | Good for isolation. Needs a defined exception for repo-level operations (index, archive, cleanup). |
| §2.2.2 | Hooks live in the main repository root; `cwd` = worktree. | Hooks run per sprint; examples assume fixed ports and services. |
| §2.3.2 | The index is "derived, regenerable", yet `planning/sprint-index.yaml` is committed. | Every branch carries its own diverging copy, so merges conflict. |
| §2.5.1 | "Stage only approved sprint files." | Still correct. The tooling leaves index edits uncommitted in the main checkout, so humans keep finding stray diffs (seen at the start of this session). |
| §2.6 | `npm run local` / health checks / `local:down`. | Fixed ports and shared local services collide between worktrees. |
| §2.8 | Push the branch; PR optional. | No step to integrate with `main` changes made by sprints that merged in the meantime. |
| §2.9 | Worktree cleanup from the main checkout. | Safe per sprint, but cleanup and archive tools must only ever act on the named sprint. |
| Archive (CLAUDE.md) | Auto-archive by age or count. | Must never archive a sprint that is not `complete`, and must run only from the main checkout. |

### 2.2 Single-sprint assumptions in the `sprint-mcp` tools

| Location | Behavior | Problem |
|---|---|---|
| `src/tools/start-sprint.ts:181-196` | Calls `check-sprint-status`; refuses if the text contains `active sprint(s):`. | This is how S3 is enforced, and it works by matching a substring of formatted output, which breaks easily. |
| `src/tools/start-sprint.ts:76-143` (`getNextSprintNumber`) | Max of numbers found in `.worktrees/`, `planning/active/`, `planning/archive/*/` + 1. | Two concurrent starts can read the same max. A sprint with a removed worktree and an unmerged PR (sprint 24 today if its worktree were removed) isn't counted, so its number can be reused. |
| `src/common/git-utils.ts:195-205` (`createWorktree`) | `git worktree add "<path>" -b "<branch>"` with no start point. | Branches from the main checkout's `HEAD`, not `main` / `origin/main`. |
| `src/common/sprint-index-manager.ts:100-135` (`saveSprintIndex`) | Backup → write temp → rename. | Each write is atomic, but the *read–modify–write* cycle has no lock, so two tools running at the same time can overwrite each other's update. |
| `regenerate-sprint-index` | Scans both the main checkout and `.worktrees/`. | Listed a sprint twice when the same manifest existed in both places (sprint 21 earlier this session). It needs a rule for which copy wins. |
| `src/common/path-utils.ts` / `project-config.ts` | Project root = `SPRINT_ROOT` or `process.cwd()`. | Two copies of `getProjectRoot` / `getPlanningDir` exist. If an agent runs a tool from inside a worktree without `SPRINT_ROOT`, the "project root" becomes the worktree, which has its own copy of `planning/` and its own index. |
| `update-sprint-status`, `complete-sprint`, `archive-sprint`, `cleanup-sprint` | Already take a `sprintId` argument. | Good: these are already addressed by sprint ID. Mostly their messages and guards need changing. |

### 2.3 What already works

- **Worktree per sprint** (§2.2 step 5). Working directories are already isolated.
- **Planning artifacts on the feature branch** (§2.2.1, the unified model). Two sprints never edit the same planning files.
- **Manifests are the source of truth and the index is derived** (§2.3.2). This makes it possible to stop committing the index.
- **Tools addressed by `sprintId`**. Most tools don't need a notion of "the current sprint".
- **Hooks receive `SPRINT_ID` / `SPRINT_WORKTREE`**. This gives a natural way to isolate each sprint's runtime.

---

## 3. Design Principles

1. **One session, one sprint.** An agent session is bound to exactly one sprint, and that binding comes from its working directory. The protocol stays simple from any single agent's point of view.
2. **A sprint owns only its own files.** A sprint writes only inside its own worktree. Repo-wide state (index, archive, worktree registry) changes only through MCP tools running against the main checkout.
3. **Shared state is derived, local, and locked.** Anything shared across sprints is either recomputed from manifests or written under a lock. It's never merged through git.
4. **Integration is explicit.** Concurrent sprints integrate through `main`, one merge at a time. Each sprint re-validates against the latest `main` before handoff.
5. **Human attention is limited.** Concurrency is capped by a human-set limit, and every approval names the sprint it applies to.

---

## 4. Recommendations

### R1. Replace S3 with sprint-binding and isolation rules (protocol, §2.1)

Replace S3 with:

| Rule | Proposed text |
|---|---|
| **S3** | Multiple sprints may be active at the same time, up to the human-defined limit `maxActiveSprints` (default **3**, configured in `planning/sprint-config.yaml` or `architecture.yaml`). Each active sprint has its own worktree, feature branch, and planning directory. |
| **S3a – Binding** | Every agent session works on exactly one sprint. The bound sprint is the one whose worktree contains the session's working directory. A session in the main checkout is bound to no sprint and may only run repo-level operations (start, status, index, archive, cleanup). |
| **S3b – Isolation** | An agent MUST NOT modify another sprint's worktree, branch, or planning artifacts. Cross-sprint information is read-only and must be cited by sprint ID. |
| **S3c – Shared state** | Repo-wide state (`sprint-index.yaml`, archive, worktree registry) changes only through MCP tools, which serialize writes. |

Amend existing rules:

- **S4:** "…are included in the scope of the session's **bound sprint** unless the human specifies otherwise. A prompt that names a different sprint is out of scope for this session; the agent says so and does not act on it."
- **S5:** add "If the bound sprint is ambiguous (for example, a session in the main checkout while several sprints are active), ask once which sprint is meant."
- **S6:** add "Approvals and completion declarations apply only to the sprint they name or to the session's bound sprint. When more than one sprint is active, the human's `Sprint complete` / `Force complete sprint` must name the sprint ID, or the agent confirms which one is meant."

### R2. Rewrite Sprint Start (§2.2) for concurrency

- **Step 2** becomes: *Check capacity.* Count non-terminal sprints (status not in `complete`, `cancelled`). If the count is at or above `maxActiveSprints`, refuse and list the active sprints. Otherwise list the other active sprints in the start response so the human can see possible overlap. Implementation: replace the substring match in `start-sprint.ts:185` with a structured count from the index or a manifest scan.
- **Step 3** becomes: *Allocate the sprint ID under a repo lock* (see R4). The number is `max(numbers from manifests, index, local and remote branches named feature/sprint-N-*) + 1`. The hash keeps IDs unique even if a number is ever reused; the number only indicates order.
- **Step 5** becomes: *Create the worktree from an explicit base:* `git fetch origin main` (if a remote exists), then `git worktree add .worktrees/sprint-<id> -b <branch> origin/main` (or `main` if there's no remote). Record the base commit SHA in the manifest as `baseCommit`. A different base, such as stacking on another sprint, needs explicit human approval and a `dependsOn` entry (R7).
- **New step:** run the `post-worktree-create` hook so each worktree gets its own dependencies (`npm ci`). `node_modules` is never shared between worktrees.

### R3. Make the sprint index a local cache that isn't committed (§2.3.2)

This is the most important change. The protocol already calls the index a "derived, regenerable cache", but it's committed, so every sprint branch carries its own copy and every PR touches it.

- Add `planning/sprint-index.yaml`, `planning/sprint-index.yaml.backup`, and `*.tmp` to `.gitignore`, then `git rm --cached` them once.
- The index lives **only in the main checkout** (resolved through `SPRINT_ROOT` or the git common directory, never a worktree's `planning/`). Tools rebuild it lazily when it's missing or stale.
- **Rule for which manifest copy wins during a scan:** for each sprint ID, use the worktree manifest while the sprint is not terminal, and the copy in the main checkout's `planning/` once it's merged. Never list a sprint twice. This fixes the sprint-21 duplicate seen earlier.
- Make the index aware of git branches, so sprints whose worktree is gone but whose branch or PR is unmerged (like sprint 24's situation) still appear, marked `location: branch-only`.
- Unify `getProjectRoot` / `getPlanningDir` (two copies, in `path-utils.ts` and `project-config.ts`) into one resolver. When called from inside a worktree, it resolves to the **main** checkout using `git rev-parse --git-common-dir`. Then an agent running a tool from its worktree can't accidentally create a second index.

*Alternative considered:* committed per-sprint index fragments (`planning/index.d/<sprint-id>.yaml`) avoid merge conflicts but duplicate the manifest. Rejected because the manifest already *is* the per-sprint record.

### R4. Serialize repo-level writes (tooling)

- Add a simple advisory lock (`planning/.sprint.lock`, created with `O_EXCL`, holding PID and timestamp, with stale-lock timeout) around: ID allocation + worktree creation, index read–modify–write, archive, and cleanup. Concurrent MCP calls from different sessions then queue instead of overwriting each other's updates.
- Keep the existing temp-file + rename for atomic writes; the lock adds safety across the whole read–modify–write cycle.

### R5. Make tools explicit about which sprint they act on (tooling)

- Wherever `sprintId` is optional, infer it from the session's working directory (S3a). If inference fails and more than one sprint is active, return an error listing the active sprints instead of guessing.
- `check-sprint-status` returns a table of all active sprints: ID, title, status, worktree path, branch, base commit, commits behind `main`, and any declared overlap (R6).
- Every tool response names the sprint ID it acted on in its first line, so a human watching several sessions can tell them apart.
- `cleanup-sprint` and `archive-sprint` refuse to act on a non-terminal sprint, and the bulk modes (`auto-archive-sprints`) skip any sprint that has a live worktree.

### R6. Declare and detect overlap between sprints (planning, §2.4)

- Add a **"Concurrency & Overlap"** section to the required `execution-plan.md` contents: the other active sprints at planning time, the files and areas this sprint expects to change, and any known overlap.
- Add an optional manifest field `touches: [glob, …]` (for example `["src/tools/start-sprint.ts", "AGENTS-uncompressed.md"]`). `check-sprint-status` warns when the `touches` lists of two active sprints overlap, or when their actual diffs against `baseCommit` overlap.
- **Hot files** that nearly every sprint changes need a policy:
  - `AGENTS-uncompressed.md` / `AGENTS.md`: only one active sprint at a time may change the protocol. Recompressing `AGENTS.md` happens in that sprint or as a follow-up.
  - `CHANGELOG.md`: sprints write changelog fragments (`changelog.d/<sprint-id>.md`); the human release step combines them.
  - Version fields (`architecture.yaml` `project.version`, `package.json`): never changed in a sprint; only the human release step changes them. This already fits Immutable Law 6.

### R7. Allow sprint dependencies only with explicit approval (§2.4, manifest)

- Optional manifest field `dependsOn: [sprint-id]`. By default, sprints are independent and based on `main`.
- Stacking (branching from another sprint's branch) requires human approval, records `baseCommit` on that branch, and blocks the dependent sprint's handoff until the sprint it depends on has merged and the dependent branch has been rebased onto `main`.
- Backlog items may depend on another sprint's items (`dependencies: ["sprint-26-abc123:BL-002"]`). The "Start" rule in §2.3.1 (dependencies must be `done`) then applies across sprints.

### R8. Add an integration step to the completion handoff (§2.8)

Insert before "Push the feature branch":

> **Integrate with latest main.** Fetch `main`. If `main` has moved past `baseCommit`, rebase or merge onto it (rebase by default for unpublished branches; merge once the branch has been pushed or shared). Resolve conflicts within approved scope, re-run `validate_deliverable.sh`, and record the new base and validation result in `request-log.md` and the manifest. If a conflict needs a decision outside approved scope, stop and return it to the human.

This makes "first to merge wins, later sprints re-validate" the standing policy, and keeps every PR mergeable on its own.

### R9. Isolate each sprint's runtime (§2.6, §2.2.2)

- `validate_deliverable.sh` and hooks must not assume fixed ports, container names, database names, or temp paths. Pass `SPRINT_PORT_BASE` (derived from the sprint number, for example `4000 + 10 × N`) and `SPRINT_SLUG` to hooks and the validation script. Name local resources with `SPRINT_ID`.
- The Jest suite must not write into the shared main checkout's `planning/`. Tests already use temporary directories; make that a rule in §4 (Testing Standards).
- Forbid bare `git stash` in sprint work, because the stash stack is shared by all worktrees. Use a WIP commit or a tagged stash applied by SHA.

### R10. Update completion, cleanup, and archive (§2.9, archive system)

- Completion is declared per sprint (S6 amendment). The manifest gains `completedAt` and `completionMode` (sprints 1, 2, and 21 were missing these until today's index cleanup, which shows the fields need to be validated).
- Cleanup order: PR merged → `regenerate-sprint-index` in the main checkout (which now finds the merged copy) → `cleanup-sprint` removes the worktree → optional archive. A sprint whose PR is still open keeps its worktree (sprint 24's current state is the correct example).
- Auto-archive only considers `complete` sprints whose manifest is present in the main checkout.

### R11. Update documentation and supporting files

- Update `AGENTS-uncompressed.md` (source of truth) according to R1–R10, then recompress `AGENTS.md`.
- Update `CLAUDE.md`'s "Sprint Control Rules" and "Sprint Start Procedure", which still describe S3 and a `git checkout -b` flow that's older than the worktree model.
- Add a short guide, "Running sprints in parallel" (two sessions, two worktrees, what to do when they overlap), to the NUX documentation started in sprints 23 and 24.

---

## 5. Risks and Trade-offs

| Risk | Mitigation |
|---|---|
| More merge conflicts as sprints run in parallel. | R6 overlap detection, hot-file policy, and R8 integration before handoff. |
| The human approves the wrong sprint's plan. | S6 amendment: approvals name the sprint; the agent confirms when ambiguous. |
| Reviewing several sprints at once overloads the human. | `maxActiveSprints` (default 3) is set by the human. |
| Removing the index from git loses history of the index. | The index is derived; manifests (committed) keep the full history. |
| Stale lock blocks every tool. | Lock records PID and time; stale-lock timeout plus a `--force-unlock` escape hatch. |
| Number gaps or out-of-order completion confuse metrics. | Numbers show start order only; durations are computed from `createdAt`/`completedAt`. |
| Existing in-flight branches (for example sprint 24) carry the committed index. | Do a one-time migration in this sprint; R3's scan rules handle both copies during the transition. |

---

## 6. Suggested Phasing

**Phase 1: Minimum safe concurrency (recommended scope for this sprint)**
R1 (rules), R2 (capacity check, explicit `origin/main` base, `baseCommit`), R3 (stop committing the index, main-checkout resolver, rule for which copy wins), R4 (lock), R5 (sprint inference + structured status), R8 (integrate-before-handoff), R11 (protocol + CLAUDE.md updates and `AGENTS.md` recompression). Tests for each tool change.

**Phase 2: Overlap awareness**
R6 (`touches`, overlap warnings, hot-file policy, changelog fragments) and R10 (archive and cleanup guards).

**Phase 3: Advanced coordination**
R7 (stacked sprints and dependencies across sprints) and R9 (runtime port and resource isolation helpers in hooks).

---

## 7. Decisions for the Human

1. **Concurrency limit:** default `maxActiveSprints` value (recommended: 3) and where it's configured (`planning/sprint-config.yaml` vs `architecture.yaml`).
2. **Index in git:** approve removing `planning/sprint-index.yaml` and its backup from version control (R3).
3. **Integration strategy:** rebase (recommended before first push) vs merge from `main` during handoff (R8).
4. **Protocol hot file:** approve "only one active sprint may change `AGENTS-uncompressed.md` at a time" (R6).
5. **Sprint scope:** confirm Phase 1 as this sprint's scope, with Phases 2–3 as follow-up sprints.
6. **Branch base for this sprint:** sprint-25 was created from `feature/next` (commit `b68bb14`), not `main`. Either merge `feature/next` first, or rebase this branch onto `main` before handoff.
