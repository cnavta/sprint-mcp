# Next Sprints Quickstart

Written at the end of sprint-28-cv773z (Backlog Management Tooling, 2026-12-17), for whoever starts sprint 29 and later, human or agent. It replaces `planning/sprint-27-iicxrj/next-sprints-quickstart.md`, whose sections 4, 5 and 7 (running a sprint, dependency and overlap messages, troubleshooting) still apply. Only what changed is repeated here.

The rules are in `architecture.yaml`, `AGENTS-uncompressed.md` and `CLAUDE.md`. If anything here disagrees with them, they win. The backlog tool's reference is `documentation/reference/backlog-tooling.md`.

---

## 1. What sprint 28 added

| Area | Now |
|------|-----|
| Backlog tools | MCP `backlog-read` (`show`, `list`, `next`, `summary`, `check`) and `backlog-write` (`init`, `add`, `set`, `move`, `evidence`, `approve`, `sprint-status`); CLI `npm run backlog -- <op>` (`help` for usage). |
| Bookkeeping | Writes set `updated_at`, `meta.updated_at` and history (with `turn_id` from `turn`). No more hand-written timestamps or history. |
| Rules | Approval, dependencies (also `sprint-<id>:BL-<n>`), WIP limit, block reason, evidence, unknown values, cycles, duplicates. Errors refuse and write nothing; `force` (human direction only) overrides and is recorded. |
| Safe edits | Only edited values change; comments, order and unknown fields stay. Re-parse check, atomic rename, concurrent-change detection. Invalid YAML is reported (`file:line:col`, likely cause), never rewritten. |
| Configuration | `backlog:` in `planning/sprint-config.yaml`: role → field name (or off), statuses, priorities, ID prefix, history template, rule severities; `backlog.profiles.<name>` selected by `meta.profile`. Defaults = §2.3.1. |
| Sprint integration | `start-sprint` creates an empty `backlog.yaml`. `update-sprint-status` / `complete-sprint` sync `sprint.status` and list open items at `verifying`/`published`/`complete` (warning only). |
| `backlog:check` | Same results as before for default-layout backlogs (verified on sprints 26 and 27); configured rules for other layouts. |
| Protocol | §2.3.1 "Backlog tooling": change backlogs with the tooling. `AGENTS.md` recompressed (validation 53/53). |

---

## 2. One-time setup after sprint 28 merges

In the main checkout:

1. `git checkout main && git pull origin main`
2. `npm ci && npm run build`, then restart Claude Code (or reconnect `sprint-mcp-local`) so `backlog-read` and `backlog-write` load and `start-sprint` creates backlogs.
3. `regenerate-sprint-index`; then `cleanup-sprint` for sprint 28.
4. Optionally `npm run changelog:compose` (fragments of sprints 27 and 28 are waiting).

---

## 3. Working with the backlog

- **Planning:** add items as the plan takes shape: `backlog-write` `add` (or `items[]` for several), each with `priority` and `acceptance`. After approval: `approve` with `all: true`, `turn` and `reason`.
- **Executing:** `backlog-read` `next` shows what can start and why the rest can't. `move` to `in-progress` before starting, `blocked` with `blockedReason` when stuck, `done` with `evidence`. Pass `turn` (`REQ-n`) and `reason` every time.
- **Scope changes:** `set` with `fields`/`append`/`remove` and a `reason`; history records it.
- **Verification:** paste `backlog-read` `summary` into `verification-report.md`. Close, defer (human direction) or cancel open items before handoff; the status tools list any left.
- **Hand edits:** only when the tool can't, e.g. invalid YAML. Run `check` afterwards.
- **Other layouts:** add a profile (see the reference doc's `tasks`-style example) and put `profile: <name>` at the top of the backlog, or pass `--profile`.

## 4. Messages you'll see

| Message | Meaning | Do |
|---------|---------|----|
| `… refused; nothing was written` with `needs approval` / `dependency X is todo` / `WIP limit N reached` | A rule blocks the move | Approve, finish the dependency, or finish another item; `force` only if the human says so |
| `… is not valid YAML: a value starts with a backtick` (or `@`, `: `, duplicate key, …) with `file:line:col` | The file can't be parsed | Fix that line by hand (usually quote the value) |
| `… changed on disk since it was read; nothing was written` | Another session or editor wrote the file | Re-run the operation |
| `Invalid backlog config at backlog.<path>` | Bad `backlog:` section | Fix the named key |
| `Backlog not updated: …` in a status tool result | The status changed but the backlog couldn't be synced | Fix the backlog, then `backlog-write` `sprint-status` |
| `⚠️  N open item(s)` at handoff | Items still `todo`/`in-progress`/`blocked` | Close, defer or cancel them, or list them under Partial/Deferred |

---

## 5. Recommended next sprints

| # | Candidate | Why | Size |
|---|-----------|-----|------|
| 1 | **Several item lists per backlog (D7)** | Phase-structured backlogs (`phases[].tasks`, `phase_1.tasks`) are common in BitBratPlatform and can't be edited yet | Medium |
| 2 | **`backlog:check` in CI** | Check every backlog a PR changes | Small |
| 3 | **Adopt the tool in BitBratPlatform** | Add the `tasks` profile to its `sprint-config.yaml`; fix or leave its ~58 unparseable backlogs (human decision; out of scope for sprint 28) | Small |
| 4 | **Guided YAML fixes** | Most parse errors are unquoted values starting with a backtick or `@`; a `backlog fix --dry-run` could propose quoting | Small |
| 5 | **Runtime values for validation scripts (R9, rest)** | Still open from sprint 27 | Small |
| 6 | **Release script** | `npm run release` points to the missing `scripts/release.js` (open since sprint 26) | Small–medium |

A sprint that changes protocol files must be the only active sprint doing so.
