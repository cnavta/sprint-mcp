# Running Sprints in Parallel

**Goal**: Run two or more sprints at the same time, each in its own Claude session and git worktree, and finish them without losing work or tripping over each other.

**Audience**: Developers who have run at least one sprint ([Developer Quickstart](./QUICKSTART-DEVELOPERS.md)).

---

## How it works

- Up to `concurrency.maxActiveSprints` sprints can be active at once (default **3**, set in `planning/sprint-config.yaml`). A sprint is active until it is `complete` or `cancelled`.
- Each sprint has its own worktree (`.worktrees/<sprint-id>/`), its own branch (`feature/<sprint-id>-<description>`), and its own planning directory. Every sprint branches from `origin/main` (or `main`), never from whatever the main checkout has checked out.
- Each Claude session works on exactly one sprint: the one whose worktree it was started in. The main checkout is only for repo-level operations: starting sprints, status, the sprint index, cleanup, and archiving.
- The sprint index (`planning/sprint-index.yaml`) is a local cache. Don't commit it. sprint-mcp tools update it under a repo lock (`planning/.sprint.lock`), so two sessions can't corrupt it.

---

## 1. Start two sprints

In a Claude session opened in the main checkout:

```
Start sprint: "Rate limiting" — goal: add per-user rate limits
```

`start-sprint` creates the worktree and reports the sprint ID, for example `sprint-30-k2x9qa`. Start the second sprint the same way. Its report lists the first sprint and **the files that sprint already changes**, so your plan can name any overlap.

If the limit is reached, `start-sprint` refuses and lists the active sprints. Complete or cancel one, or raise the limit in `planning/sprint-config.yaml`; raising it is the human's decision.

## 2. One session per worktree

Open a separate terminal and Claude session in each worktree:

```bash
cd .worktrees/sprint-30-k2x9qa && claude
cd .worktrees/sprint-31-m4h7pd && claude   # in a second terminal
```

Each session works only in its own worktree, and never edits another sprint's worktree, branch, or planning files. Install dependencies in each worktree with `npm ci` (the lockfile is committed, so every worktree gets the same versions).

If your project starts local services, use the values hooks receive instead of fixed ports and names: `SPRINT_PORT_BASE` (10 ports reserved for the sprint, `4000 + 10 × sprint number`), `SPRINT_SLUG` (for container and database names) and `SPRINT_NUMBER`.

Two rules for shared git state:

- **Never use bare `git stash`.** The stash stack is shared by all worktrees, so `git stash pop` can apply another session's changes. Use a WIP commit instead.
- When a tool needs to know which sprint you mean (`update-sprint-status`, `complete-sprint`), pass `sprintId` or your worktree path as `cwd`. With several sprints active, a call that names neither is refused rather than guessed.

## 3. Declare what you'll change

In the sprint plan's **Concurrent Sprints** section, list the other active sprints and any overlap with them. Record the files and globs your sprint expects to change in its manifest, `planning/<sprint-id>/sprint-manifest.yaml`:

```yaml
touches:
  - src/services/rate-limit/**
  - src/config/limits.ts
```

`touches` is optional. Overlap detection also uses the files your branch has actually changed, but declaring them warns the other sprints before you've committed anything.

**Acknowledge overlap before you start.** When your sprint overlaps another active sprint, `update-sprint-status` won't move it from `planning` to `in-progress` until the plan's Concurrent Sprints section names that sprint's ID and every hot file you both change. The refusal tells you exactly what to add, for example:

```
❌ Sprint sprint-31-m4h7pd: cannot start implementation until the plan acknowledges its overlap with other active sprints.
- sprint-30-k2x9qa: add hot file(s) AGENTS-uncompressed.md (both change: AGENTS-uncompressed.md, src/config/limits.ts)
```

Say in the plan how you'll handle it (who changes what, who merges first). The tool only checks that it's named; you approve the handling with the plan.

## 4. Check status and overlap

From any session:

```
Check sprint status
```

`check-sprint-status` shows:

- every active sprint with its worktree, branch, base commit, and how many commits it is behind main;
- **overlap warnings**: each pair of active sprints that change the same files, or whose `touches` globs may select the same files;
- each finished sprint's worktree, and whether it is safe to remove.

A warning looks like this:

```
⚠️  Possible merge conflicts between active sprints (1 pair(s)):
- sprint-30-k2x9qa ↔ sprint-31-m4h7pd — includes hot file(s): AGENTS-uncompressed.md
  Both change: AGENTS-uncompressed.md, src/config/limits.ts
```

Overlap warnings never block anything. They tell you to coordinate: the first sprint to merge wins, and the other rebases onto main and resolves the conflicts before its handoff.

### Hot files

Some files are changed by nearly every sprint and conflict on merge. `architecture.yaml` lists them under `llm_guidance.hot_file_policy`:

| File | Rule |
|---|---|
| `AGENTS-uncompressed.md`, `AGENTS.md`, `architecture.yaml` | Only one active sprint at a time may change them. After changing `AGENTS-uncompressed.md`, recompress `AGENTS.md` (`npm run compress:all`, with the API key exported in your shell). `npm run compress:check` needs no key and fails when `AGENTS.md` is stale. |
| `CHANGELOG.md` | Don't edit it from a sprint. Write `changelog.d/<sprint-id>.md` instead. On main, `npm run changelog:compose` merges the fragments into the Unreleased section. |
| `package.json` (version) | Versions change only in the human release step. |

## 5. When one sprint needs another

**Depend on it.** If your sprint needs another sprint's work to land first, list it in the manifest (or pass `dependsOn` to `start-sprint`):

```yaml
dependsOn:
  - sprint-30-k2x9qa
```

Your sprint still starts from main and you can plan and build it, but it can't be handed off until `sprint-30-k2x9qa` has merged: `update-sprint-status` refuses `verifying`, `published` and `complete`, and `complete-sprint` refuses normal completion. `check-sprint-status` shows each dependency's state. If a dependency is cancelled, you decide whether to remove it from `dependsOn` or cancel the dependent sprint. "Force complete sprint" completes anyway and lists what was unmet.

**Stack on it.** If you can't even start without the other sprint's unmerged code, you can approve stacking: the new sprint starts from the other sprint's branch instead of main.

```
Start sprint: "Rate limit dashboard", stacked on sprint-30-k2x9qa — I approve stacking
```

The agent passes `stackOn` and `stackApproved: true` to `start-sprint`, which refuses without your approval. While the base sprint is open, `check-sprint-status` shows how far you are behind its branch. When it squash-merges, rebase onto main with the command `check-sprint-status` prints:

```bash
git rebase --onto origin/main <baseCommit>
```

A plain `git rebase origin/main` would replay the base sprint's commits on top of its own squash commit. After rebasing, update `baseCommit` in the manifest; the handoff is then allowed.

**Backlog items across sprints.** A backlog item can depend on another sprint's item: `dependencies: ["sprint-30-k2x9qa:BL-004"]`. `npm run backlog:check` checks your backlog, including that the other sprint's item is `done` before yours starts.

## 6. Hand off

Before the completion handoff push, each sprint rebases onto the latest main and re-runs its validation:

```bash
git fetch origin
git rebase origin/main
./planning/<sprint-id>/validate_deliverable.sh
```

## 7. Cancel a sprint

Only the human cancels a sprint, and must give a reason:

```
Cancel sprint-31-m4h7pd — reason: superseded by sprint-30
```

The agent calls `update-sprint-status` with `status: cancelled` and the reason. The sprint stops counting toward the limit. `cancelled` is final: the sprint can't be completed or reopened afterwards. Push any work worth keeping first.

## 8. After a sprint's PR merges: clean up and archive

Order matters. From the main checkout:

1. **Update main:** `git checkout main && git pull`.
2. **Refresh the index:** run `regenerate-sprint-index` (or `npm run sprint:index:regenerate`). The sprint's artifacts are now in `planning/<sprint-id>/`.
3. **Remove the worktree:** ask for `cleanup-sprint` to preview, then run:

   ```bash
   npm run sprint:cleanup -- --sprint=sprint-30-k2x9qa
   ```

   The worktree is removed only if the sprint is merged (squash merges count) or cancelled, it has no uncommitted changes, and its branch has no changes missing from the merge. Otherwise it's kept and the reasons are listed. While a sprint's PR is open, its worktree holds the only local copy of its planning files, so it's always kept.
4. **Archive (optional):** `archive-sprint` with the sprint ID moves `planning/<sprint-id>/` to `planning/archive/<year>/<sprint-id>/`. Pass `commit: true` to commit just that move on the main checkout's current branch (it never pushes, and refuses if you already have staged changes), or commit it yourself.

`--force` skips the cleanup checks and discards whatever is in the worktree. Use it only when you are sure.

Sprint branches are left in place. To see which ones are safe to delete, run `npm run sprint:branches` (add `-- --fetch` to fetch origin first). It deletes nothing; it lists branches whose sprint is merged with nothing missing, and prints the `git branch -D` / `git push origin --delete` commands for you to run.

---

## Quick reference

| Task | Tool or command |
|---|---|
| Start a sprint | `start-sprint` (title, goal, owner; optional `dependsOn`, or `stackOn` + `stackApproved`) |
| See active sprints, overlap, worktrees | `check-sprint-status` |
| Change status | `update-sprint-status` (pass `sprintId` or `cwd`) |
| Cancel | `update-sprint-status` with `status: cancelled` and `reason` |
| Complete | `complete-sprint` (`completionMode: normal` or `forced`) |
| Preview worktree cleanup | `cleanup-sprint` |
| Remove worktrees | `npm run sprint:cleanup -- --sprint=<id>` |
| List deletable sprint branches | `npm run sprint:branches` (read-only) |
| Archive | `archive-sprint` (`dryRun: true` to preview, `commit: true` to commit the move), `auto-archive-sprints` |
| Check a backlog | `npm run backlog:check` (in the worktree, or `-- <sprint-id>`) |
| Rebuild the index | `regenerate-sprint-index` |
| Check `AGENTS.md` without a key | `npm run compress:check` |
| Merge changelog fragments | `npm run changelog:compose` (`-- --dry-run` to preview) |
