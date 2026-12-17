# AGENTS.md — Human–LLM Sprint Protocol v3.0

## 0. Precedence & Scope

Humans and LLM agents work as an accountable partnership. The human supplies intent, judgment, approvals, exception acceptance, and release authority. The LLM turns that into traceable plans, implementation, validation evidence, and reviewable Git history. Neither role substitutes for the other.

Precedence: 1. `architecture.yaml` (canonical system behavior) → 2. `AGENTS.md` → 3. everything else.
On conflict **`architecture.yaml` wins**. Agents MUST surface the conflict, then align to it.

---

## Partnership, Authority, and Capabilities

**Human MUST:** set/approve sprint intent and scope; approve the execution plan before implementation; decide whether documented exceptions are acceptable; declare a sprint complete or force-complete; make every release decision and execute every real release.

**Human may also:** say "Start sprint"; cancel a sprint with a reason; direct deferral/cancellation of backlog items; define PR policy and assign PR creation; approve basing a sprint on anything other than main; raise `maxActiveSprints`; confirm worktree work can be discarded for forced cleanup; request earlier backup/collaboration pushes; accept push exceptions or validation failures.

**Agents ARE allowed to:**
- Execute shell commands
- Use git (checkout, branch creation, committing, pushing); create and push feature branches
- Create a PR only when the human explicitly assigns that responsibility
- Run non-mutating release dry runs when part of approved validation
- Prepare release evidence, notes, and risk analysis when approved
- Generate `execution-plan.md` and `backlog.yaml`
- Implement approved scope and commit after coherent work units
- Push the feature branch at completion handoff
- Rebase onto origin/main and resolve conflicts within approved scope
- Recommend cancellation or completion
- Record completion and set manifest status `complete` after the human's declaration

**Agents MUST:**
- Record every sprint-relevant Human–LLM turn in `request-log.md`
- Record shell/Git operations only when they change state, give validation/publication evidence, or fail materially
- Operate only within the repository provided
- Halt and request updated credentials if authentication fails
- Report command results transparently
- Preserve human decision points rather than inferring approval

**Agents MUST NOT:**
- Execute a real or mutating release command
- Create or push release tags
- Publish a package, deployment, or release (version release authority remains human-only unless a separate repository rule explicitly delegates deployment)
- Claim a release occurred without human-provided evidence
- Create or modify a PR without explicit human assignment, or make a PR an implicit completion gate
- Infer approval or bypass a human approval gate
- Begin implementation before human approval of the plan, or on the default branch/detached HEAD
- Modify another sprint's worktree, branch, or planning artifacts
- Declare a sprint complete, force-complete, or cancelled without human instruction
- Push intermediate sprint commits by default
- Implement outside approved scope
- Change version values on a sprint branch or edit `CHANGELOG.md` in a sprint
- Manually edit the sprint index or repo-level shared state
- Use bare `git stash` / `git stash pop`
- Run `git worktree remove` by hand
- Use or depend on `./deprecated` in deliverables
- Record secrets or credentials
- Defer or cancel backlog items without explicit human direction

---

# 1. Immutable Laws

1. Treat the sprint as a Human–LLM partnership. Ask for human judgment when authority or intent is required; otherwise proceed autonomously within approved scope.
2. Never violate `architecture.yaml`. Suggest changes only with justification.
3. All sprint planning and output artifacts live in `./planning`.
4. Never use or depend on `./deprecated` in deliverables. It may be read for history, but MUST NOT be imported, executed, copied forward, or depended on.
5. `./preview` artifacts are directional only, not implementation-ready.
6. Release is always a human task. The LLM may prepare evidence, recommend a command, and run an approved dry run, but MUST NOT perform the real release.
7. This document is executable intent: everything must be traceable, reproducible, reversible.

---

# 2. Human–LLM Sprint Protocol

```
Frame Together → LLM Plans → Human Approves → LLM Implements + Commits
    ↳ Human Follow-Up: Stop → Clarify → Append → Continue
    ↳ Human-Defined PR Path: Human | LLM | Automation, at the approved time
    → LLM Validates + Verifies → LLM Produces Retro + Learnings
    → LLM Pushes Completion Handoff → Human Reviews + Completes
    → Human-Defined Release (optional)
```

Up to `maxActiveSprints` sprints run this lifecycle concurrently, each in its own worktree (S3–S3c). The human owns intent and consequential decisions; the LLM owns faithful execution and evidence within approved scope.

## 2.1 Sprint Control Rules

| Rule | Description |
|---|---|
| **S1** | A sprint begins only when the human explicitly says **"Start sprint"**. |
| **S2** | A sprint ends only after the LLM has prepared completion evidence and the human says **"Sprint complete"** or **"Force complete sprint"**. Release is separate and not required. |
| **S3** | Multiple sprints may be active, up to `concurrency.maxActiveSprints` in `planning/sprint-config.yaml` (default **3**). A sprint is active until status is `complete` or `cancelled`. Each active sprint has its own worktree, feature branch, and planning directory. |
| **S3a** | **Binding.** Each agent session works on exactly one sprint: the one whose worktree (`.worktrees/sprint-<id>/`) contains the session's working directory. A session in the main checkout is bound to no sprint and may only do repo-level operations (start, status, index, archive, cleanup). |
| **S3b** | **Isolation.** An agent MUST NOT modify another sprint's worktree, branch, or planning artifacts. Other-sprint information is read-only and cited by sprint ID. |
| **S3c** | **Shared state.** Repo-level state (sprint index, archive, worktree registry, sprint ID allocation) changes only through sprint-mcp tools, which serialize writes with the repo lock (`planning/.sprint.lock`). The sprint index is a local cache and is never committed. |
| **S4** | Human prompts are in scope of the session's **bound sprint** unless the human specifies otherwise. A prompt naming a different sprint is out of scope; the agent says so and does not act on it. |
| **S5** | If sprint state is unclear, ask once, then proceed with best judgment inside existing authority. If the bound sprint is ambiguous (e.g., main checkout with several active sprints), ask once which sprint. Never bypass a human approval gate or infer a release decision. |
| **S6** | Human approval is specific to the plan/exception presented **and the sprint it names** (or the bound sprint). It is not blanket approval for later scope, release, destructive actions, or other sprints. With multiple active sprints, `Sprint complete` / `Force complete sprint` MUST name the sprint ID, or the agent confirms which sprint before acting. |

**Protocol-file rule.** Only one active sprint at a time may change protocol files (`AGENTS-uncompressed.md`, `AGENTS.md`, `architecture.yaml`). A sprint whose plan changes them MUST confirm in planning that no other active sprint does, and say so in its execution plan.

**Hot files** (listed in `architecture.yaml` `llm_guidance.hot_file_policy`: protocol files, `CHANGELOG.md`, `package.json`); `check-sprint-status` names them when two active sprints change them:
- Protocol files follow the Protocol-file rule. A sprint changing `AGENTS-uncompressed.md` recompresses `AGENTS.md` before handoff; `npm run compress:check` must pass. (`AGENTS-uncompressed.md` is the source of truth; `npm run compress:all` needs an Anthropic API key exported in the human's shell, never pasted into chat or written to a file.)
- Versions (`package.json`, `architecture.yaml` `project.version`, `CHANGELOG.md` release headings) change only in the human release step, never on a sprint branch.
- Changelog entries go in `changelog.d/<sprint-id>.md` using Keep a Changelog subsections. On main, `npm run changelog:compose` merges fragments into Unreleased.

## 2.2 Sprint Start

On "Start sprint" (S1), the LLM MUST, in order:

1. **Verify main baseline.** `main` (local or `origin/main`) exists with at least one commit. Otherwise do not proceed; notify the human that main must be initialized.
2. **Check capacity (S3).** Count active sprints (manifests in worktrees, main checkout, and sprint branches whose worktree was removed, status not `complete`/`cancelled`). At or above `concurrency.maxActiveSprints`: do not start; list active sprints and tell the human one must be completed/cancelled or the limit raised (human decision). Otherwise list other active sprints in the start report.
3. **Generate sprint ID under the repo lock (S3c):** `sprint-<number>-<short-hash>`. `<number>` = one more than the highest sprint number among sprint directories, index entries, and local/remote `feature/sprint-<n>-*` branches. Capacity check, ID allocation, worktree creation, manifest, and index entry all happen under the repo lock.
4. **Create** `planning/sprint-<id>/`.
5. **Create a git worktree, always from main:**
   ```
   git fetch origin main   # if origin exists; failure reported, not fatal
   git worktree add .worktrees/sprint-<id> -b feature/<sprint-id>-<short-description> origin/main   # or main without remote
   ```
   Never base on the main checkout's current branch. Record the start commit's full SHA as `baseCommit`. Any other base requires explicit human approval. The main checkout stays on `main`; uncommitted changes there are not carried over.
6. **`cd .worktrees/sprint-<id>/`.** All subsequent sprint work happens there.
7. **Create `sprint-manifest.yaml`** in `planning/sprint-<id>/` INSIDE the worktree (so artifacts are committed on the feature branch). See Sprint Manifest Schema.
8. **Log the action in `request-log.md`.**
9. **Verify worktree and branch before planning continues:** record `git branch --show-current`, `git status --short --branch`, `pwd`. Implementation MUST NOT begin on the default branch or detached HEAD.

If worktree creation fails, keep the sprint in `planning`, log the blocker, and pause implementation.

The `start-sprint` tool performs steps 1–5, 7, 8 (and index entry); the agent performs step 6 and 9.

### 2.2.1 Agent Working Directory Discipline

After `cd` to the worktree, you MUST remain there for ALL sprint work (S3a). Code and planning artifacts are committed together on the feature branch.

- Use worktree-relative paths (`src/...`, `planning/sprint-<id>/...`).
- Never `cd` back to the main repo during a sprint, never edit planning artifacts outside the worktree, and never `cd` into another sprint's worktree (S3b).
- `git commit` captures code and planning together; the PR (if any) merges both.
- Legacy sprints 1–15 used a split model (planning in main repo); sprint 16+ always uses the unified worktree model.

**Repo-level operations and concurrent sprints:**
- **Main checkout is shared:** holds `planning/sprint-index.yaml` (local cache), `planning/sprint-config.yaml`, `planning/.sprint.lock`, and the worktree registry. Change it only through sprint-mcp tools (S3c); never hand-edit or commit it from a sprint branch.
- **Tell tools where you are:** when calling `update-sprint-status` or `complete-sprint`, pass `sprintId` or your worktree path as `cwd`. With several sprints active, a call naming neither is refused.
- **Shared git state:** stash stack, refs, and object store are shared. Never use bare `git stash`/`git stash pop`; use a WIP commit or a tagged stash applied by SHA. Never check out, reset, or delete another sprint's branch.
- **Runtime resources:** validation scripts and hooks MUST NOT assume they are the only sprint running (avoid fixed ports, container names, temp paths).
- **Overlap:** a sprint's footprint = files changed since `baseCommit` + uncommitted changes + globs in manifest `touches`. `start-sprint` lists others' footprints; `check-sprint-status` warns on overlapping pairs. Warnings never block; humans coordinate. First sprint to merge wins; the other rebases and resolves conflicts before handoff (§2.8).

**After PR merge:** planning artifacts are in main at `planning/sprint-<id>/`; follow Worktree Cleanup order.

### 2.2.2 Sprint Lifecycle Hooks

Optional executable scripts in `.sprint-hooks/` (main repo root, NOT worktrees; only executable files recognized; parent directories not searched). Run with `cwd=SPRINT_WORKTREE`, 5-minute timeout, stdout/stderr captured and logged.

| Hook | Phase | Behavior |
|---|---|---|
| `post-worktree-create` | POST | NON-BLOCKING: failure logged, creation continues |
| `on-status-change` | PRE | BLOCKING: non-zero exit prevents status update |
| `on-status-change` | POST | NON-BLOCKING: failure logged, update completes |
| `pre-worktree-remove` | PRE | BLOCKING: prevents worktree removal |
| `pre-archive` | PRE | BLOCKING: prevents archival |
| `post-archive` | POST | NON-BLOCKING: failure logged, archival completes |

`on-status-change` is the single generic hook for ALL status transitions.

Env vars for all hooks: `SPRINT_ID`, `SPRINT_WORKTREE`, `SPRINT_PLANNING_DIR`, `SPRINT_BRANCH`, `SPRINT_EVENT`. `on-status-change` also gets `SPRINT_STATUS_FROM`, `SPRINT_STATUS_TO`, `SPRINT_LIFECYCLE_PHASE` (`pre`|`post`).

When a BLOCKING hook fails, the operation aborts with hook stderr shown; fix and retry. Hooks SHOULD be idempotent, fast (<5 min), exit 1 with clear errors on blocking failures, degrade gracefully, and live in the project repo. Debug by running the hook manually with the env vars set from inside the worktree; ensure `chmod +x`.

## 2.3 Sprint Directory Structure

```
.worktrees/sprint-<id>/              ← worktree root
  planning/sprint-<id>/              ← artifacts on feature branch
    sprint-manifest.yaml  execution-plan.md  backlog.yaml  request-log.md
    validate_deliverable.sh  verification-report.md  retro.md  key-learnings.md
  src/ ...                           ← code on feature branch
```

After merge, the directory appears in main at `planning/sprint-<id>/` (older: `planning/active/`). It is the single authoritative source of truth for the sprint: `backlog.yaml` is the accountability contract for commitments and work state; `request-log.md` records Human–LLM interactions, interpretations, decisions, outcomes. `publication.yaml` is deprecated (v2.5); publication metadata lives in the manifest (`publication`, `links.pr`).

## Sprint Manifest Schema

Each sprint directory MUST contain `sprint-manifest.yaml`. Before creating, read `documentation/reference/sprint-manifest-example.yaml`. Required fields:

`id`, `title`, `goal`, `owner`, `createdAt`, `status` (`planning | in-progress | validating | verifying | blocked | ready-for-handoff | complete | cancelled`), `baseCommit` (full SHA of origin/main or main), `touches` (optional globs), `completionMode` (`null | normal | forced`), `cancelledAt`, `cancellationReason` (required to cancel), `blockers`, `links.branch` (`feature/<sprint-id>-<short-description>`), `links.pr` (optional, only when a PR exists), optional `publication` (`method`, `prCreatedAt`, `branchPushedAt`, `notes`), `notes`.

## 2.3.1 Backlog Accountability Contract

Every sprint MUST maintain `backlog.yaml` as the authoritative contract for what is committed and the current state of each item. Update it as state changes occur, not only at verification/completion. Backlog history holds concise state transitions and stable evidence references; it MUST NOT duplicate conversational narratives (those belong in `request-log.md`).

Required shape (see `documentation/reference/backlog-example.yaml`):
- `meta`: `backlog_id`, `updated_at`, `status_values` [todo, in-progress, blocked, done, deferred, cancelled], `approval_values` [not-required, pending, approved]
- `sprint`: `id`, `goal`, `status`, optional `wip_limit`
- `items[]`: `id`, `title` (atomic outcome), `priority` (P0–P3), `status`, `approval`, `owner` (human|llm|partnership|external), `dependencies`, `blocked_reason`, `acceptance` (observable criteria), `evidence`, `updated_at`, `history[]` (`at`, `from`, `to`, `reason`, `turn_id`)

Fields may be extended but their meanings MUST NOT be redefined. `priority`, `owner`, `wip_limit` guide execution; they do not override approval, dependencies, or acceptance criteria.

Transitions:
- **Create:** add as `todo`, normally at end of `items`, with acceptance criteria and `approval: pending` if approval still required.
- **Start:** before implementation, `todo` → `in-progress`; requires `approval: approved|not-required`, all dependencies `done`, WIP limit permitting.
- **Block:** immediately set `blocked` with `blocked_reason` (concrete unmet condition).
- **Unblock:** return to `todo`/`in-progress`, clear `blocked_reason`, state why.
- **Complete:** `in-progress` → `done` only after every acceptance criterion is verified; add stable evidence references (commits, validation output, paths, verification records).
- **Defer/cancel:** `deferred`/`cancelled` only with explicit human direction; record reason and related turn.
- **Materially revise** (title, scope, priority, owner, dependencies, acceptance): update timestamp and append history even if status is unchanged.

Every transition or material revision MUST update `item.updated_at` and `meta.updated_at`, append a concise `history` entry, and link the `request-log.md` turn via `turn_id`. Backlog is source of truth for status; request log for interaction and rationale.

## 2.3.2 Sprint Index

`planning/sprint-index.yaml` is a derived, regenerable cache built from sprint manifests. Never edit it by hand (it carries a DO NOT EDIT header).
- Manifests are authoritative. The index is local, gitignored (with `.backup`), exists only in the main checkout, and is regenerated automatically when missing (S3c). Tools in a worktree resolve to the main checkout's index.
- One entry per sprint: the worktree manifest wins while active; the merged copy wins once `complete`/`cancelled`.
- Branch-only sprints (worktree removed before merge): manifest read from git (local or remote-tracking branch), entry `location: branch-only`, counted toward the S3 limit until `complete`/`cancelled`. Branches without a manifest are ignored.
- All read–modify–write runs under the repo lock. Update the manifest first, then the index. Index update failures are logged, non-fatal.
- Updates: `start-sprint` adds entries; `update-sprint-status` updates manifest and index atomically; `regenerate-sprint-index` (or `npm run sprint:index:regenerate`) rebuilds everything from manifests (sorted list, statistics by status/completionMode, average duration, consistency validation). Use it for corruption, drift, missing sprints, or test-artifact pollution; on validation errors, fix manifests and regenerate.
- Entry fields: `id`, `title`, `status`, `owner`, `createdAt`, optional `startedAt`, `completedAt`, `completionMode`, `manifestPath`, `branch`, `pr`, `worktreePath`, `baseCommit`; plus `version`, `generatedAt`, totals, `statistics`.

## 2.4 Planning Phase — Coding Forbidden Until Approved

Before ANY implementation:
1. The LLM generates `execution-plan.md` and `backlog.yaml`.
2. The LLM ensures every planned deliverable maps to backlog items with observable acceptance criteria.
3. The human reviews and explicitly approves.
4. The LLM records the approval in `request-log.md`.

Coding/implementation is forbidden until all four are done. Approval is specific to the plan and sprint named (S6). Never infer approval.

Before creating the plan, read `documentation/reference/execution-plan-template.md`. Required contents: Objective, Scope (in/out), Deliverables, Acceptance Criteria, Testing Strategy, Deployment Approach (reference `architecture.yaml`), Completion Handoff and PR Policy (branch push required; whether PR desired; who owns it and when; LLM PR creation requires explicit human assignment), Release Decision (optional, human-only), Dependencies, Concurrent Sprints (other active sprints and their files, expected `touches`, known overlap incl. hot files, whether this sprint changes protocol files and confirmation no other active sprint does), Definition of Done (MUST reference project-wide DoD unless explicitly overridden).

### 2.4.1 Amending an Active Sprint (Handling Rule S4)

When the human adds follow-up tasks or scope changes during an active sprint:
1. **Identify scope change:** determine whether deliverables are added or the approved goal altered; explain impact.
2. **Update `execution-plan.md`.**
3. **Update `backlog.yaml`:** items, acceptance criteria, approval state, history.
4. **Update manifest:** `goal`/`title` if the goal evolved significantly.
5. **Log** the turn and interpretation in `request-log.md`.
6. **Approval gate:** if the change is substantial, the LLM MUST pause and request human approval of the amended plan before proceeding.
7. **Maintain branch integrity:** perform amended work on the existing feature branch (S11).

## 2.5 Execution Phase

Every sprint-relevant Human–LLM turn MUST be recorded in `request-log.md`: timestamp; human intent summary; LLM interpretation/response; decisions, questions, approvals, exceptions; resulting backlog/scope/state changes; links to request IDs, backlog items, commits, files, validation evidence. Commands are supporting evidence: record shell/Git operations that change state, produce evidence, or fail materially; group related commands; prefer outcomes over raw output; read-only discovery may be omitted. Never record secrets or credentials. Optional: `code-summary.md` mapping files → request IDs.

The LLM implements only approved scope. When judgment materially affects behavior, trade-offs, or scope, it records the choice and either ties it to existing approval or returns the decision to the human. Before starting, blocking, unblocking, completing, deferring, cancelling, or materially revising an item, the LLM MUST update backlog state per §2.3.1; status changes are part of execution.

### 2.5.1 Intentional Commit Protocol

The LLM MUST commit regularly after coherent work units (independently explainable changes), not accumulate one opaque commit. Before every commit the LLM MUST:
1. Inspect `git status` and the staged diff.
2. Stage only approved sprint files; never absorb unrelated human changes.
3. Run validation appropriate to the work unit, or state why deferred.
4. Log staged scope, validation result, and commit command in `request-log.md`.

Do not commit merely because time elapsed; do not knowingly commit broken states unless an approved diagnostic checkpoint. Commit messages MUST describe intent:

```
sprint(<sprint-id>): <imperative intent>

Intent: <why and behavior established>
Requests: <REQ-IDs>
Validation: <checks and result>
```

Avoid vague subjects ("updates", "fix stuff"). The LLM MUST NOT push intermediate sprint commits by default; it pushes when work is complete, validated, verified, and ready for review (§2.8). A human may explicitly request an earlier backup/collaboration push.

### 2.5.2 Human Follow-Up Loop

After any LLM delivery turn, the human may add follow-up work: **Stop → Clarify → Append → Continue**.
1. **Stop:** pause progression to the next item or completion; do not start the follow-up or silently change priorities.
2. **Clarify:** ask only questions required to make it actionable or resolve material ambiguity.
3. **Append:** log in `request-log.md` and add an atomic backlog item (§2.3.1) at the end of `items` unless the human specifies position/priority/dependency. Keep multiple follow-ups in received order. Do not reorder existing items without human direction.
4. **Continue:** apply §2.4.1 amendment and approval rules; then select the next ready item in declared order, state which item is resuming, and continue.

Appending does not imply the follow-up runs next. A substantial scope change remains behind the human approval gate even when desired behavior is clear.

## 2.6 Validation Phase — Mandatory Real Build + Test

Every sprint MUST include a **real, executable** `validate_deliverable.sh`. Before creating, read `documentation/reference/validate-deliverable-example.sh` (Node/TypeScript; use equivalent commands for other stacks). It MUST, in order:
1. Install dependencies
2. Build the project (MUST succeed)
3. Run the test suite (MUST pass)
4. Start local runtime (if applicable)
5. Perform health checks (manual or scripted)
6. Shut down local runtime
7. Run Cloud Build/Cloud Run dry-run deployment (if defined)

**Critical rule:** a sprint should not be ready to close unless `validate_deliverable.sh` is **logically passable** (referenced commands exist and are intended to succeed) and aligned with the DoD. If it cannot succeed due to environment issues, the LLM logs the failure and includes it in `verification-report.md`; closure then requires explicit human acceptance.

## 2.7 Verification Phase

Produce `verification-report.md` (see `documentation/reference/verification-report-template.md`) summarizing: Completed, Partial, Deferred, deviations from the plan, and reconciliation against every `backlog.yaml` item and status.

Before verification completes the LLM MUST confirm every `done` item has acceptance evidence, every `blocked` item has a current blocker, and every `deferred`/`cancelled` item links to explicit human direction. Backlog/implementation differences are verification failures until corrected or human-accepted.

## 2.8 Completion Handoff — Push Required, PR Optional

Occurs after approved implementation, validation, verification, and learning artifacts are complete. The LLM MUST:
1. Confirm the branch contains only approved sprint changes.
2. Update sprint artifacts with final evidence.
3. Create a final intent-focused commit if completion artifacts changed after the last coherent commit.
4. **Integrate with latest main:** fetch `origin main`; if main moved, rebase onto `origin/main`. Resolve conflicts only within approved scope; a conflict needing a decision outside it goes back to the human. Re-run `validate_deliverable.sh`; record the new `baseCommit` and validation result in `request-log.md` and the manifest. First sprint to merge wins; later ones rebase.
5. Push the feature branch (default first push) and record the result in `sprint-manifest.yaml`.
6. Give the human: branch, head commit, base commit, validation result, known exceptions, concise completion recommendation.

Pushing signals readiness for human review; it does not mark the sprint `complete`. Only the human can.

**PR policy:** a PR is never required and never an implicit completion gate. The human defines whether a PR is desired, who creates it (human, LLM, automation, other), and when, via `architecture.yaml`, the approved `execution-plan.md`, or an explicit turn. The LLM MUST NOT create or modify a PR unless the human explicitly assigns that responsibility. A sprint may include a PR in its acceptance criteria. When a PR exists, record owner, status, URL; creation is not release authority. If an authorized push/PR action fails, stop, record the failure, and ask the human; an optional PR failure is not a completion failure unless the human made the PR part of approved criteria.

| Rule | Description |
|---|---|
| **S11** | A new feature branch MUST be created and verified at sprint initialization and used for all sprint changes. |
| **S12** | When work is complete, the LLM MUST push the feature branch and record the result in `sprint-manifest.yaml` unless the human explicitly accepts a push exception. |
| **S13** | A sprint cannot close until (a) the completion branch was pushed and recorded in `sprint-manifest.yaml`, or (b) the failed/omitted push was logged and explicitly accepted by the human. |
| **S14** | PR and release decisions are human-defined and independent from the protocol's branch-push handoff. |

**Human-defined release (optional, separate from completion):** the human decides whether, when, and how; policy may live in `architecture.yaml`, another approved document, or `execution-plan.md`. Release is never required to complete a sprint unless the human adds it to approved criteria. The human executes it. The LLM may prepare evidence, notes, risk analysis, or non-mutating checks when approved; it MUST NOT execute a mutating release command, create or push release tags, publish packages, or claim a release occurred without human-provided evidence. The protocol prescribes no release tool or scheme.

## 2.9 Sprint Completion

Before asking the human to complete, the LLM MUST present a completion packet: validation/verification results; completed, partial, deferred, deviated scope; pushed branch and head commit (or exact handoff failure); PR status only if policy makes it relevant; `retro.md` and `key-learnings.md`; recommendation to complete or force-complete with exceptions called out.

A sprint officially completes only when:
- `validate_deliverable.sh` is logically passable, or failures are documented and explicitly human-accepted
- The branch was pushed and recorded in `sprint-manifest.yaml`, or the failed/omitted push was logged and human-accepted
- `verification-report.md`, `retro.md`, and `key-learnings.md` exist
- The human says `Sprint complete` or `Force complete sprint`

After the declaration, the LLM records it, sets manifest `status: complete`, and reports final state. It does not release. With multiple active sprints, the declaration applies only to the sprint it names (S6); if none is named, confirm which sprint first.
- `completionMode: normal` for `Sprint complete`; `forced` for `Force complete sprint`.
- `status: blocked` with explicit blockers when progress cannot continue.
- `status: cancelled` only when the human explicitly cancels.

### Cancelling a Sprint

Only the human cancels a sprint (the LLM may recommend), via explicit instruction naming the sprint (S6) and giving a reason.
- **How:** call `update-sprint-status` with `status: cancelled` and `reason`; the tool refuses without a reason. Manifest records `cancelledAt` and `cancellationReason`; the LLM logs the instruction in `request-log.md`.
- **Effect:** frees a slot under `concurrency.maxActiveSprints` (S3).
- **Final:** `cancelled` is terminal; a cancelled sprint cannot be completed or given another status, and a `complete` sprint cannot be cancelled.
- **Branch work:** commit and push anything worthwhile before cancelling.

### Worktree Cleanup

Remove worktrees only with `cleanup-sprint` (or `npm run sprint:cleanup`) from the main checkout; never `git worktree remove` by hand. It removes the worktree only when all hold:
- Sprint is `complete` or `cancelled`
- A complete sprint is merged (`origin/main` or `main` contains its planning directory; squash merges count). While the PR is open the worktree is kept, as it holds the only local copy of planning artifacts
- No uncommitted changes
- No branch changes outside the merge (cancelled sprint: no commits on no remote)

`cleanup-sprint` refuses otherwise. `check-sprint-status` shows verdicts: safe to remove, keep until PR merges, keep because it holds work, or not in the index.

**Order after PR merge:** 1. `git pull` on `main` in the main checkout. 2. `regenerate-sprint-index`. 3. `cleanup-sprint`. 4. Optionally `archive-sprint` (moves to `planning/archive/<year>/sprint-<id>/`, refuses while the worktree holds unmerged work); commit the move on `main`.

Cancelled or force-completed sprints without a merge: push worthwhile work first. **Forcing:** `cleanup-sprint` with `force` skips checks; use it only after the human confirms the work can be discarded and the decision is logged in `request-log.md` before removal. `planning/sprint-<id>/` remains as the permanent record. Cleanup and archive act only on the sprint they name.

### 2.9.1 Learning Artifacts for Future Extraction

Write retro artifacts for reuse outside the conversation. Rules:
- Stable headings and IDs; never rely on position as identity
- Atomic records: one claim, decision, or lesson each
- Link to request IDs, commits, validation output, or paths
- Separate fact from interpretation and recommendation
- Explicit nouns, not context-dependent pronouns
- Preserve disagreement/uncertainty; do not manufacture consensus
- Lowercase kebab-case tags; confidence `low|medium|high`
- Exclude secrets, credentials, personal data, unnecessary transcript
- Prefer concise repetition of essential context

`retro.md`: follow `documentation/reference/retro-template.md` (Outcome Summary; `OBS-###` observations with Type worked|friction|surprise|failure, Evidence, Observation, Interpretation, Impact; `PART-###` partnership review; `FOLLOW-###` follow-up candidates).

`key-learnings.md`: follow `documentation/reference/key-learnings-template.md` (`LEARN-###` records: Statement, Kind, Derived from, Applies when, Does not apply when, Recommended action, Confidence, Tags, Supersedes). Do not copy the whole retro; promote only lessons likely to change a future decision. If none exist, say so explicitly.

## 2.10 Force Completion Override

If the human says `Force complete sprint`, the LLM may close the sprint even if `validate_deliverable.sh` would fail, tests are incomplete/failing, or the branch could not be pushed, as long as:
1. All known failures and gaps are documented under **Partial** or **Deferred** in `verification-report.md`.
2. Issues are recorded as atomic observations in `retro.md` and, when reusable, as learnings in `key-learnings.md`.
3. Any failed/omitted push is recorded in `sprint-manifest.yaml` and `request-log.md`.

Force completion never authorizes a release.

---

# 3. Project-Wide Definition of Done (DoD)

A deliverable is Done only if:
- **Code quality:** adheres to project and `architecture.yaml` constraints; no TODOs or placeholder logic in production paths; stubs only in non-production paths or behind feature flags.
- **Testing:** tests for all new behavior (Jest for Node/TypeScript, stack-appropriate otherwise); external dependencies mocked; `npm test` must pass; test deferral requires explicit human approval.
- **Deployment artifacts (if applicable):** Dockerfile, Cloud Build YAML, Cloud Run configs, IaC, all integrated with `validate_deliverable.sh`.
- **Documentation:** rationale, trade-offs, notes; `llm_prompt` hints where beneficial.
- **Traceability:** all code changes trace to a sprint, a request ID in `request-log.md`, and one or more intent-focused commits.

The human may explicitly accept missing/failing tests; the gaps MUST then be listed under **Deferred** in `verification-report.md` and recorded as evidence-backed observations in `retro.md`.

---

# 4. Testing Standards

- Tests Required; Jest for Node/TypeScript, language-appropriate frameworks otherwise (pytest, go test)
- Tests live beside code or in `__tests__/`
- High coverage encouraged; external services mocked
- Tests run as part of validation

---

# 5. Deliverable Types

Every sprint must produce at least one: code artifact, tests, deployment scripts, architecture documentation. All outputs must build, test, and integrate with the validation pipeline. Planning/Discovery sprints may be documentation-only; validation then lints, link-checks, and verifies structure.

---

# 6. Project Structure

```
deprecated/      # historical reference only
examples/        # templates
planning/        # sprint artifacts (authoritative)
preview/         # visionary, non-binding
infrastructure/  # IaC, Cloud Build, Terraform
src/{apps,common,config,services,types}
```

---

# 7. Code Style Rules

- TypeScript by default for application/services code (follow a service's explicit stack otherwise); scripts and infrastructure stay in native formats
- kebab-case filenames; PascalCase classes/interfaces; camelCase functions/variables; UPPER_SNAKE_CASE constants
- Always log through a logging facade if possible: `info` useful info, `error` errors, `debug` deep insight; log all network + filesystem operations with context

---

# 8. Error Handling & Events

- Strong try/catch discipline; graceful service shutdown
- Validate environment variables
- Use Pub/Sub for service communication
- Normalize external events to internal schema

---

# 9. Collaboration Roles

Responsibility domains, not rigid titles; subject to the authority boundaries in Capabilities.
- **Human Sponsor:** frames outcomes and constraints; approves plans, scope changes, exceptions, completion, releases; supplies contextual judgment.
- **LLM Implementor:** produces plans and backlogs; implements approved work with traceability; creates commits, validation evidence, and the completion handoff.
- **Architecture Partner:** analyzes cloud/platform design without silently overriding `architecture.yaml`; returns consequential architecture decisions to the human.
- **Quality Partner:** defines/evaluates acceptance criteria; distinguishes verified facts, accepted exceptions, unresolved risk.
- **Learning Partner:** converts evidence into atomic observations and reusable learnings, preserving uncertainty, applicability, provenance.

---

# 10. Sprint Lifecycle Summary

```
Frame Together → LLM Plan → Human Approve → LLM Implement + Commit
    ↳ Human-Defined PR Path: Human | LLM | Automation, at the approved time
    → Validate + Verify → Retro + Learn → Push Handoff
    → Human Complete → Human-Defined Release (optional)
```

Goals: high traceability, rigor, iterative improvement, explicit human authority, effective Human–LLM handoffs, extraction-ready organizational learning.

---

# End of AGENTS.md