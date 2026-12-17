# Next Sprints Quickstart

Written at the end of sprint-26-ea3pin (Concurrent Sprints Phase 2, 2026-12-17), for whoever starts sprint 27 and later, human or agent. It replaces `planning/sprint-25-96y05s/next-sprints-quickstart.md`. It covers what to do once after sprint 26 merges, how to run sprints now, and what is worth doing next.

The rules are in `architecture.yaml`, `AGENTS-uncompressed.md` and `CLAUDE.md`. This document is a guide to them, not a replacement. If anything here disagrees with them, they win. The user-facing guide is `documentation/getting-started/developers/running-sprints-in-parallel.md`.

---

## 1. What sprint 26 added

| Area | Now |
|------|-----|
| Cancelling | `update-sprint-status` with `status: cancelled` and a required `reason`. Records `cancelledAt` / `cancellationReason`, frees the S3 slot, and is final. |
| Cleanup | `cleanup-sprint` (preview) and `npm run sprint:cleanup` (removal) keep a worktree while its sprint is unmerged, while it has uncommitted changes, or while its branch has changes missing from the merge. Squash merges are recognized. `--force` skips the checks. |
| Archive | `archive-sprint` and `auto-archive-sprints` work on merged sprints in `planning/<id>/` (and legacy `planning/active/<id>/`), complete or cancelled. They refuse unmerged sprints and worktrees that still hold work. The move is an uncommitted change on main; commit it. |
| Status | `check-sprint-status` gives each finished sprint's worktree a verdict (safe to remove / keep until its PR merges / keep, holds work / not in the index) instead of calling it "orphaned". |
| Overlap | Optional `touches:` globs in the manifest. `check-sprint-status` warns when two active sprints change the same files and names hot files; `start-sprint` lists the other sprints' footprints. Warnings only. |
| Hot files | Listed once in `architecture.yaml` `llm_guidance.hot_file_policy`: protocol files, `CHANGELOG.md`, `package.json`. Versions change only at release. |
| Changelog | Sprints write `changelog.d/<sprint-id>.md`. `npm run changelog:compose` (on main) merges fragments into Unreleased; `-- --dry-run` previews. |
| AGENTS.md | `npm run compress:check` needs no API key: source hash (`config/agents-source.sha256`), numbered sections, rule IDs, cited files. `compress:all` writes the hash. |
| CI | `.github/workflows/ci.yml`: install, build, test, `compress:check` on pull requests and pushes to main (Node 20 and 22). No secrets. |
| Branches | `npm run sprint:branches` lists sprint branches that are safe to delete and prints the commands. Deletes nothing. |

---

## 2. Where things stand

| Item | State | Action (human) |
|------|-------|----------------|
| Sprint 26 branch `feature/sprint-26-ea3pin-concurrent-sprints-phase-2` | See the manifest's `publication` field for the pushed state and validation result | Review, merge, then say "Sprint complete" for sprint-26-ea3pin |
| PR #24 (sprint 24) | Open; its worktree is kept by cleanup until it merges | Merge or close |
| `feature/next` (b68bb14 + 1c147aa) | Fixes the manifests of sprints 1, 2, 18 and 21; not on main, no PR | Merge or open a PR. Until it lands, the index shows 3 validation warnings |
| Main checkout | Uncommitted edit to `planning/sprint-18-y4v2xi/sprint-manifest.yaml` (sprint 18 was force-completed on 2026-12-17) | Commit it on main, or let `feature/next` supersede it |
| Sprint 25 worktree | Merged; `check-sprint-status` says safe to remove | `npm run sprint:cleanup -- --sprint=sprint-25-96y05s` |
| Old sprint branches | `npm run sprint:branches` showed 13 safe to delete | Run the printed commands if you want them gone |
| `package-lock.json` | Gitignored, so CI uses `npm install` | Decide whether to commit it (see §6) |
| Next sprint | `sprint-27-<hash>` | Assigned by `start-sprint` |

---

## 3. One-time setup after sprint 26 merges

In the **main checkout** (`/Users/christophernavta/IdeaProjects/sprint-mcp`):

1. Update main: `git checkout main && git pull origin main`.
2. Rebuild the MCP server, which runs `dist/index.js` from the main checkout: `npm install && npm run build`. Then restart Claude Code (or reconnect `sprint-mcp-local`) so the new tools load. `minimatch` is a new dependency.
3. Refresh the index: `regenerate-sprint-index`.
4. Check: `check-sprint-status` should show no active sprints, with worktree verdicts for sprints 24, 25 and 26.
5. Clean up merged worktrees (sprint 25, and sprint 26 itself once merged): `cleanup-sprint` to preview, then `npm run sprint:cleanup -- --sprint=<id>`.
6. Compose the changelog: `npm run changelog:compose -- --dry-run`, then `npm run changelog:compose`, and commit `CHANGELOG.md` plus the deleted fragment on main.

---

## 4. Running a sprint

1. **Start** from the main checkout: "Start sprint" with a title and goal. The response lists the other active sprints and the files they change.
2. **Work** in a new session in the worktree: `cd .worktrees/sprint-27-<hash> && claude`. One session per sprint (S3a).
3. **Plan**: fill in the plan's Concurrent Sprints section, and list the files you expect to change under `touches` in the manifest. If you'll change `AGENTS-uncompressed.md`, `AGENTS.md` or `architecture.yaml`, confirm no other active sprint does (Protocol-file rule).
4. **Implement**: log every request in `request-log.md`, and keep `backlog.yaml` current. Write changelog entries to `changelog.d/<sprint-id>.md`, never to `CHANGELOG.md`. Don't change versions.
5. **Protocol changes**: after editing `AGENTS-uncompressed.md`, the human exports `ANTHROPIC_API_KEY` in their shell (never in chat or files), then run `npm run compress:all` in the worktree. Commit `AGENTS.md` and `config/agents-source.sha256`. `npm run compress:check` must pass; CI enforces it.
6. **Hand off**: `git fetch origin && git rebase origin/main`, re-run `validate_deliverable.sh`, push, and record the push in the manifest. Open a PR only if the human assigns it (S14).
7. **Finish**: the human says "Sprint complete" naming the sprint. After the PR merges: update main → `regenerate-sprint-index` → cleanup → optional `archive-sprint` (commit the move).

**Cancel**: only on the human's instruction, with a reason: `update-sprint-status` with `sprintId`, `status: cancelled` and `reason`. Push anything worth keeping first.

**Which sprint a tool acts on**: `update-sprint-status` and `complete-sprint` take `sprintId` or `cwd`. With several sprints active, pass one; otherwise the call is refused.

---

## 5. Messages you'll see

| Message | Meaning | Do |
|---------|---------|----|
| `already at the limit of 3 (Rule S3)` | 3 sprints are active | Complete or cancel one, or raise `concurrency.maxActiveSprints` (human) |
| `Cannot cancel without a reason` | `cancelled` needs `reason` | Ask the human for the reason |
| `Sprint is cancelled; its status cannot change to …` | Cancelled is final | Start a new sprint instead |
| `❌ Cannot clean up: … safe to remove` | Unmerged, uncommitted changes, or work missing from the merge | Merge or push the work; `--force` only with the human's OK |
| `Sprint is not merged into the main checkout yet` (archive) | Manifest only in a worktree or on a branch | Merge the PR, update main, `regenerate-sprint-index` |
| `Sprint worktree still holds work that is not merged` (archive) | Commits or changes after the merge | Merge or discard them, or clean up first |
| `⚠️  Possible merge conflicts between active sprints` | Two sprints change the same files | Coordinate; first to merge wins, the other rebases |
| `AGENTS.md is out of date` (compress:check) | Protocol source changed without recompressing, or structure lost | `npm run compress:all` with the key in the human's shell |
| `INVALID_TOUCHES` (index validation) | `touches` is not a list of globs | Fix the manifest; invalid values are ignored |

---

## 6. Recommended next sprints

| # | Candidate | Why | Size |
|---|-----------|-----|------|
| 1 | **Sprint dependencies (R7)** | `dependsOn` in the manifest, and stacked sprints based on another sprint's branch (needs a human-approved non-main base; `start-sprint` always uses main today) | Medium |
| 2 | **Runtime isolation (R9)** | Per-sprint ports and env for projects with a local runtime; hooks get a sprint-specific port range. Not needed by sprint-mcp itself (stdio) | Medium |
| 3 | **Commit the lockfile** | `package-lock.json` is gitignored, so CI installs whatever versions resolve that day. Committing it would allow `npm ci` and reproducible builds. Human decision | Small |
| 4 | **Archive commits** | `archive-sprint` leaves an uncommitted move on main. A helper could commit it (with the human's approval) so the main checkout doesn't drift | Small |
| 5 | **LLM validation on protocol PRs** | `compress:validate` needs a key, so CI runs only `compress:check`. A repository secret and a job limited to PRs touching protocol files would add semantic validation | Small; needs a human decision on secrets |
| 6 | **Overlap from `touches` at plan approval** | Overlap is reported, never enforced. An approval-time check could require the plan to acknowledge each hot-file overlap | Small |

A sprint that changes protocol files (1 and 6 probably do) must be the only active sprint doing so.

---

## 7. Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| New tool behavior missing | MCP server still running the old `dist/` | `npm install && npm run build` in the main checkout; restart the session |
| `check-sprint-status` lists a worktree as "not in the sprint index" | Index is stale, or the directory isn't a sprint | `regenerate-sprint-index`, then inspect it |
| A merged sprint's worktree is still "keep" | Branch has commits or files changed after the merge | Look at the listed files; merge them in a new PR or discard them |
| `compress:check` fails only on the missing hash | `AGENTS.md` predates sprint 26's hash file | Recompress once with `compress:all` |
| CI fails on install | A dependency release broke resolution (no lockfile) | Pin the version in `package.json`, or adopt #3 in §6 |
| `RepoLockTimeoutError` naming a holder | Another session is in a repo-level operation | Wait and retry; locks older than 10 minutes are reclaimed |
