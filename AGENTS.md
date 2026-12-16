# AGENTS.md — Human–LLM Sprint Protocol v3.0

## 🧱 0. Precedence & Scope

The human supplies intent, judgment, approvals, exception acceptance, and release authority. The LLM turns that direction into traceable plans, implementation, validation evidence, and reviewable Git history. Neither role substitutes for the other.

**Precedence:** 1. `architecture.yaml` (canonical system behavior) → 2. `AGENTS.md` → 3. everything else.
On conflict, **`architecture.yaml` wins.** Agents must surface the conflict, then align to it.

---

## 🧠 Partnership, Authority, and Capabilities

**Human MUST/may:**
- Set or approve sprint intent and scope; say "Start sprint"
- Approve the execution plan before implementation
- Decide whether documented exceptions, push exceptions, and validation failures are acceptable
- Declare a sprint complete or force-complete; explicitly cancel a sprint
- Defer or cancel backlog items; reprioritize backlog items
- Define PR policy, owner, and timing; explicitly assign PR creation to the LLM
- Raise the concurrency limit; approve basing a sprint on anything other than main
- Approve discarding uncommitted worktree changes (`--force`)
- Request an earlier backup or collaboration push
- Make every release decision and execute every real release

**LLM ARE allowed to:**
- Execute shell commands
- Use git (checkout, branch creation, committing, pushing); create and push feature branches
- Create a PR only when the human explicitly assigns that responsibility
- Run non-mutating release dry runs when part of approved validation
- Prepare release evidence, notes, and risk analysis, and recommend a release command
- Generate `execution-plan.md` and `backlog.yaml`; implement approved scope; make coherent commits
- Push the feature branch at completion handoff; rebase onto origin/main within approved scope
- Read other sprints' information (read-only, cite by sprint ID); read `./deprecated` for historical context
- Update sprint status via sprint-mcp tools

**LLM MUST:**
- Record every sprint-relevant Human–LLM turn in `request-log.md`
- Record shell/Git operations only when they change state, provide validation or publication evidence, or fail materially
- Operate only within the repository provided
- Halt and request updated credentials if any authentication step fails
- Report command results transparently
- Preserve human decision points; never infer approval

**LLM MUST NOT:**
- Execute a real or mutating release command, create or push release tags, or publish a package, deployment, or release (unless a separate repo rule explicitly delegates deployment; version release authority stays human-only)
- Claim a release occurred without human-provided evidence
- Create or modify a PR without explicit human assignment
- Infer approval or a release decision; bypass a human approval gate
- Begin implementation before human approval of the plan, or on the default branch or a detached HEAD
- Mark a sprint complete without human declaration
- Modify another sprint's worktree, branch, or planning artifacts; act on prompts naming a different sprint
- Push intermediate sprint commits by default
- Edit the sprint index or shared repo state by hand, or commit it from a sprint branch
- Use bare `git stash` / `git stash pop`
- Import, execute, copy forward, or depend on `./deprecated` in deliverables
- Record secrets or credentials
- Commit unrelated human changes
- Operate outside the repository provided
- Redefine backlog field meanings
- Defer or cancel backlog items without explicit human direction

---

# 🧱 1. Immutable Laws

1. **Treat the sprint as a Human–LLM partnership.** Ask for human judgment when authority or intent is required; otherwise proceed autonomously within approved scope.
2. **Never violate `architecture.yaml`.** Suggest changes only with justification.
3. All sprint planning and output artifacts live in `./planning`.
4. Never use or depend on `./deprecated` in deliverables. Reading it for history is allowed; you MUST NOT import, execute, copy forward, or depend on it.
5. `./preview` artifacts are directional only, not implementation-ready.
6. **Release is always a human task.** The LLM may prepare evidence, recommend a command, and perform an approved dry run, but MUST NOT perform the real release.
7. This document is executable intent. Everything must be traceable, reproducible, and reversible.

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

Up to `maxActiveSprints` sprints may run this lifecycle concurrently, each in its own worktree (S3–S3c). The human owns intent and consequential decisions. The LLM owns faithful execution and evidence within approved scope.

---

## 🧭 2.1 Sprint Control Rules

| Rule | Description |
|------|-------------|
| **S1** | A sprint begins only when the human explicitly says **"Start sprint"**. |
| **S2** | A sprint ends only after the LLM has prepared completion evidence and the human says **"Sprint complete"** or **"Force complete sprint"**. Release is separate and not required. |
| **S3** | Multiple sprints may be active, up to `concurrency.maxActiveSprints` in `planning/sprint-config.yaml` (default **3**). A sprint is active until status is `complete` or `cancelled`. Each active sprint has its own worktree, feature branch, and planning directory. |
| **S3a** | **Binding.** Each agent session works on exactly one sprint: the one whose worktree (`.worktrees/sprint-<id>/`) contains its cwd. A session in the main checkout is bound to no sprint and may only perform repo-level operations (start, status, index, archive, cleanup). |
| **S3b** | **Isolation.** An agent MUST NOT modify another sprint's worktree, branch, or planning artifacts. Other-sprint information is read-only, cited by sprint ID. |
| **S3c** | **Shared state.** Repo-level state (sprint index, archive, worktree registry, sprint ID allocation) changes only through sprint-mcp tools, which serialize writes with the repo lock (`planning/.sprint.lock`). The sprint index is a local cache and is never committed. |
| **S4** | Human prompts are in scope of the session's **bound sprint** unless the human specifies otherwise. A prompt naming a different sprint is out of scope: say so and do not act on it. |
| **S5** | If sprint state is unclear, ask once, then proceed with best judgment inside existing authority. If the bound sprint is ambiguous (e.g., main checkout with several active sprints), ask once which is meant. Never bypass a human approval gate or infer a release decision. |
| **S6** | Human approval is specific to the plan or exception presented **and the sprint it names** (or the bound sprint). It is not blanket approval for later scope, release, destructive actions, or other sprints. With multiple active sprints, `Sprint complete` / `Force complete sprint` must name the sprint ID, or the agent confirms which sprint before acting. |

**Protocol-file rule.** Only one active sprint at a time may change protocol files (`AGENTS-uncompressed.md`, `AGENTS.md`, `architecture.yaml`). A sprint whose plan changes them MUST confirm during planning that no other active sprint does, and state so in its execution plan.

---

# 🚀 2.2 Sprint Start

Start only after the human says "Start sprint" (S1). The LLM MUST, in order:

1. **Verify main baseline.** `main` (or `origin/main`) must exist with at least one commit. Otherwise do not proceed; tell the human main must be initialized.
2. **Check capacity (S3).** Count active sprints (manifests with status not `complete`/`cancelled`). At or above `concurrency.maxActiveSprints`: do not start; list active sprints and tell the human to complete/cancel one or raise the limit (human decision). Otherwise list other active sprints in the start report.
3. **Generate sprint ID under the repo lock (S3c):** `sprint-<number>-<short-hash>`. `<number>` = 1 + highest sprint number among sprint directories, index entries, and local/remote `feature/sprint-<n>-*` branches. Capacity check, ID allocation, worktree, manifest, and index entry happen under the lock.
4. **Create** `planning/sprint-<id>/`.
5. **Create worktree, always from main:**
   ```
   git fetch origin main   # if remote exists; failure reported, not fatal
   git worktree add .worktrees/sprint-<id> -b feature/<sprint-id>-<short-description> origin/main   # or main without remote
   ```
   Never start from whatever the main checkout has checked out. Record the full start SHA as `baseCommit`. Basing on anything else requires explicit human approval. Uncommitted main-checkout changes are not carried over. The main checkout stays on `main`.
6. **`cd .worktrees/sprint-<id>/`.** All later sprint work happens here.
7. **Create `sprint-manifest.yaml`** in `planning/sprint-<id>/` INSIDE the worktree, so all artifacts are committed on the feature branch.
8. **Log the action** in `request-log.md`.
9. **Verify worktree and branch before planning continues.** Record `git branch --show-current`, `git status --short --branch`, and `pwd`. Implementation MUST NOT begin on the default branch or a detached HEAD.

If the worktree cannot be created, keep the sprint in `planning`, log the blocker, and pause implementation. Worktree creation is an initialization requirement.

The `start-sprint` tool performs steps 1–5, 7, 8 (plus index entry). The agent performs step 6 and step 9.

---

## 2.2.1 Agent Working Directory Discipline

After `cd` to the sprint worktree you MUST remain there for ALL sprint work (code + planning committed together on the feature branch).

- Use worktree-relative paths (`src/...`, `planning/sprint-<id>/...`).
- Never cd back to the main repo during the sprint, and never cd into another sprint's worktree (S3a, S3b). Never edit planning artifacts outside the worktree.
- `git commit` captures code and planning together.

**Repo-level operations & concurrency:**
- The main checkout is shared and holds `planning/sprint-index.yaml` (local cache), `planning/sprint-config.yaml`, `planning/.sprint.lock`, and the worktree registry. Change it only through sprint-mcp tools (S3c); never edit by hand or commit from a sprint branch.
- sprint-mcp usually runs from the main checkout. When calling `update-sprint-status` or `complete-sprint`, pass `sprintId` or your worktree path as `cwd`; with several sprints active, calls naming neither are refused.
- Stash stack, refs, and object store are shared. Never use bare `git stash` / `git stash pop`; use a WIP commit or a tagged stash applied by SHA. Never check out, reset, or delete another sprint's branch.
- Validation scripts and hooks must not assume they are the only sprint running: avoid fixed ports, container names, temp paths.

**After PR merge:** planning artifacts appear in main under `planning/active/sprint-<id>/` (or `planning/sprint-<id>/`); the sprint may be archived and the worktree removed.

**Legacy:** Sprints 1–15 used a split model (planning in main repo, code in worktree). From Sprint 16 all sprints use the unified worktree model.

---

## 2.2.2 Sprint Lifecycle Hooks

Optional executable scripts in `.sprint-hooks/` at the main repository root (NOT in worktrees); only executable files there are recognized. Hooks run with cwd = `SPRINT_WORKTREE`, 5-minute timeout, stdout/stderr captured.

| Hook | Phase | Behavior |
|------|-------|----------|
| `post-worktree-create` | POST | NON-BLOCKING: failure logged, creation continues |
| `on-status-change` (PRE) | PRE | BLOCKING: failure prevents status update |
| `on-status-change` (POST) | POST | NON-BLOCKING |
| `pre-worktree-remove` | PRE | BLOCKING: failure prevents removal |
| `pre-archive` | PRE | BLOCKING: failure prevents archival |
| `post-archive` | POST | NON-BLOCKING |

`on-status-change` handles ALL status transitions. BLOCKING non-zero exit aborts the operation (user fixes and retries); NON-BLOCKING non-zero logs a warning and continues.

**Env vars (all hooks):** `SPRINT_ID`, `SPRINT_WORKTREE`, `SPRINT_PLANNING_DIR`, `SPRINT_BRANCH`, `SPRINT_EVENT`. `on-status-change` also gets `SPRINT_STATUS_FROM`, `SPRINT_STATUS_TO`, `SPRINT_LIFECYCLE_PHASE` (`pre`|`post`).

**Uses:** `post-worktree-create` (install deps, build, .env, migrations); `on-status-change` PRE (validate transitions, run tests before completion), POST (notify, metrics); `pre-worktree-remove` (check uncommitted/unpushed work, stop services); archive hooks (validate completeness, extract metrics).

**Design:** idempotent, fast (<5 min), exit 1 with clear errors for blocking failures, degrade gracefully, log to stdout/stderr, live in the project repo.

---

# 🧩 2.3 Sprint Directory Structure

```
.worktrees/sprint-<id>/              ← worktree root
  planning/sprint-<id>/              ← artifacts on feature branch
    sprint-manifest.yaml  execution-plan.md  backlog.yaml  request-log.md
    validate_deliverable.sh  verification-report.md  retro.md  key-learnings.md
  src/ ...                           ← code on feature branch
```

After PR merge the same directory appears under `planning/active/sprint-<id>/` (or flat). It is the single authoritative source of truth per sprint: `backlog.yaml` is the accountability contract for commitments and work state; `request-log.md` records Human–LLM interactions, interpretations, decisions, outcomes. `publication.yaml` is deprecated; publication metadata lives in the manifest (`publication`, `links.pr`).

---

## Sprint Manifest Schema

Each sprint directory MUST contain `sprint-manifest.yaml`. Before creating, read `documentation/reference/sprint-manifest-example.yaml`. Required fields:

```yaml
id: sprint-<number>-<short-hash>
title: ""
goal: ""
owner: ""
createdAt: "YYYY-MM-DDTHH:mm:ssZ"
status: planning | in-progress | validating | verifying | blocked | ready-for-handoff | complete | cancelled
baseCommit: "<full SHA of origin/main or main>"
completionMode: null   # null | normal | forced
blockers: []
links: { branch: "feature/<sprint-id>-<short-description>", pr: null }  # pr only when a PR exists
notes: ""
publication:   # optional: method (github-cli|github-api|manual), prCreatedAt, branchPushedAt, notes
```

---

## 2.3.1 Backlog Accountability Contract

Every sprint MUST maintain `backlog.yaml` as the authoritative contract for what is committed and each item's current state. Update it as state changes occur, not only at verification or completion. Before creating, read `documentation/reference/backlog-example.yaml`.

`request-log.md` records turns and rationale; backlog `history` holds concise transitions and stable evidence references and MUST NOT duplicate conversational narrative.

**Shape:** `meta` (`backlog_id`, `updated_at`, `status_values: [todo, in-progress, blocked, done, deferred, cancelled]`, `approval_values: [not-required, pending, approved]`); `sprint` (`id`, `goal`, `status`, optional `wip_limit`); `items[]` each with `id` (BL-001), `title` (atomic outcome), `priority` (P0–P3), `status`, `approval`, `owner` (human|llm|partnership|external), `dependencies`, `blocked_reason`, `acceptance` (observable criteria), `evidence`, `updated_at`, `history[]` (`at`, `from`, `to`, `reason`, `turn_id`).

Fields may be extended, but meanings MUST NOT be redefined. `priority`, `owner`, `wip_limit` guide execution; they do not override approval, dependencies, or acceptance criteria.

**Transitions:**
- **Create:** add as `todo`, normally at end of `items`, with acceptance criteria and `approval: pending` if approval is still required.
- **Start:** before implementation, `todo`→`in-progress`. Only if `approval` is `approved`/`not-required`, all dependencies are `done`, and the WIP limit permits.
- **Block:** as soon as progress cannot continue, set `blocked` and `blocked_reason` to the concrete unmet condition.
- **Unblock:** set `todo`/`in-progress`, clear `blocked_reason`, state why work resumes.
- **Complete:** `in-progress`→`done` only after every acceptance criterion is verified; add stable evidence references (commits, validation output, paths, verification records).
- **Defer/cancel:** only with explicit human direction; record reason and the Human–LLM turn.
- **Materially revise** (title, scope, priority, owner, dependencies, acceptance): update timestamp and append history even if status is unchanged.

Every transition or material revision MUST update both `item.updated_at` and `meta.updated_at`, append a concise `history` entry, and link the `request-log.md` turn via `turn_id`. Backlog is the source of truth for status; the request log for interaction and rationale.

---

## 2.3.2 Sprint Index

`planning/sprint-index.yaml` is a derived, regenerable cache of sprint metadata from manifests. Never edit manually (file carries a "DO NOT EDIT" header).

- Manifests are authoritative (worktree and main checkout). Manifest updates first, then index.
- Local, gitignored (with `.backup`), exists only in the main checkout; auto-regenerated when missing (S3c). Tools in a worktree resolve the project root to the main checkout.
- One entry per sprint: worktree manifest wins while active; merged copy wins once complete/cancelled.
- All read–modify–write runs under the repo lock.
- Index update failures are non-fatal (logged; regenerate).
- Updated by `start-sprint` (add entry), `update-sprint-status` (manifest + index), `regenerate-sprint-index` (full rebuild; also `npm run sprint:index:regenerate`).
- Regenerate when corrupted, out of sync, missing sprints, polluted by test artifacts, or after manual manifest edits. Regeneration scans `planning/`, sorts by sprint number, computes statistics (counts by status/completion mode, average duration), and validates for orphaned manifests, mismatches, and schema violations.
- Index fields: `version`, `generatedAt`, `totalSprints`, `activeSprints`, `completedSprints`, `sprints[]` (`id`, `title`, `status`, `owner`, `createdAt`, optional `startedAt`, `completedAt`, `completionMode`, `manifestPath`, `branch`, `pr`, `worktreePath`, `baseCommit`), `statistics`.

---

# 📝 2.4 Planning Phase — *Coding Forbidden Until Approved*

Before ANY implementation:
1. The LLM generates `execution-plan.md` and `backlog.yaml`.
2. The LLM maps every planned deliverable to one or more backlog items with observable acceptance criteria.
3. The LLM confirms no other active sprint changes protocol files if this sprint does.
4. The human reviews and explicitly approves (specific to this plan and sprint, S6).
5. The LLM records the approval in `request-log.md`.

Coding is forbidden until approved. Before writing the plan, read `documentation/reference/execution-plan-template.md`. The plan MUST cover: Objective, Scope (in/out), Deliverables, Acceptance Criteria, Testing Strategy, Deployment Approach (reference `architecture.yaml`), Completion Handoff and PR Policy (required branch push; whether a PR is desired; who owns it and when; LLM PR creation requires explicit human assignment), Release Decision (optional, human-executed only), Dependencies, Concurrent Sprints (other active sprints, overlap, protocol-file confirmation), Definition of Done (MUST reference project-wide DoD unless explicitly overridden).

## 2.4.1 Amending an Active Sprint (Handling Rule S4)

On follow-up tasks or scope changes during an active sprint:
1. **Identify scope change** and explain impact.
2. **Update** `execution-plan.md`.
3. **Update** `backlog.yaml` (items, acceptance, approval state, history).
4. **Update** `sprint-manifest.yaml` `goal`/`title` if the goal evolved significantly.
5. **Log** the request and interpretation in `request-log.md`.
6. **Approval gate:** if the change is substantial, the LLM MUST pause for human approval of the amended plan before proceeding.
7. **Maintain branch integrity:** do amended work on the existing feature branch (S11).

---

# ⚙️ 2.5 Execution Phase

Every sprint-relevant Human–LLM turn MUST be recorded in `request-log.md`: timestamp, human intent summary, LLM interpretation/response, decisions/questions/approvals/exceptions, resulting backlog/scope/state changes, and links to request IDs, backlog items, commits, files, or evidence. Commands are supporting evidence: record those that change state, produce validation/verification/publication evidence, or fail materially. Group related commands, prefer outcomes over raw output, and never record secrets or credentials. Optional: `code-summary.md` mapping files → request IDs.

The LLM implements only approved scope. When judgment materially affects behavior, trade-offs, or scope, record the choice and tie it to existing approval or return it to the human.

Before starting, blocking, unblocking, completing, deferring, cancelling, or materially revising an item, the LLM MUST update backlog state per §2.3.1. Status changes are part of execution.

## 2.5.1 Intentional Commit Protocol

The LLM MUST commit regularly after coherent work units (one independently explainable change), not accumulate the sprint into one commit. Do not commit merely because time elapsed or knowingly commit broken intermediate states (unless an explicitly approved diagnostic checkpoint).

Before every commit the LLM MUST:
1. Inspect `git status` and the staged diff.
2. Stage only approved sprint files; never absorb unrelated human changes.
3. Run validation for the work unit, or state why it is deferred.
4. Log staged scope, validation result, and commit command in `request-log.md`.

Commit messages MUST describe intent, not mechanics:
```text
sprint(<sprint-id>): <imperative intent>

Intent: <why and behavior established>
Requests: <REQ-IDs>
Validation: <checks and concise result>
```
Avoid vague subjects ("updates", "fix stuff").

The LLM MUST NOT push intermediate sprint commits by default. It pushes when work is complete, validated, verified, and ready for review (§2.8). The human may explicitly request an earlier backup/collaboration push.

## 2.5.2 Human Follow-Up Loop

After any LLM delivery turn the human may add follow-up work: **Stop → Clarify → Append → Continue**.

1. **Stop:** pause progression; do not start the follow-up or silently change priorities.
2. **Clarify:** ask only questions needed to make it actionable or resolve material ambiguity; otherwise go to Append.
3. **Append:** log in `request-log.md` and add an atomic backlog item (§2.3.1) at the end of `items` unless the human specifies position/priority/dependency. Preserve order of multiple follow-ups. Do not reorder existing items without human direction.
4. **Continue:** apply §2.4.1 amendment and approval rules; after answers/approvals are recorded, select the next ready item in declared order, state which item resumes, and continue.

Appending does not imply it runs next. A follow-up that substantially changes scope stays behind the human approval gate.

---

# 🧪 2.6 Validation Phase — *Mandatory Real Build + Test*

Every sprint MUST include a **real, executable** `validate_deliverable.sh`. Before writing, read `documentation/reference/validate-deliverable-example.sh`. Use stack-appropriate commands. The script MUST, in order:
1. Install dependencies
2. Build the project (MUST succeed)
3. Run the test suite (MUST pass)
4. Start local runtime (if applicable)
5. Perform health checks (manual or scripted)
6. Shut down local runtime
7. Run Cloud Build/Cloud Run dry-run deployment (if defined)

**Critical rule:** a sprint is not ready to close unless `validate_deliverable.sh` is **logically passable** (all referenced commands exist and are intended to succeed) and aligned with the project-wide DoD. If it cannot succeed due to environment issues, the LLM must log the failure in `verification-report.md`; closure then requires explicit human acceptance.

---

# 🔍 2.7 Verification Phase

Before writing, read `documentation/reference/verification-report-template.md`. `verification-report.md` must summarize completed items, partial implementations, deferred items, deviations from the plan, and reconciliation against every `backlog.yaml` item and status.

Before verification completes, the LLM MUST confirm every `done` item has acceptance evidence, every `blocked` item has a current blocker, and every `deferred`/`cancelled` item links to explicit human direction. Backlog/implementation differences are verification failures until corrected or human-accepted.

---

# 🔀 2.8 Completion Handoff — *Push Required, PR Optional*

Occurs after approved implementation, validation, verification, and learning artifacts are complete. The LLM MUST, in order:
1. Confirm the branch contains only approved sprint changes.
2. Update sprint artifacts with final evidence.
3. Create a final intent-focused commit if artifacts changed after the last coherent commit.
4. **Integrate latest main:** fetch `origin main`; if main moved past the base, rebase onto `origin/main`. Resolve conflicts only within approved scope (conflicts needing out-of-scope decisions go to the human). Re-run `validate_deliverable.sh`; record the new `baseCommit` and validation result in `request-log.md` and the manifest. First sprint to merge wins; later sprints rebase.
5. Push the feature branch (default first push unless the human approved another cadence).
6. Give the human: branch, head commit, base commit, validation result, known exceptions, and a concise completion recommendation.

Pushing does not mark the sprint `complete`; only the human can.

### Pull Request Policy
A PR is never an implicit completion gate. The human defines whether a PR is desired, who creates it (human, LLM, automation, other), and when, via `architecture.yaml`, the approved `execution-plan.md`, or an explicit turn. The LLM MUST NOT create or modify a PR unless the human explicitly assigns that responsibility. When a PR exists, record owner, status, URL; creation is not release authority. If an authorized push/PR action fails, stop, record the failure, and ask the human for access or a decision; an optional PR failure is not a completion failure unless the human made the PR part of approved criteria.

### Completion Handoff Rules

| Rule | Description |
|------|-------------|
| **S11** | A new feature branch MUST be created and verified at sprint initialization and used for all sprint changes. |
| **S12** | When sprint work is complete, the LLM MUST push the feature branch and record the result in `sprint-manifest.yaml` unless the human explicitly accepts a push exception. |
| **S13** | A sprint cannot close until either (a) the branch was pushed and recorded in `sprint-manifest.yaml`, or (b) the failed or omitted push was logged and explicitly accepted by the human. |
| **S14** | PR and release decisions are human-defined and independent from the protocol's branch-push handoff. |

### Human-Defined Release (optional, separate from completion)
The human decides whether, when, and how a release occurs and executes it. A release is never required to complete a sprint unless the human adds it to approved criteria. The LLM may prepare evidence, release notes, risk analysis, or non-mutating checks when approved. The LLM MUST NOT execute a mutating release command, create or push release tags, publish packages, or claim a release occurred without human-provided evidence. The protocol prescribes no release tool or workflow.

---

# 🏁 2.9 Sprint Completion

Before asking the human to complete, the LLM MUST present a completion packet: validation and verification results; completed/partial/deferred/deviated scope; pushed branch and head commit (or exact handoff failure); PR status only if PR policy makes it relevant; `retro.md` and `key-learnings.md`; and a recommendation to complete or force-complete with exceptions called out.

A sprint officially completes only when:
- `validate_deliverable.sh` is logically passable, or failures are documented and explicitly human-accepted
- The branch was pushed and recorded in `sprint-manifest.yaml`, or the failed/omitted push was logged and human-accepted
- `verification-report.md`, `retro.md`, and `key-learnings.md` exist
- The human says `Sprint complete` or `Force complete sprint`

After the declaration, the LLM records it, sets manifest status to `complete`, and reports final state. It does not perform a release. With multiple active sprints the declaration applies only to the sprint named (S6); if none is named, confirm before changing any status.

- `completionMode: normal` for `Sprint complete`; `completionMode: forced` for `Force complete sprint`.
- `status: blocked` requires explicit blockers when progress cannot continue.
- `status: cancelled` only when the human explicitly cancels.

## Worktree Cleanup

After completion (normal or forced) or cancellation, and after the PR is merged if applicable:
1. Confirm the sprint is completed/cancelled and the PR merged (if applicable). Keep the worktree until the PR has merged; it is the only local copy of planning artifacts while the PR is open.
2. Document cleanup in `request-log.md` before removal.
3. Return to the main worktree (cleanup and archive run from the main checkout and act only on the sprint named).
4. `git worktree remove .worktrees/sprint-<id>`
5. Use `--force` only if there are uncommitted changes AND the human confirmed they can be discarded.

Force-completed sprints without a PR and cancelled sprints are removed right after recording. `pre-worktree-remove` is blocking. `planning/sprint-<id>/` remains as the permanent record.

## 2.9.1 Learning Artifacts for Future Extraction

Write retrospective artifacts for reuse outside the conversation. Read `documentation/reference/retro-template.md` and `documentation/reference/key-learnings-template.md` before writing.

**Shared rules:**
- Use stable headings and IDs; never rely on position as identity.
- Keep records atomic (one claim, decision, or lesson).
- Link claims to request IDs, commits, validation output, or paths.
- Separate fact from interpretation and recommendation.
- Use explicit nouns, not context-dependent pronouns.
- Preserve disagreement and uncertainty.
- Use lowercase kebab-case tags and confidence `low|medium|high`.
- Exclude secrets, credentials, personal data, unnecessary transcript.
- Repeat essential context concisely.

**`retro.md` REQUIRED structure:** Outcome Summary; Observations (`OBS-nnn`: Type worked|friction|surprise|failure, Evidence, Observation, Interpretation, Impact); Partnership Review (`PART-nnn`: Human contribution, LLM contribution, Handoff quality effective|mixed|ineffective, Improvement); Follow-up Candidates (`FOLLOW-nnn`: Rationale, Suggested owner, Priority, Related evidence).

**`key-learnings.md` REQUIRED structure:** Learning Records (`LEARN-nnn`: Statement, Kind process|technical|architecture|collaboration|tooling, Derived from, Applies when, Does not apply when, Recommended action, Confidence, Tags, Supersedes).

Do not copy the whole retro into `key-learnings.md`; promote only lessons likely to change a future decision. If no durable lesson exists, say so explicitly.

---

### 2.10 Force Completion Override

If the human says `Force complete sprint`, the LLM may close the sprint even if `validate_deliverable.sh` would fail, tests are incomplete/failing, or the branch could not be pushed, as long as:
1. All known failures and gaps are documented under **Partial** or **Deferred** in `verification-report.md`.
2. Issues are recorded as atomic observations in `retro.md` and, when reusable, in `key-learnings.md`.
3. Any failed or omitted push is recorded in `sprint-manifest.yaml` and `request-log.md`.
4. `completionMode` is set to `forced`.

Force completion never authorizes a release.

---

# 🧮 3. Project-Wide Definition of Done (DoD)

A deliverable is Done only if:
- **Code quality:** adheres to project and `architecture.yaml` constraints; no TODOs or placeholder logic in production paths; stubs only in non-production paths or behind feature flags.
- **Testing:** tests for all new behavior (Jest for Node/TypeScript, stack-appropriate frameworks otherwise); mocks for external dependencies; `npm test` must pass; test deferral requires explicit human approval.
- **Deployment artifacts (if applicable):** Dockerfile, Cloud Build YAML, Cloud Run configs, IaC; they must integrate with `validate_deliverable.sh`.
- **Documentation:** rationale, trade-offs, notes; LLM hints (`llm_prompt`) where beneficial.
- **Traceability:** all code changes trace to a sprint, a request ID in `request-log.md`, and one or more intent-focused commits.

The human may explicitly accept missing or failing tests; the gaps MUST then be listed under **Deferred** in `verification-report.md` and recorded as evidence-backed observations in `retro.md`.

---

# 🧪 4. Testing Standards

- Tests required; Jest for Node/TypeScript, language-appropriate frameworks otherwise (pytest, go test)
- Tests live beside code or in `__tests__/`
- High coverage encouraged; external services mocked
- Tests must run as part of validation

---

# 📦 5. Deliverable Types

Every sprint must produce at least one of: code artifact, tests, deployment scripts, architecture documentation. All outputs must build, test, and integrate with the validation pipeline. Planning/Discovery sprints may be documentation-only; validation then lints, link-checks, and verifies structure.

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

For development guidance, see `documentation/reference/development-guidance.md`.
- Application/service code is TypeScript by default unless a service specifies another stack; scripts and infrastructure stay in native formats.
- kebab-case filenames; PascalCase classes/interfaces; camelCase functions/variables; UPPER_SNAKE_CASE constants.
- Log through a logging facade when possible: `info` useful info, `error` errors, `debug` deep insight. Log all network + filesystem operations with context.

---

# 🧯 8. Error Handling & Events

- Strong try/catch discipline; graceful service shutdown
- Validate environment variables
- Use Pub/Sub for service communication
- Normalize external events to the internal schema

---

# 👥 9. Collaboration Roles

Responsibility domains, not rigid titles, subject to the authority boundaries above.
- **Human Sponsor:** frames outcomes and constraints; approves plans, scope changes, exceptions, completion, releases; supplies context the repo cannot.
- **LLM Implementor:** produces plans and backlogs; implements approved work with traceability; creates coherent commits, validation evidence, and the completion handoff.
- **Architecture Partner:** analyzes cloud/platform design without silently overriding `architecture.yaml`; surfaces trade-offs and returns consequential decisions to the human.
- **Quality Partner:** defines and evaluates acceptance criteria; distinguishes verified facts, accepted exceptions, and unresolved risk.
- **Learning Partner:** converts evidence into atomic observations and reusable learnings, preserving uncertainty, applicability boundaries, and provenance.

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