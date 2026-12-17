# Next Sprints Quickstart

Written at the end of sprint-27-iicxrj (Sprint Dependencies and Post-Merge Hygiene, 2026-12-17), for whoever starts sprint 28 and later, human or agent. It replaces `planning/sprint-26-ea3pin/next-sprints-quickstart.md`. It covers what to do once after sprint 27 merges, how to run sprints now, and what is worth doing next.

The rules are in `architecture.yaml`, `AGENTS-uncompressed.md` and `CLAUDE.md`. This document is a guide to them, not a replacement. If anything here disagrees with them, they win. The user-facing guide is `documentation/getting-started/developers/running-sprints-in-parallel.md`.

---

## 1. What sprint 27 added

| Area | Now |
|------|-----|
| Dependencies | Optional `dependsOn` (sprint IDs) in the manifest, or `start-sprint` `dependsOn`. The sprint starts from main; its handoff waits until every dependency has merged into main. |
| Stacked sprints | `start-sprint` `stackOn: <id>` + `stackApproved: true`, only after the human approves stacking. Starts from the other active sprint's branch tip; records `baseCommit`, `baseSprint`, `baseBranch`; the base joins `dependsOn`. |
| Handoff gate | `update-sprint-status` refuses `verifying` / `published` / `complete`, and `complete-sprint` refuses normal completion, while a dependency is unmerged or a stacked branch isn't rebased onto main. Forced completion completes and lists what was unmet. |
| Status | `check-sprint-status` shows each active sprint's dependencies and their state, "Behind base <branch>" for a stacked sprint, and the `git rebase --onto origin/main <baseCommit>` command once its base merged. |
| Overlap acknowledgement | `planning → in-progress` is refused while the sprint overlaps another active sprint and the plan's "Concurrent Sprints" section doesn't name that sprint and every shared hot file. |
| Backlog check | `npm run backlog:check [-- <sprint-id or path>]` checks `backlog.yaml` against §2.3.1, including cross-sprint item dependencies (`sprint-<id>:BL-<n>`). |
| Archive commits | `archive-sprint` / `auto-archive-sprints` `commit: true` commit exactly the moved paths (and the knowledge base if extraction changed it) on the main checkout's current branch; never push; refuse if something is already staged. |
| Lockfile | `package-lock.json` is committed; CI and validation use `npm ci`. |
| Hooks | Hooks get `SPRINT_NUMBER`, `SPRINT_SLUG` (`sprint_27_iicxrj`), `SPRINT_PORT_BASE` (`4000 + 10 × number`). |
| `complete-sprint` | Next steps follow merge → `regenerate-sprint-index` → `cleanup-sprint` → optional `archive-sprint`; no more `git worktree remove`. |
| Repo data | Completion metadata for sprints 1, 2, 18 and 21 restored (from the deleted `feature/next`); sprint 18 is `complete`, index validation has 0 warnings. |
| Changelog | Sprint 26's fragment was composed into `CHANGELOG.md`; `changelog.d/sprint-27-iicxrj.md` waits for the next compose. |

---

## 2. Where things stand

| Item | State | Action (human) |
|------|-------|----------------|
| Sprint 27 branch `feature/sprint-27-iicxrj-sprint-dependencies-and-post-m` | See the manifest's `publication` field for the pushed state and validation result | Review, merge, then say "Sprint complete" for sprint-27-iicxrj |
| Main checkout | On `unjust/floamy-sweet`, not `main` | `git checkout main && git pull` |
| Worktrees of sprints 24, 25, 26 | Merged; `check-sprint-status` says safe to remove | `npm run sprint:cleanup -- --sprint=<id>` for each (and sprint 27 once merged) |
| Old sprint branches | `npm run sprint:branches` lists the deletable ones | Run the printed commands if you want them gone |
| `npm run release` | Points to `scripts/release.js`, which doesn't exist (found in sprint 26, still open) | Decide whether to restore it (see §6) |
| Next sprint | `sprint-28-<hash>` | Assigned by `start-sprint` |

---

## 3. One-time setup after sprint 27 merges

In the **main checkout** (`/Users/christophernavta/IdeaProjects/sprint-mcp`):

1. Update main: `git checkout main && git pull origin main`.
2. Rebuild the MCP server, which runs `dist/index.js` from the main checkout: `npm ci && npm run build`. `npm ci` works now that the lockfile is committed; if an untracked `package-lock.json` blocks the pull, delete it first (the committed one replaces it). Then restart Claude Code (or reconnect `sprint-mcp-local`) so the new tool arguments (`dependsOn`, `stackOn`, `stackApproved`, `commit`) load.
3. Refresh the index: `regenerate-sprint-index`. Expect 0 validation warnings and no active sprints.
4. Clean up merged worktrees (sprints 24–27): `cleanup-sprint` to preview, then `npm run sprint:cleanup -- --sprint=<id>`.
5. Optionally archive old sprints with `commit: true`, then push main.

---

## 4. Running a sprint

1. **Start** from the main checkout: "Start sprint" with a title and goal. Name dependencies if the sprint needs another sprint's work (`dependsOn`). Stack only if you approve it explicitly ("stacked on sprint-N-…, I approve stacking").
2. **Work** in a new session in the worktree: `cd .worktrees/sprint-28-<hash> && npm ci && claude`. One session per sprint (S3a).
3. **Plan**: fill in the plan's Dependencies and Concurrent Sprints sections, and list your files under `touches`. Name every overlapping active sprint and shared hot file in Concurrent Sprints, or `in-progress` is refused. If you'll change `AGENTS-uncompressed.md`, `AGENTS.md` or `architecture.yaml`, confirm no other active sprint does (Protocol-file rule).
4. **Implement**: log every request in `request-log.md`; keep `backlog.yaml` current and run `npm run backlog:check` after edits. Write changelog entries to `changelog.d/<sprint-id>.md`. Don't change versions.
5. **Protocol changes**: after editing `AGENTS-uncompressed.md`, the human exports `ANTHROPIC_API_KEY` in their shell (never in chat or files), then run `npm run compress:all` in the worktree. Commit `AGENTS.md` and `config/agents-source.sha256`. `npm run compress:check` must pass; CI enforces it.
6. **Hand off**: `git fetch origin && git rebase origin/main` (a stacked sprint whose base merged: `git rebase --onto origin/main <baseCommit>`), re-run `validate_deliverable.sh`, update `baseCommit`, push, record the push in the manifest. The handoff gate refuses while dependencies are unmet. Open a PR only if the human assigns it (S14).
7. **Finish**: the human says "Sprint complete" naming the sprint. After the PR merges: update main → `regenerate-sprint-index` → cleanup → optional `archive-sprint` with `commit: true`.

**Cancel**: only on the human's instruction, with a reason: `update-sprint-status` with `sprintId`, `status: cancelled` and `reason`. A sprint that depends on a cancelled sprint is blocked at handoff until the human removes the dependency or cancels it too.

---

## 5. Messages you'll see

| Message | Meaning | Do |
|---------|---------|----|
| `cannot start implementation until the plan acknowledges its overlap with other active sprints` | Another active sprint overlaps and the plan's Concurrent Sprints section doesn't name it or a shared hot file | Add what the message lists, say how it's handled, retry |
| `cannot move to verifying while its dependencies are unmet (R7)` (or `cannot complete`) | A `dependsOn` sprint hasn't merged, or a stacked branch isn't rebased onto main | Wait for the merge; rebase as shown; or the human removes the dependency / force-completes |
| `Base sprint merged: rebase onto main in the worktree with` … | The stacked sprint's base squash-merged | Run the printed `git rebase --onto` in the worktree, re-validate, update `baseCommit` |
| `Cannot stack on <id> without the human's approval` | `stackOn` without `stackApproved` | Ask the human; or use `dependsOn` and start from main |
| `Cannot stack on <id>: it is complete` / `already merged` | The base is finished | Start from main; use `dependsOn` until it merges |
| `dependsOn names sprints that are not in the sprint index` | Typo or stale index | Check IDs; `regenerate-sprint-index` |
| `already has staged changes, which the archive commit would mix with the move` | `archive-sprint` `commit: true` with something staged | Commit or unstage it, or archive without `commit` |
| `UNKNOWN_DEPENDENCY` / `DEPENDENCY_CYCLE` / `INCOMPLETE_STACK_BASE` (index validation) | Manifest dependency fields are inconsistent | Fix the manifest |
| `already at the limit of 3 (Rule S3)` | 3 sprints are active | Complete or cancel one, or raise `concurrency.maxActiveSprints` (human) |
| `AGENTS.md is out of date` (compress:check) | Protocol source changed without recompressing | `npm run compress:all` with the key in the human's shell |

---

## 6. Recommended next sprints

| # | Candidate | Why | Size |
|---|-----------|-----|------|
| 1 | **Runtime values for validation scripts (R9, rest)** | Hooks get `SPRINT_PORT_BASE` / `SPRINT_SLUG`, but `validate_deliverable.sh` doesn't. A `npm run sprint:env` (prints `export` lines for the current worktree) and protocol text would let validation of projects with local runtimes run side by side | Small |
| 2 | **Record a rebase in the manifest** | After a rebase the agent edits `baseCommit` by hand. A tool option (e.g. `update-sprint-status` `rebasedOnto`) could record the new base and validation result | Small |
| 3 | **`backlog:check` in CI** | Run it for every sprint backlog a PR changes, so contract drift is caught in review | Small |
| 4 | **LLM validation on protocol PRs** | CI runs only the key-free `compress:check`. A repository secret and a job limited to PRs touching protocol files would add semantic validation | Small; needs a human decision on secrets |
| 5 | **Release script** | `npm run release` points to the missing `scripts/release.js`; `CLAUDE.md` documents `brat release`. Restore the script or correct the docs | Small–medium |
| 6 | **Dependency graph view** | `check-sprint-status` shows dependencies per sprint; a combined view (which sprint unblocks which) helps when several sprints are stacked | Small |

A sprint that changes protocol files (2, 3 and 5 probably do) must be the only active sprint doing so.

---

## 7. Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| New tool arguments missing | MCP server still running the old `dist/` | `npm ci && npm run build` in the main checkout; restart the session |
| `npm ci` fails: lockfile out of sync | `package.json` changed without `npm install` | Run `npm install`, commit the updated `package-lock.json` |
| A stacked sprint's rebase replays the base sprint's commits | Used `git rebase origin/main` after a squash merge | `git rebase --abort`, then `git rebase --onto origin/main <baseCommit>` |
| `in-progress` refused for a sprint whose plan names the other sprint | A shared hot file isn't named in the Concurrent Sprints section, or the name is outside that section | Put the sprint ID and hot files under the "Concurrent Sprints" heading |
| A dependency shows "not in the index" | Stale index, or the sprint was archived under another ID | `regenerate-sprint-index`; fix the ID in `dependsOn` |
| `RepoLockTimeoutError` naming a holder | Another session is in a repo-level operation | Wait and retry; locks older than 10 minutes are reclaimed |
