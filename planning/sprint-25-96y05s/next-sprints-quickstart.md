# Next Sprints Quickstart

Written at the end of sprint-25-96y05s (Concurrent Active Sprints, 2026-12-16), for whoever starts sprint 26 and later, human or agent. It covers what to do once after sprint 25 merges, how to run a sprint now that up to three can be active at once, and what is worth doing next.

The rules themselves are in `architecture.yaml`, `AGENTS-uncompressed.md` (§2.1–§2.2.1, §2.8) and `CLAUDE.md`. This document is a guide to them, not a replacement. If anything here disagrees with them, they win.

---

## 1. Where things stand

| Item | State | Action |
|------|-------|--------|
| Sprint 25 branch `feature/sprint-25-96y05s-concurrent-active-sprints` | Pushed; validation passes (563 tests); based on `main` at 269164d | Review, merge, then say "Sprint complete" for sprint-25-96y05s |
| PR #24 (Sprint 24, `feature/sprint-24-sxffhq-...`) | Open; manifest on the branch says `complete` | Merge. It conflicts with sprint 25 on `planning/sprint-index.yaml` (see §2) |
| `feature/next` (b68bb14, "Close out stale sprints and regenerate sprint index") | Pushed, no PR, not on `main` | Merge or open a PR. Same index conflict |
| Old `feature/sprint-10…15-*` and `feat/*` branches | Not merged by name (squash-merged earlier) | Safe to leave; optional cleanup (§6) |
| Next sprint number | `sprint-26-<hash>` | Assigned automatically by `start-sprint` |

**Merge order does not matter.** Whichever branch merges second will hit a modify/delete conflict on `planning/sprint-index.yaml` (and `sprint-index.yaml.backup`). Resolve it by keeping the deletion:

```bash
git rm planning/sprint-index.yaml planning/sprint-index.yaml.backup
git rebase --continue   # or git commit, if merging
```

The index is now a local, gitignored cache that rebuilds itself, so nothing is lost.

---

## 2. One-time setup after sprint 25 merges

Run these in the **main checkout** (`/Users/christophernavta/IdeaProjects/sprint-mcp`), not in a worktree.

1. **Drop the local index edits.** If you skip this, `git pull` refuses: the main checkout has local changes to the two index files, and sprint 25 deletes them from git.
   ```bash
   git checkout -- planning/sprint-index.yaml planning/sprint-index.yaml.backup
   git pull origin main
   ```
   After the pull, the files remain on disk as untracked, ignored files and are used as the cache.

2. **Rebuild the MCP server.** `.mcp.json` runs `dist/index.js` from the main checkout, so the concurrency features only work after a rebuild:
   ```bash
   npm install && npm run build
   ```
   Then restart Claude Code (or reconnect the `sprint-mcp-local` server) so it loads the new `dist/`.

3. **Check the result.** Call `check-sprint-status`. It should report `0 of 3 allowed` and `Capacity for 3 more sprint(s)` once sprint 25 is complete. If anything looks wrong, run `regenerate-sprint-index`.

4. **(Optional) Change the limit.** Edit `planning/sprint-config.yaml`:
   ```yaml
   concurrency:
     maxActiveSprints: 3
   ```
   The value is a human decision (rule S3). An invalid value falls back to 3.

---

## 3. Starting a sprint

1. In a session in the **main checkout**, say **"Start sprint"** with a title and goal. The `start-sprint` tool:
   - refuses if 3 sprints are already active, and lists them;
   - otherwise allocates `sprint-<n>-<hash>` under the repo lock;
   - creates `.worktrees/sprint-<n>-<hash>/` on `feature/sprint-<n>-<hash>-<slug>` from the freshly fetched `origin/main` (never from whatever the main checkout has checked out);
   - writes `planning/<id>/sprint-manifest.yaml` (with `baseCommit`) and `request-log.md` inside the worktree.

   Its response lists the other active sprints, so you can spot overlapping work.

2. **Open a new Claude Code session in the worktree** and do all sprint work there:
   ```bash
   cd .worktrees/sprint-26-<hash> && claude
   ```
   One session per sprint (S3a). The main-checkout session is for repo-level operations only: start, status, index, archive and cleanup.

3. Follow the usual lifecycle in the worktree: plan → human approval → implement (log every request in `request-log.md`) → `validate_deliverable.sh` → verification report, retro, key learnings → handoff. A good model for the `validate_deliverable.sh` checks is `planning/sprint-25-96y05s/validate_deliverable.sh`.

---

## 4. Rules for parallel sprints (cheat sheet)

| Rule | In practice |
|------|-------------|
| **S3** – up to `maxActiveSprints` (3) active | A sprint is active until `complete` or `cancelled`. Sprints that exist only on a branch (worktree removed, not merged) count too. |
| **S3a** – one sprint per session | The bound sprint is the worktree you are in. |
| **S3b** – isolation | Never edit another sprint's worktree, branch or planning files. Read them, and cite them by ID. |
| **S3c** – shared state via tools | Index, archive, worktrees and ID allocation change only through sprint-mcp tools (they take `planning/.sprint.lock`). Never commit `planning/sprint-index.yaml`. |
| **S6** – approvals name a sprint | With several sprints active, "Sprint complete" must name the sprint ID, or the agent confirms which one before acting. |
| **Protocol-file rule** | Only one active sprint at a time may change `AGENTS-uncompressed.md`, `AGENTS.md` or `architecture.yaml`. Say so in the plan, after checking `check-sprint-status`. |
| **Git stash** | The stash stack is shared by all worktrees. Use WIP commits instead of bare `git stash`. |

**Telling tools which sprint you mean.** `update-sprint-status` and `complete-sprint` resolve the sprint in this order:
1. explicit `sprintId`;
2. your `cwd`, if it is inside `.worktrees/sprint-<id>/`;
3. the server's own working directory;
4. the only active sprint.

If none of these settles it, they refuse and list the candidates. The MCP server's working directory is the main checkout, not your worktree, so **pass `sprintId` or `cwd`** when more than one sprint is active.

---

## 5. Handoff and completion

1. Commit the final artifacts in the worktree.
2. Integrate with main. The first sprint to merge wins; later ones rebase:
   ```bash
   git fetch origin main
   git rebase origin/main          # only if main moved past baseCommit
   ./planning/<id>/validate_deliverable.sh
   ```
   Record the new base and the validation result in `request-log.md` and the manifest.
3. Push the branch and record `publication.branchPushedAt` in the manifest (S12). Open a PR only if the human assigns it to you (S14).
4. The human says **"Sprint complete" for sprint-<id>**. Then, from the main checkout:
   - `archive-sprint` (optional; also extracts knowledge into `planning/knowledge/knowledge-base.yaml`)
   - `cleanup-sprint` with the sprint ID, to remove the worktree. Planning artifacts are kept.

**Cancelling a sprint.** `update-sprint-status` cannot set `cancelled` yet (see §6). For now, set `status: cancelled` in the sprint's manifest by hand, commit it on the sprint branch, and run `regenerate-sprint-index`. That frees a slot.

---

## 6. Recommended next sprints

These come from `retro.md` (FOLLOW-001…004) and from the Phase 2/3 items in `concurrent-sprints-recommendation.md`, which were out of scope for sprint 25. They are roughly ordered by value for the effort.

| # | Candidate | Why | Size |
|---|-----------|-----|------|
| 1 | **`cancelled` in `update-sprint-status`** (FOLLOW-002) | `cancelled` is a terminal status that frees capacity, but no tool can set it | Small |
| 2 | **Archive and cleanup guards (R10)** | Stop `archive-sprint` and `cleanup-sprint` from acting on another session's active sprint, and add worktree-lock awareness | Small–medium |
| 3 | **Overlap detection (R6)** | A `touches:` list in the manifest; `start-sprint` and `check-sprint-status` warn when active sprints declare overlapping paths; changelog fragments so sprints don't conflict on `CHANGELOG.md` | Medium |
| 4 | **Compression check in CI** (FOLLOW-004) | The compressor broke unnoticed after Sprint 20 (retired model, invented file links). Run `compress:validate` whenever protocol files change | Small–medium |
| 5 | **Sprint dependencies (R7)** | `dependsOn` in the manifest, and stacked sprints based on another sprint's branch (needs a human-approved non-main base) | Medium |
| 6 | **Runtime isolation (R9)** | Per-sprint ports and env for projects with a local runtime. Not needed for sprint-mcp itself (a stdio server) | Medium |
| 7 | **Branch hygiene** | Delete merged `feature/sprint-*` and `feat/*` branches. They don't block anything: their sprints are on disk, so the index ignores the branches | Small |

A sprint that touches protocol files (items 2, 3 and 5 probably do) must be the only active sprint doing so. Schedule those one at a time.

---

## 7. Regenerating `AGENTS.md`

Needed whenever `AGENTS-uncompressed.md` changes significantly. Never edit `AGENTS.md` by hand.

```bash
export ANTHROPIC_API_KEY=...        # in your shell; don't paste it into chat or files
npm run compress:all                # extract → compress → validate
```

- Run it **from the sprint worktree**. It reads `AGENTS-uncompressed.md` and `config/compression-config.json` from the current checkout.
- The model is set in one place: `src/compression/model.ts` (`claude-sonnet-5-5`). Update it there when the model is retired.
- Validation fails if `AGENTS.md` cites a `documentation/` file that doesn't exist. To stop the compressor citing a file, add it to `excludedReferenceFiles` in `config/compression-config.json`.
- Semantic invariants are generated by an LLM, so their count varies between runs (50–63 in sprint 25). What matters is a full PASS.
- Commit `AGENTS.md`. The JSON reports (`semantic-invariants.json`, `compression-report.json`, `validation-report.json`) are gitignored.

---

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `start-sprint` says "limit of 3" | 3 sprints are active, possibly one that exists only on a branch | `check-sprint-status`; complete or cancel one, or raise the limit |
| Tool says "Missing required argument(s): sprintId" | Several active sprints, and the server can't tell which one you mean | Pass `sprintId`, or `cwd` set to your worktree path |
| `RepoLockTimeoutError` naming a holder | Another session is in a repo-level operation | Wait and retry. A lock older than 10 minutes is reclaimed automatically |
| Index shows a sprint twice, or stale data | Hand edits, or an index from before sprint 25 | `regenerate-sprint-index` |
| `git pull` in the main checkout refuses because of `sprint-index.yaml` | Local edits to a file that `main` no longer tracks | `git checkout -- planning/sprint-index.yaml planning/sprint-index.yaml.backup`, then pull |
| New tool behavior missing | MCP server still running the old `dist/` | `npm run build` in the main checkout, then restart the session |
| `check-sprint-status` says "Behind main: N commits" | Another sprint merged | Rebase before handoff (§5); earlier only if you need its changes |
