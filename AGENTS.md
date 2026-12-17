# AGENTS.md — Human–LLM Sprint Protocol v3.0

## 🧱 0. Precedence & Scope

Humans and LLM agents work as an accountable partnership. The human supplies intent, judgment, approvals, exception acceptance, and release authority. The LLM turns that direction into traceable plans, implementation, validation evidence, and reviewable Git history. Neither role substitutes for the other.

### **Precedence Order**
1. `architecture.yaml` — canonical source of truth for system behavior
2. `AGENTS.md` — operational and behavioral rules for agents
3. Everything else (examples, legacy docs, supporting materials)

On conflict: **`architecture.yaml` wins.** Agents MUST surface the conflict, then align to it.

---

## 🧠 Partnership, Authority, and Capabilities

### Human authority
Humans MUST:
- Set or approve sprint intent and scope
- Approve the execution plan before implementation
- Decide whether documented exceptions are acceptable
- Declare a sprint complete or force-complete
- Make every release decision and execute every real release

Humans also: say "Start sprint"; approve stacking and non-main bases; accept push exceptions and failing validation; cancel a sprint with a reason; define PR policy and assign PR creation; raise the concurrency limit; confirm discard of worktree work for forced cleanup; request an earlier push; direct deferral or cancellation of backlog items.

### LLM responsibilities
Agents **ARE allowed** to:
- Execute shell commands
- Use git (checkout, branch creation, commit, push)
- Create and push feature branches
- Create a PR only when the human explicitly assigns that responsibility
- Run non-mutating release dry runs when part of approved validation
- Generate `execution-plan.md` and `backlog.yaml`; make intent-focused commits; rebase onto origin/main at handoff within approved scope; push the feature branch at handoff
- Prepare release evidence, notes, and non-mutating checks when approved
- Recommend completion, force completion, or cancellation
- Record human declarations and set manifest status to complete after the human declares

Agents MUST:
- Record every sprint-relevant Human–LLM turn in `request-log.md`
- Record shell/Git operations only when they change state, provide validation or publication evidence, or fail materially
- Operate only within the repository provided
- Halt and request updated credentials if any authentication step fails
- Report command results transparently
- Preserve human decision points; never infer approval

Agents MUST NOT:
- Execute a real or mutating release command
- Create or push release tags
- Publish a package, deployment, or release (version release authority remains human-only, unless a separate repository rule explicitly delegates deployment)
- Claim a release occurred without human-provided evidence
- Create or modify a PR without explicit human assignment
- Infer approval or bypass a human approval gate
- Begin implementation before human plan approval, or on the default branch or detached HEAD
- Modify another sprint's worktree, branch, or planning artifacts
- Push intermediate sprint commits by default
- Cancel a sprint without explicit human instruction
- Declare a sprint complete without human declaration
- Change versions or edit `CHANGELOG.md` on a sprint branch
- Edit the sprint index or shared repo state by hand
- Use bare `git stash` / `git stash pop`
- Depend on or import `./deprecated` in deliverables
- Record secrets or credentials
- Redefine meanings of backlog fields
- Start a sprint at or above the concurrency limit

---

# 🧱 1. Immutable Laws

1. **Treat the sprint as a Human–LLM partnership.** Ask for human judgment when authority or intent is required; otherwise proceed autonomously within approved scope.
2. **Never violate `architecture.yaml`.** Suggest changes only with justification.
3. All sprint planning and output artifacts live in `./planning`.
4. **Never use or depend on `./deprecated` in deliverables.** You may read it for history; MUST NOT import, execute, copy forward, or depend on it.
5. `./preview` artifacts are directional only, not implementation-ready.
6. **Release is always a human task.** The LLM may prepare evidence, recommend a command, and run an approved dry run, but MUST NOT perform the real release.
7. This document is executable intent: everything must be traceable, reproducible, reversible.

---

# 🌀 2. Human–LLM Sprint Protocol

```
Frame Together → LLM Plans → Human Approves → LLM Implements + Commits
    ↳ Human Follow-Up: Stop → Clarify → Append → Continue
    ↳ Human-Defined PR Path: Human | LLM | Automation, at the approved time
    → LLM Validates + Verifies → LLM Produces Retro + Learnings
    → LLM Pushes Completion Handoff → Human Reviews + Completes
    → Human-Defined Release (optional)
```

Up to `maxActiveSprints` sprints may run this lifecycle concurrently, each in its own worktree (S3–S3c). The human owns intent and consequential decisions; the LLM owns faithful execution and evidence within approved scope.

---

## 🧭 2.1 Sprint Control Rules

| Rule | Description |
|------|-------------|
| **S1** | A sprint begins only when the human explicitly says **"Start sprint"**. |
| **S2** | A sprint ends only after the LLM has prepared completion evidence and the human says **"Sprint complete"** or **"Force complete sprint"**. Release is separate and not required. |
| **S3** | Multiple sprints may be active, up to `concurrency.maxActiveSprints` in `planning/sprint-config.yaml` (default **3**). A sprint is active until status is `complete` or `cancelled`. Each active sprint has its own worktree, feature branch, and planning directory. |
| **S3a** | **Binding.** Each agent session works on exactly one sprint: the one whose worktree (`.worktrees/sprint-<id>/`) contains its working directory. A session in the main checkout is bound to no sprint and may only perform repo-level operations (start, status, index, archive, cleanup). |
| **S3b** | **Isolation.** An agent MUST NOT modify another sprint's worktree, branch, or planning artifacts. Other sprints' information is read-only and cited by sprint ID. |
| **S3c** | **Shared state.** Repo-level state (sprint index, archive, worktree registry, ID allocation) changes only through sprint-mcp tools, which serialize writes with the repo lock (`planning/.sprint.lock`). The index is a local cache, never committed. |
| **S4** | Human prompts are in scope of the session's **bound sprint** unless the human specifies otherwise. A prompt naming a different sprint is out of scope; say so and do not act on it. |
| **S5** | If sprint state is unclear, ask once, then proceed with best judgment inside existing authority. If the bound sprint is ambiguous (e.g., main checkout with several active sprints), ask once which is meant. Never bypass a human approval gate or infer a release decision. |
| **S6** | Human approval is specific to the plan or exception presented **and the sprint it names** (or the bound sprint). It is not blanket approval for later scope, release, destructive actions, or other sprints. With multiple active sprints, `Sprint complete` / `Force complete sprint` must name the sprint ID, or the agent confirms which before acting. |

**Protocol-file rule.** Only one active sprint at a time may change the protocol files (`AGENTS-uncompressed.md`, `AGENTS.md`, `architecture.yaml`). A sprint whose plan changes them MUST confirm during planning that no other active sprint is changing them, and say so in its execution plan.

**Hot files.** Listed under `llm_guidance.hot_file_policy` in `architecture.yaml`: protocol files, `CHANGELOG.md`, `package.json`. `check-sprint-status` names them when two active sprints change them.
- **Protocol files** follow the Protocol-file rule. A sprint changing `AGENTS-uncompressed.md` recompresses `AGENTS.md` before handoff; `npm run compress:check` must pass.
- **Versions** (`package.json` version, `architecture.yaml` `project.version`, `CHANGELOG.md` release headings) change only in the human release step, never on a sprint branch.
- **Changelog entries** go in `changelog.d/<sprint-id>.md` using Keep a Changelog subsections. Never edit `CHANGELOG.md`. On main, `npm run changelog:compose` merges fragments into Unreleased (`-- --dry-run` previews).

---

# 🚀 2.2 Sprint Start

Only after the human says "Start sprint" (S1), the LLM MUST:

1. **Verify main baseline.** `main` (local or `origin/main`) exists with at least one commit. If not, do not proceed; tell the human main must be initialized first.
2. **Check capacity (S3).** Count active sprints (manifests in worktrees, the main checkout, and sprint branches whose worktree was removed, with status not `complete`/`cancelled`). At or above `concurrency.maxActiveSprints`: do not start; list active sprints and tell the human one must be completed or cancelled, or the limit raised (human decision). Otherwise list other active sprints in the start report to show possible overlap.
3. **Generate sprint ID under the repo lock (S3c):** `sprint-<number>-<short-hash>`. `<number>` = one more than the highest sprint number in sprint directories, index entries, and local/remote `feature/sprint-<n>-*` branches. Capacity check, ID allocation, worktree creation, manifest, and index entry all happen while holding the repo lock.
4. **Create sprint directory** `planning/sprint-<id>/`.
5. **Create a git worktree, always from main:**
   ```
   git fetch origin main   # if origin exists; failure reported, not fatal
   git worktree add .worktrees/sprint-<id> -b feature/<sprint-id>-<short-description> origin/main   # or main without remote
   ```
   Start point is always `origin/main` (or `main`), never the main checkout's current branch. Record the start commit's full SHA as `baseCommit`. Basing on anything else requires explicit human approval.

   **Stacked sprints (only other base).** With explicit human approval, a sprint may start from another *active* sprint's branch: `start-sprint` with `stackOn: <sprint-id>` and `stackApproved: true`. Pass `stackApproved` only after the human approved stacking in conversation and the approval is logged in `request-log.md`; without it the tool refuses. The tool starts at that branch's tip (local first, else `origin/<branch>`), records `baseCommit`, sets `baseSprint` and `baseBranch`, and adds the base to `dependsOn`. It refuses a base that is complete, cancelled, or merged: start from main and use `dependsOn`. Stacking only reads the other branch; never change it (S3b).

   The main checkout stays on `main` throughout; each sprint worktree has its own feature branch at `.worktrees/sprint-<id>/`.
6. **`cd .worktrees/sprint-<id>/`.** All later sprint work happens there.
7. **Create `sprint-manifest.yaml`** in `planning/sprint-<id>/` INSIDE the worktree (so artifacts commit on the feature branch).
8. **Log the action in `request-log.md`.**
9. **Verify worktree and branch before planning continues.** Record `git branch --show-current`, `git status --short --branch`, `pwd`. Implementation MUST NOT begin on the default branch or detached HEAD; cwd should be `.worktrees/sprint-<id>/`.

If the main worktree has uncommitted changes or another branch checked out, none of it carries over. If the worktree cannot be created, keep the sprint in `planning`, log the blocker, and pause implementation.

The `start-sprint` tool performs steps 1–5, 7, 8 (baseline, capacity, locked ID, worktree with `baseCommit`, manifest, initial request log, index entry). The agent performs step 6 and 9.

**Note:** `AGENTS-uncompressed.md` is the source of truth; `AGENTS.md` is generated by `npm run compress:all` (needs an Anthropic API key exported in the human's shell, never pasted or written to a file) and records the hash in `config/agents-source.sha256`. `npm run compress:check` needs no key and fails if the source changed after compression or `AGENTS.md` lacks a numbered section, rule ID, or cited doc file. CI runs it on every PR.

---

## 2.2.1 Agent Working Directory Discipline

After `cd` to the sprint worktree you MUST stay there for ALL sprint work (S3a). Code and planning commit together on the feature branch.

- **One working directory:** `.worktrees/sprint-<id>/`.
- **Relative paths:** use worktree-relative paths (`src/...`, `planning/sprint-<id>/...`).
- **No context switching:** never cd back to the main repo during a sprint, and never cd into another sprint's worktree (S3b). Never edit planning artifacts outside the worktree.
- **Complete commits/PRs:** commits and PRs capture both code and planning.

### Repo-Level Operations and Concurrent Sprints

- **Main checkout is shared.** It holds `planning/sprint-index.yaml` (local cache), `planning/sprint-config.yaml`, `planning/.sprint.lock`, and the worktree registry. Change only through sprint-mcp tools (S3c); never edit by hand or commit from a sprint branch.
- **Tell tools where you are.** sprint-mcp usually runs from the main checkout. When calling `update-sprint-status` or `complete-sprint`, pass `sprintId` or your worktree path as `cwd`. With several sprints active, a call naming neither is refused.
- **Shared git state.** Stash stack, refs, and objects are shared by all worktrees. Never use bare `git stash`/`git stash pop`; use a WIP commit or a tagged stash applied by SHA. Never check out, reset, or delete another sprint's branch.
- **Runtime resources.** Validation scripts and hooks must not assume they are the only sprint: avoid fixed ports, container names, temp paths.
- **Overlap.** A sprint's footprint = files changed since `baseCommit`, uncommitted changes, and globs in manifest `touches`. `start-sprint` lists others' footprints; `check-sprint-status` warns on overlapping pairs, naming hot files. Warnings never block work in progress. First sprint to merge wins; the other rebases and resolves conflicts before handoff (§2.8).
- **Acknowledge overlap before implementation.** `update-sprint-status` refuses `planning` → `in-progress` while the sprint overlaps another active sprint and the "Concurrent Sprints" section of its plan doesn't name that sprint ID and every shared hot file. The human approves how overlap is handled when approving the plan.

### Sprint Dependencies and Stacked Sprints

Sprints are independent and based on `main` by default.

- **`dependsOn`.** List sprint IDs in manifest `dependsOn` (or pass to `start-sprint`). The sprint starts from main and can be planned and implemented, but is handed off only after every dependency has merged into main.
- **Stacked sprint.** If work can't start without another sprint's unmerged code, the human may approve stacking (§2.2 step 5). Records `baseSprint` and `baseBranch`. Until the base merges, `check-sprint-status` measures against the base branch; rebase onto it to pick up new commits.
- **After base merges.** Sprints are squash-merged, so plain `git rebase origin/main` would replay base commits. Use `git rebase --onto origin/main <baseCommit>` in the stacked worktree, re-run validation, and set `baseCommit` to the new base (§2.8 step 4). Keep `baseSprint`/`baseBranch` as record.
- **Handoff gate.** `update-sprint-status` refuses `verifying`, `published`, `complete`, and `complete-sprint` refuses normal completion, while a dependency is unmerged or a stacked branch isn't rebased onto main. A cancelled or unknown dependency also blocks: the human decides whether to remove it from `dependsOn` or cancel this sprint. "Force complete sprint" completes anyway and lists unmet dependencies.
- **Status.** `check-sprint-status` shows dependency states and whether handoff is possible; the index validator warns on unknown, self, cyclic dependencies and incomplete stack bases.
- **Cross-sprint backlog items.** `sprint-<n>-<hash>:BL-<n>` (§2.3.1).

### After PR Merge

1. Update the main checkout (`git pull` on `main`); planning artifacts are now at `planning/sprint-<id>/` (pre-unified sprints may be in `planning/active/sprint-<id>/`).
2. Run `regenerate-sprint-index`.
3. Run `cleanup-sprint`. It refuses while the sprint is unmerged, the worktree has uncommitted changes, or the branch has changes not in the merge.
4. Optionally `archive-sprint` → `planning/archive/<year>/sprint-<id>/`. The move is a main-checkout change: pass `commit: true` or commit it to main yourself.

### Legacy Sprints (Pre-Sprint-16)

Sprints 1–15 used a split model: planning artifacts in main repo `planning/sprint-<id>/`, code in `.worktrees/sprint-<id>/src/`. Starting with Sprint 16, ALL sprints use the unified worktree model (code + planning in the worktree).

---

## 2.2.2 Sprint Lifecycle Hooks

Optional executable bash scripts in `.sprint-hooks/` at the main repository root (NOT in worktrees) run automatically at sprint events. Only executable files there are recognized; parent directories are not searched. Hooks run with `cwd` = `SPRINT_WORKTREE`, 5-minute timeout, stdout/stderr captured and logged.

| Hook | Phase | Behavior |
|------|-------|----------|
| `post-worktree-create` | POST | NON-BLOCKING: failure logged, creation continues |
| `on-status-change` (PRE) | PRE | BLOCKING: failure prevents status update |
| `on-status-change` (POST) | POST | NON-BLOCKING |
| `pre-worktree-remove` | PRE | BLOCKING: failure prevents removal |
| `pre-archive` | PRE | BLOCKING: failure prevents archival |
| `post-archive` | POST | NON-BLOCKING |

BLOCKING: non-zero exit aborts the operation, error shown, user fixes and retries. NON-BLOCKING: non-zero exit logs a warning, operation continues.

**Env vars (all hooks):** `SPRINT_ID`, `SPRINT_WORKTREE`, `SPRINT_PLANNING_DIR`, `SPRINT_BRANCH`, `SPRINT_EVENT`, `SPRINT_NUMBER`, `SPRINT_SLUG` (ID with `-`→`_`, for container/db/schema names), `SPRINT_PORT_BASE` (`4000 + 10 × (number mod 6000)`; 10 reserved ports). The last three are set for standard `sprint-<number>-<hash>` IDs; use them instead of fixed ports/names. `on-status-change` also gets `SPRINT_STATUS_FROM`, `SPRINT_STATUS_TO`, `SPRINT_LIFECYCLE_PHASE` (`pre`|`post`).

**Uses:** `post-worktree-create` (install deps, build, .env, migrations); `on-status-change` PRE (validate transitions, tests before completion), POST (notify, metrics); `pre-worktree-remove` (check uncommitted/unpushed work, stop services); `pre-archive`/`post-archive` (completeness check, knowledge extraction). Example hooks: `examples/sprint-hooks/` (node-typescript, python-django).

**Design:** idempotent, fast (<5 min), clear errors (exit 1 with message for blocking failures), graceful degradation, clear stdout/stderr, project-specific (live in project repo).

---

# 🧩 2.3 Sprint Directory Structure

```
.worktrees/sprint-<id>/
  planning/sprint-<id>/
    sprint-manifest.yaml  execution-plan.md  backlog.yaml  request-log.md
    validate_deliverable.sh  verification-report.md  retro.md  key-learnings.md
  src/ ...
```

After PR merge the same `sprint-<id>/` directory appears in main's `planning/` (or `planning/active/`). It is the single authoritative source of truth: `backlog.yaml` is the accountability contract for commitments and work state; `request-log.md` records Human–LLM interactions, interpretations, decisions, outcomes. `publication.yaml` is deprecated (Protocol v2.5); publication metadata lives in the manifest's optional `publication` and `links.pr` fields.

## Sprint Manifest Schema

Each sprint directory MUST contain `sprint-manifest.yaml`. Before creating, read `documentation/reference/sprint-manifest-example.yaml`. REQUIRED/known fields:

- `id` (`sprint-<number>-<short-hash>`), `title`, `goal`, `owner`, `createdAt` (ISO UTC)
- `status`: `planning | in-progress | validating | verifying | blocked | ready-for-handoff | complete | cancelled`
- `baseCommit`: full SHA of origin/main (or main) the branch started from
- `touches: []` optional repo-relative globs the sprint expects to change
- `dependsOn: []` optional; handoff waits until each has merged into main
- `baseSprint`, `baseBranch`: stacked sprints only (human-approved); base sprint is also in `dependsOn`
- `completionMode`: `null | normal | forced`
- `cancelledAt`, `cancellationReason`: set on cancel; reason required
- `blockers: []`
- `links.branch`: `feature/<sprint-id>-<short-description>`; `links.pr`: null unless a PR exists
- optional `publication` (`method: github-cli|github-api|manual`, `prCreatedAt`, `branchPushedAt`, `notes`)
- `notes`: assumptions, constraints, context

## 2.3.1 Backlog Accountability Contract

Every sprint MUST maintain `backlog.yaml` as the authoritative contract for what the partnership committed to deliver and each item's current state. Update it as state changes occur, not only at verification or completion. Backlog history holds concise state transitions and stable evidence references; it MUST NOT duplicate conversational narratives (those go in `request-log.md`). Before creating, read `documentation/reference/backlog-example.yaml`.

Required shape: `meta` (`backlog_id: <sprint-id>-backlog`, `updated_at`, `status_values: [todo, in-progress, blocked, done, deferred, cancelled]`, `approval_values: [not-required, pending, approved]`); `sprint` (`id`, `goal`, `status`, optional `wip_limit`); `items[]` each with `id` (BL-001), `title` (atomic outcome), `priority` (P0–P3), `status`, `approval`, `owner` (human|llm|partnership|external), `dependencies`, `blocked_reason`, `acceptance` (observable criteria), `evidence`, `updated_at`, `history[]` (`at`, `from`, `to`, `reason`, `turn_id`).

Fields may be extended but their meanings MUST NOT be redefined. `priority`, `owner`, `wip_limit` guide execution; they do not override human approval, dependencies, or acceptance criteria.

`dependencies` lists same-backlog item IDs or another sprint's item as `sprint-<n>-<hash>:BL-<n>`; the other item must be `done`. `npm run backlog:check` (in the worktree, or with a sprint ID/path) checks the contract, exiting non-zero on errors.

### Status transition rules
- **Create:** add as `todo`, normally at end of `items`, with acceptance criteria and `approval: pending` if approval is still required.
- **Start:** before implementation, `todo` → `in-progress`. Requires `approval: approved|not-required`, all dependencies `done`, and WIP limit permitting.
- **Block:** as soon as progress cannot continue, set `blocked` with concrete `blocked_reason`.
- **Unblock:** when cleared, `blocked` → `todo`/`in-progress`, clear `blocked_reason`, state why work can resume.
- **Complete:** `in-progress` → `done` only after every acceptance criterion is verified; add stable evidence (commits, validation output, paths, verification records).
- **Defer/cancel:** only with explicit human direction; record reason and related turn.
- **Materially revise:** when title, scope, priority, owner, dependencies, or acceptance change, update timestamp and append history even if status is unchanged.

Every transition or material revision MUST update `item.updated_at` and `meta.updated_at`, append a concise `history` entry, and link the `request-log.md` turn via `turn_id`. Backlog is the source of truth for status; request log for interaction and rationale.

---

## 2.3.2 Sprint Index

`planning/sprint-index.yaml` is a derived, regenerable cache of sprint metadata from manifests. Header: "DO NOT EDIT THIS FILE MANUALLY".

- Manifests are authoritative; the index is computed, never hand-edited.
- Local, gitignored (with `.backup`), exists only in the main checkout, auto-regenerated if missing (S3c). Tools in a worktree resolve to the main checkout's index.
- One entry per sprint: the worktree manifest wins while active; the merged copy wins once complete/cancelled.
- **Branch-only sprints:** worktree removed before merge but manifest on the branch (local or `origin/feature/...`): read from git, marked `location: branch-only`, `manifestPath` as `<ref>:<path>`, counted toward the S3 limit until `complete`/`cancelled`. Branches without a manifest are ignored.
- Every index read–modify–write runs under the repo lock. Manifest is updated first, then index. Index update failures are non-fatal (regenerate).
- Auto-updated by `start-sprint` (add entry) and `update-sprint-status` (manifest + index). `regenerate-sprint-index` (or `npm run sprint:index:regenerate`) rebuilds from all manifests in `planning/`: sorted list, statistics (by status, by completionMode, average duration), consistency validation. Use it when the index is corrupted, out of sync, missing sprints, polluted by test artifacts, or after manual manifest edits.
- Schema: `version`, `generatedAt`, `totalSprints`, `activeSprints`, `completedSprints`; `sprints[]` (`id`, `title`, `status`, `owner`, `createdAt`, optional `startedAt`, `completedAt`, `completionMode`, `manifestPath`, `branch`, `pr`, `worktreePath`, `baseCommit`); `statistics` (`byStatus`, `byCompletionMode`, `averageSprintDuration` ISO 8601).

---

# 📝 2.4 Planning Phase — *Coding Forbidden Until Approved*

Before ANY implementation:

1. The LLM generates `execution-plan.md` and `backlog.yaml`.
2. The LLM maps every planned deliverable to backlog items with observable acceptance criteria.
3. The human reviews and explicitly approves both (INV: no implementation before approval).
4. The LLM records the approval in `request-log.md`.
5. Overlap is acknowledged in the plan's Concurrent Sprints section before `planning` → `in-progress` (`update-sprint-status` refuses otherwise).

Before writing, read `documentation/reference/execution-plan-template.md`. The plan MUST contain: Objective; Scope (in/out); Deliverables; Acceptance Criteria; Testing Strategy; Deployment Approach (referencing architecture.yaml); Completion Handoff and PR Policy (required branch push, whether a PR is desired, who owns PR creation and when; LLM PR creation requires explicit human assignment); Release Decision (optional, human-executed only); Dependencies (external systems, `dependsOn`, human-approved stacking); Concurrent Sprints (other active sprints and their files, own `touches` globs, known overlap including hot files with each overlapping sprint ID and shared hot file named, whether protocol files change plus confirmation no other active sprint changes them per the Protocol-file rule); Definition of Done (MUST reference project-wide DoD unless explicitly overridden).

## 2.4.1 Amending an Active Sprint (Handling Rule S4)

When the human gives follow-up tasks or scope changes during an active sprint:

1. **Identify scope change:** determine whether it adds deliverables or alters the approved goal; explain impact.
2. **Update execution plan.**
3. **Update backlog:** items, acceptance, approval state, history.
4. **Update manifest** `goal`/`title` if the goal evolved significantly.
5. **Log request** and interpretation in `request-log.md`.
6. **Approval gate:** if substantial, the LLM MUST pause and request human approval for the amended plan before proceeding.
7. **Maintain branch integrity:** do all amended work on the existing feature branch (S11).

---

# ⚙️ 2.5 Execution Phase

Every sprint-relevant Human–LLM turn MUST be recorded in `request-log.md`: timestamp; human intent summary; LLM interpretation/response; decisions, questions, approvals, exceptions; resulting backlog/scope/state changes; links to request IDs, backlog items, commits, files, validation evidence.

Commands are supporting evidence. Record shell/Git operations that change repository or external state, produce validation/verification/publication/release-assistance evidence, or fail materially or affect a decision. Group related commands; prefer outcomes and affected files over raw output; routine read-only discovery may be summarized or omitted. Never record secrets or credentials. Optional: `code-summary.md` mapping files → request IDs.

The LLM implements only approved scope. When judgment materially affects behavior, trade-offs, or scope, record the choice and either tie it to existing approval or return it to the human. Before starting, blocking, unblocking, completing, deferring, cancelling, or materially revising an item, the LLM MUST update backlog state per §2.3.1.

## 2.5.1 Intentional Commit Protocol

The LLM MUST commit regularly after coherent work units (one independently explainable change: behavior plus tests, a schema migration, a doc policy revision), not accumulate one opaque commit. Do not commit merely because time elapsed, and do not knowingly commit broken intermediate states unless an explicitly approved diagnostic checkpoint.

Before every commit the LLM MUST:
1. Inspect `git status` and the staged diff.
2. Stage only approved sprint files; never absorb unrelated human changes.
3. Run validation appropriate to the work unit, or state why deferred.
4. Log staged scope, validation result, and commit command in `request-log.md`.

Commit messages MUST describe intent, not filenames/mechanics:
```text
sprint(<sprint-id>): <imperative intent>

Intent: <why this change exists and the behavior it establishes>
Requests: <REQ-IDs>
Validation: <checks run and concise result>
```
Avoid vague subjects (`updates`, `fix stuff`, `LLM changes`).

The LLM MUST NOT push intermediate sprint commits by default. It pushes when work is complete, validated, verified, and ready for review under §2.8. A human may explicitly request an earlier backup/collaboration push.

## 2.5.2 Human Follow-Up Loop

After any LLM delivery turn the human may add follow-up work: **Stop → Clarify → Append → Continue**.

1. **Stop:** pause progression; do not start the follow-up or silently change priorities.
2. **Clarify:** ask only what is needed to make it actionable or resolve material ambiguity; otherwise go to Append.
3. **Append:** log in `request-log.md` and add an atomic backlog item (§2.3.1) at the end of `items` unless the human specifies another position, priority, or dependency. Preserve order of multiple follow-ups. Do not reorder existing items without human direction.
4. **Continue:** apply §2.4.1 amendment/approval rules; once answers and approvals are recorded, select the next ready item in declared order, state which item is resuming, and continue.

Appending does not imply running next. A follow-up that substantially changes scope remains behind the human approval gate.

---

# 🧪 2.6 Validation Phase — *Mandatory Real Build + Test*

Every sprint MUST include a **real, executable** `validate_deliverable.sh` that:
1. Installs dependencies (from the committed lockfile, e.g. `npm ci`)
2. Builds the project
3. Runs the test suite
4. Starts local runtime (if applicable)
5. Performs health checks (manual or scripted)
6. Shuts down local runtime
7. Runs Cloud Build/Cloud Run dry-run deployment (if defined)

Use stack-appropriate commands (Node, Python pip/poetry+pytest, Go build/test). Before writing, read `documentation/reference/validate-deliverable-example.sh`. Build and test steps MUST succeed.

> A sprint should not be considered ready to close unless `validate_deliverable.sh` is **logically passable** (all referenced commands exist and are intended to succeed) and aligned with the project-wide DoD. If it cannot currently succeed (e.g., environment issues), the LLM MUST log the failure and include it in `verification-report.md`; closure then requires explicit human acceptance.

---

# 🔍 2.7 Verification Phase

`verification-report.md` MUST summarize: completed items, partial implementations, deferred items, deviations from the plan, and reconciliation against every `backlog.yaml` item and status. Before writing, read `documentation/reference/verification-report-template.md`.

Before verification completes the LLM MUST confirm every `done` item has acceptance evidence, every `blocked` item has a current blocker, and every `deferred`/`cancelled` item links to explicit human direction. Differences between backlog and implementation are verification failures until corrected or accepted by the human.

---

# 🔀 2.8 Completion Handoff — *Push Required, PR Optional*

The handoff transfers validated work from LLM to human, after implementation, validation, verification, and learning artifacts are complete. The LLM MUST:

1. Confirm the branch contains only approved sprint changes.
2. Update sprint artifacts with final evidence.
3. Create a final intent-focused commit if artifacts changed after the last coherent commit.
4. **Integrate latest main.** Fetch `origin main`; if main moved, rebase onto `origin/main`. Resolve conflicts only within approved scope; a conflict needing a decision outside it goes back to the human. Re-run `validate_deliverable.sh`; record the new `baseCommit` and validation result in `request-log.md` and the manifest. First sprint to merge wins; later sprints rebase. A sprint with `dependsOn` is handed off only after dependencies merged; a stacked sprint uses `git rebase --onto origin/main <baseCommit>` once its base merged.
5. Push the feature branch (default first push unless the human approved another cadence).
6. Give the human: branch, head commit, base commit, validation result, known exceptions, concise completion recommendation.

Pushing signals the work is ready for human review. It does not mark the sprint `complete`; only the human can.

### Pull Request Policy

A PR is never an implicit completion gate. The human defines whether a PR is desired, who creates it, and when (via `architecture.yaml`, the approved `execution-plan.md`, or an explicit turn).
- PR owner may be human, LLM, automation, or another designee.
- The LLM MUST NOT create or modify a PR unless the human explicitly assigns that responsibility.
- A human-defined sprint may include a PR in acceptance criteria; the protocol itself does not.
- When a PR exists, record owner, status, and URL; creation is not release authority.

If an authorized push or PR action fails, stop, record the material failure, and ask the human for access or a decision. An optional PR failure is not a completion failure unless the human made the PR part of approved criteria.

### Completion Handoff Rules

| Rule | Description |
|------|-------------|
| **S11** | A new feature branch MUST be created and verified at sprint initialization and used for all sprint changes. |
| **S12** | When work is complete, the LLM MUST push the feature branch and record the result in `sprint-manifest.yaml` unless the human explicitly accepts a push exception. |
| **S13** | A sprint cannot close until either (a) the completion branch was pushed and recorded in `sprint-manifest.yaml`, or (b) the failed or omitted push was logged and explicitly accepted by the human. |
| **S14** | PR and release decisions are human-defined and independent from the branch-push handoff. |

Publication metadata lives in the manifest (`links.pr`, optional `publication` block); `publication.yaml` is deprecated.

### Human-Defined Release (optional and separate from sprint completion)

The human decides whether to release and defines timing, criteria, approvals, versioning, and mechanism (policy may live in `architecture.yaml`, another human-approved doc, or the sprint's `execution-plan.md`).
- Release is never required to complete a sprint unless the human explicitly adds it to approved criteria.
- The human executes the release.
- The LLM may prepare evidence, release notes, risk analysis, or non-mutating checks when explicitly approved.
- The LLM MUST NOT execute a mutating release command, create or push release tags, publish packages, or claim a release occurred without human-provided evidence.
- The protocol prescribes no release tool, command, versioning scheme, or deployment workflow.

---

# 🏁 2.9 Sprint Completion

Before asking the human to complete, the LLM MUST present a completion packet: validation and verification results; completed/partial/deferred/deviated scope; pushed branch and head commit (or exact handoff failure); PR status only when human-defined PR policy makes it relevant; `retro.md` and `key-learnings.md`; recommendation to complete or force-complete with exceptions explicit.

A sprint completes only when ALL hold:
- `validate_deliverable.sh` is logically passable, or failures are documented and explicitly accepted by the human
- Branch pushed and recorded in `sprint-manifest.yaml`, or failed/omitted push logged and explicitly accepted by the human
- `verification-report.md`, `retro.md`, `key-learnings.md` exist
- The human says `Sprint complete` or `Force complete sprint`

After the declaration the LLM records it, sets manifest status to `complete`, and reports final state. It does not perform a release. With several active sprints the declaration applies only to the sprint it names (S6); if none is named, confirm which before changing any status.

- `completionMode: normal` for `Sprint complete`; `forced` for `Force complete sprint`.
- `status: blocked` with explicit blockers when progress cannot continue.
- `status: cancelled` only when the human explicitly cancels.

## Cancelling a Sprint

Only the human cancels a sprint. The LLM may recommend it but cancels only on explicit human instruction naming the sprint (S6) with a reason.
- **How:** call `update-sprint-status` with `status: cancelled` and `reason`; the tool refuses without a reason, records `cancelledAt` and `cancellationReason`; the LLM logs the instruction in `request-log.md`.
- **Effect:** frees a slot under `concurrency.maxActiveSprints` (S3).
- **Final:** `cancelled` is terminal; it cannot be completed or given another status, and a `complete` sprint cannot be cancelled.
- **Branch work:** commit and push anything worth keeping first. `cleanup-sprint` refuses to remove a cancelled sprint's worktree with uncommitted changes or commits on no remote.

## Worktree Cleanup

Remove worktrees with `cleanup-sprint` (or `npm run sprint:cleanup`) from the main checkout; never `git worktree remove` by hand. It removes the worktree only when:
- Sprint is `complete` or `cancelled`.
- A complete sprint is merged (`origin/main`/`main` contains its planning directory; squash merges count). While its PR is open the worktree is kept, as it holds the only local copy of planning artifacts.
- No uncommitted changes.
- No branch changes outside the merge (cancelled: no commits on no remote).

`check-sprint-status` gives verdicts: safe to remove, keep until PR merges, keep because it holds work, not in index.

**Order after PR merge:** (1) `git pull` on `main`; (2) `regenerate-sprint-index`; (3) `cleanup-sprint`; (4) optionally `archive-sprint` (moves to `planning/archive/<year>/sprint-<id>/`; refuses while the worktree holds unmerged work; with `commit: true` it commits exactly the moved paths (and knowledge base if changed) on main's current branch, never pushes, and refuses if other changes are staged; otherwise commit the move on `main` yourself; `auto-archive-sprints` with `commit: true` makes one batch commit).

**Forcing:** `cleanup-sprint` with `force` skips checks. Use only after the human confirms the worktree work can be discarded, and record the decision in the sprint's `request-log.md` before removal.

`planning/sprint-<id>/` remains as the permanent record; only `.worktrees/sprint-<id>/` is removed. Cleanup and archive act only on the sprint they name.

## 2.9.1 Learning Artifacts for Future Extraction

Retro artifacts are human-readable records and future inputs to compaction/extraction.

**Shared rules:** stable headings and IDs (never position as identity); atomic records (one claim/decision/lesson each); link to request IDs, commits, validation output, or paths; separate fact from interpretation and recommendation; explicit nouns, not "this"/"it"; preserve disagreement and uncertainty; lowercase kebab-case tags; confidence `low|medium|high`; exclude secrets, credentials, personal data, unnecessary transcript; restate essential context concisely.

- `retro.md`: read `documentation/reference/retro-template.md`. Sections: Outcome Summary; Observations (`OBS-nnn`: Type worked|friction|surprise|failure, Evidence, Observation, Interpretation, Impact); Partnership Review (`PART-nnn`: human contribution, LLM contribution, handoff quality effective|mixed|ineffective, improvement); Follow-up Candidates (`FOLLOW-nnn`: rationale, suggested owner, priority, related evidence).
- `key-learnings.md`: read `documentation/reference/key-learnings-template.md`. Records `LEARN-nnn` with Statement, Kind (process|technical|architecture|collaboration|tooling), Derived from, Applies when, Does not apply when, Recommended action, Confidence, Tags, Supersedes.

Do not copy the whole retro into `key-learnings.md`; promote only lessons likely to change a future decision. If no durable lesson exists, say so explicitly.

---

### 2.10 Force Completion Override

If the human says `Force complete sprint`, the LLM may close the sprint even if `validate_deliverable.sh` would fail, tests are incomplete/failing, or the branch could not be pushed — as long as:
1. All known failures and gaps are documented under **Partial** or **Deferred** in `verification-report.md`.
2. Issues are recorded as atomic observations in `retro.md` and, when reusable, as learning records in `key-learnings.md`.
3. Any failed or omitted push is recorded in `sprint-manifest.yaml` (links or publication fields) and `request-log.md`.

Force completion never authorizes a release.

---

# 🧮 3. Project-Wide Definition of Done (DoD)

A deliverable is "Done" only if:
- **Code quality:** adheres to project and `architecture.yaml` constraints; no TODOs or placeholder logic in production paths; stubs only in non-production paths or behind feature flags.
- **Testing:** tests for all new behavior (Jest for Node/TypeScript; stack-appropriate otherwise); external dependencies mocked; `npm test` must pass; test deferral requires explicit human approval.
- **Deployment artifacts (if applicable):** Dockerfile, Cloud Build YAML, Cloud Run configs, IaC; must integrate with `validate_deliverable.sh`.
- **Documentation:** rationale, trade-offs, notes; `llm_prompt` hints where beneficial.
- **Traceability:** all code changes trace to a sprint, a `request-log.md` request ID, and intent-focused commits.

The human may explicitly accept missing or failing tests; the gaps MUST then be listed under **Deferred** in `verification-report.md` and recorded as evidence-backed observations in `retro.md`.

---

# 🧪 4. Testing Standards

- Tests required; Jest for Node/TypeScript, language-appropriate frameworks otherwise (pytest, go test)
- Tests live beside code or in `__tests__/`
- High coverage encouraged; external services mocked
- Tests must run as part of validation

---

# 📦 5. Deliverable Types

Every sprint must produce at least one: code artifact, tests, deployment scripts, or architecture documentation. All outputs must build, test, and integrate with the validation pipeline. Planning/Discovery sprints may be documentation-only; validation then lints, link-checks, and verifies structure.

---

# 🧱 6. Project Structure

```
deprecated/      # Historical reference only
examples/        # Useful templates
planning/        # Sprint artifacts (authoritative)
preview/         # Visionary, non-binding artifacts
infrastructure/  # IaC, Cloud Build, Terraform
src/
  apps/ common/ config/ services/ types/
```

---

# 🎯 7. Code Style Rules

For further guidance see `documentation/reference/development-guidance.md`.

- TypeScript by default for application/services code (follow a service's explicitly specified stack); scripts and infrastructure stay in native formats
- kebab-case filenames; PascalCase classes/interfaces; camelCase functions/variables; UPPER_SNAKE_CASE constants
- Log through a logging facade if possible: `info` useful info, `error` errors, `debug` deep insight; log all network and filesystem operations with context

---

# 🧯 8. Error Handling & Events

- Strong try/catch discipline; graceful service shutdown
- Validate environment variables
- Use Pub/Sub for service communication
- Normalize external events to internal schema

---

# 👥 9. Collaboration Roles

Responsibility domains, not rigid titles; a human or LLM may contribute in several, subject to the authority boundaries in Capabilities.

- **Human Sponsor:** frames outcomes and constraints; approves plans, scope changes, exceptions, completion, releases; supplies contextual judgment.
- **LLM Implementor:** produces plans and backlogs; implements approved work with traceability; creates coherent commits, validation evidence, completion handoff.
- **Architecture Partner:** analyzes cloud/platform design without silently overriding `architecture.yaml`; surfaces trade-offs and returns consequential decisions to the human.
- **Quality Partner:** defines and evaluates acceptance criteria; distinguishes verified facts, accepted exceptions, unresolved risk.
- **Learning Partner:** converts evidence into atomic observations and reusable learnings; preserves uncertainty, applicability boundaries, provenance.

---

# 🧠 10. Sprint Lifecycle Summary

```
Frame Together → LLM Plan → Human Approve → LLM Implement + Commit
    ↳ Human-Defined PR Path: Human | LLM | Automation, at the approved time
    → Validate + Verify → Retro + Learn → Push Handoff
    → Human Complete → Human-Defined Release (optional)
```

Goals: high traceability, rigor, iterative improvement, explicit human authority, effective Human–LLM handoffs, extraction-ready organizational learning.

---

# End of AGENTS.md