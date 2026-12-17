# Backlog Tooling

Create, query and update a sprint's Trackable Prioritized YAML Backlog (Protocol §2.3.1) without editing YAML by hand. Introduced in sprint-28-cv773z; design and corpus analysis in `planning/sprint-28-cv773z/backlog-tooling-design.md`.

The tool assumes very little about a backlog: **a list of item mappings, each with a unique ID**. Everything else (field names, statuses, priorities, history format, rules) comes from configuration, with the §2.3.1 contract as the default. Fields the tool doesn't know are kept as they are.

## Interfaces

| Interface | Use |
|---|---|
| MCP tool `backlog-read` | `show`, `list`, `next`, `summary`, `check` |
| MCP tool `backlog-write` | `init`, `add`, `set`, `move`, `evidence`, `approve`, `sprint-status` |
| `npm run backlog -- <operation> …` | Same operations from a shell (`npm run backlog -- help`); needs a build (`npm run build`) |
| `npm run backlog:check [-- <sprint-id or path>]` | Same as `npm run backlog -- check` (builds first) |

Both interfaces run the same code (`src/backlog/run.ts`).

**Which backlog.** By `path`, by `sprintId`, or by the sprint worktree you are in (`cwd`, Rule S3a). The MCP tools fall back to the only active sprint when none of these is given. A sprint's backlog is looked up in its worktree first, then in the main checkout (`planning/<id>/`, `planning/active/<id>/`, `planning/archive/<year>/<id>/`).

**Automatic integration.**
- `start-sprint` creates an empty backlog (`meta`, `sprint`, `items: []`) next to the manifest.
- `update-sprint-status` and `complete-sprint` copy the new status into the backlog's `sprint.status`. At `verifying`, `published` and `complete` they list items that are still open. This is a warning only: it never blocks a status change (decision D4).

## Operations

### Read

| Operation | Arguments | Output |
|---|---|---|
| `show` | `id` | The item exactly as written in the file |
| `list` | `status[]`, `priority[]`, `owner`, `text`, `open` | One line per item, by priority then file order |
| `next` | `limit` (default 5) | In-progress items; items that can start now; the reason each other open item can't; blocked items with reasons |
| `summary` | — | Markdown for the verification report: counts by status and priority, blocked and open items, items without history, check totals |
| `check` | — | The strict §2.3.1 contract check for the default layout; the configured rules for any other layout or profile. Exit 1 on errors |

`json: true` (CLI `--json`) returns the data instead of text.

### Write

Every write sets the item's `updatedAt` field and `meta.updated_at`, and appends history entries built from the configured template, so you never write timestamps or history by hand.

| Operation | Arguments | Notes |
|---|---|---|
| `init` | `goal`, `status`, `wipLimit` | Refuses if the file exists |
| `add` | `title`, `priority`, `acceptance[]`, `dependencies[]`, `owner`, `approval`, `fields{}`, `after`, `id`; or `items[]` of those | Generates the next ID (`id.prefix` + zero-padded number). Fills `newItem` defaults. Adds the first history entry |
| `set` | `id`, `fields{}`, `append{field: [values]}`, `remove{field: [values]}` | Field names or role names. A change to a role in `revisionRoles` needs a `reason` and is recorded in history. `id`, status, history and `updatedAt` can't be set; use `move` for status |
| `move` | `id`, `to`, `blockedReason`, `evidence[]` | Runs the transition rules. Sets the block reason when moving to a blocked status and clears it when leaving one |
| `evidence` | `id`, `evidence[]` | Appends references |
| `approve` | `ids[]` or `all`, `value` | Sets approval on pending items. Records history |
| `sprint-status` | `status` | Sets `sprint.status` (the status tools do this for you) |

Give `turn` (the request-log turn, e.g. `REQ-004`) and `reason` with each change; both are recorded in history.

**Rules and `force`.** Rules run before anything is written. An `error` refuses the change, names what is missing, and writes nothing. A `warn` writes and reports. `force: true` (CLI `--force`) turns errors into warnings, and the history entry records which rules were overridden (`reason [forced: startRequiresApproval]`).

### CLI examples

```bash
npm run backlog -- add --title "Parse config" --priority P1 --acceptance "invalid keys named" --dep BL-001 --turn REQ-004
npm run backlog -- approve --all --turn REQ-004 --reason "Plan approved"
npm run backlog -- next
npm run backlog -- move BL-002 in-progress --turn REQ-005 --reason "BL-001 done"
npm run backlog -- move BL-002 blocked --blocked-reason "needs API key" --turn REQ-005 --reason "waiting"
npm run backlog -- move BL-002 done --evidence "commit abc123" --evidence "tests 40/40" --turn REQ-006 --reason "verified"
npm run backlog -- set BL-003 --field priority=P0 --append acceptance="works offline" --turn REQ-006 --reason "scope change"
npm run backlog -- summary            # paste into verification-report.md
npm run backlog -- list --open --sprint sprint-27-iicxrj --json
```

Exit codes: `0` done; `1` refused, failed or check errors (nothing written); `2` usage error or no backlog found (`backlog:check`).

## How files are changed

- **Edits, not rewrites.** Only the changed `key: value` pairs are replaced. New list entries and new items are inserted at the right place in the original text. Comments, key order, blank lines, quoting and unknown fields elsewhere in the file are untouched. On the 242 backlogs analysed, a full rewrite would have reformatted 73 of 184 parseable files. Splice edits changed nothing but the edited values in 782 trial edits.
- **Checked before saving.** The result is re-parsed and compared with the expected data; on any difference nothing is written.
- **Atomic.** Changes go to a temporary file that is renamed into place. A content hash taken at load refuses the save if someone else changed the file meanwhile ("changed on disk since it was read").
- **Invalid YAML is never repaired.** The tool reports the line, column and likely cause (an unquoted backtick, `@` or `: `, several documents, a duplicate key, indentation) and writes nothing. About a quarter of older backlogs have such errors; fix them by hand.

## Configuration

Add a `backlog:` section to `planning/sprint-config.yaml`. Resolution order:

1. The defaults (§2.3.1 contract)
2. The `backlog:` section
3. A profile from `backlog.profiles.<name>`, chosen by the backlog's `meta.profile` (or top-level `profile`), or by the `profile` argument (`--profile`)

Objects (`fields`, `id`, `rules`, `statusAliases`) merge key by key. Lists and the `history.entry` and `newItem` templates replace the earlier value. Invalid configuration is reported with its key path (`Invalid backlog config at backlog.profiles.x.statuses: …`).

| Key | Default | Meaning |
|---|---|---|
| `file` | `backlog.yaml` | File name in `planning/<sprint-id>/` |
| `itemsPath` | `[items]` | Dotted paths to the item list; the first present wins, new backlogs use the first |
| `metaPath` / `metaUpdatedAt` | `meta` / `updated_at` | Backlog metadata and its timestamp field (`null` = none) |
| `sprintPath` / `sprintFields` | `sprint` / `{id, goal, status, wipLimit: wip_limit}` | The sprint mapping (`null` = none) |
| `fields` | see roles below | Role → field name; `null` turns the role off |
| `id` | `{prefix: BL-, width: 3}` | Generated IDs |
| `statuses` | `[todo, in-progress, blocked, done, deferred, cancelled]` | Allowed statuses; `null` accepts any |
| `initialStatus` | `todo` | Status of new items |
| `activeStatuses` / `blockedStatuses` / `doneStatuses` / `closedStatuses` | `[in-progress]` / `[blocked]` / `[done]` / `[done, deferred, cancelled]` | What statuses mean |
| `statusAliases` | `{}` | Variant spellings → canonical status. Used when reading only: writes always use canonical values |
| `priorities` | `[P0, P1, P2, P3]` | Highest first; `null` accepts any, file order |
| `approvedValues` / `approval` | `[approved, not-required]` / `{approved: approved, pending: pending}` | Which approval values allow work; what `approve` sets |
| `history.entry` | `{at: $now, from: $from, to: $to, reason: $reason, turn_id: $turn}` | Template; string values may combine variables (`"$from -> $to: $reason"`) |
| `newItem` | `{approval: pending, owner: llm, dependencies: [], blocked_reason: null, acceptance: [], evidence: []}` | Fields added to new items |
| `revisionRoles` | `[title, priority, owner, dependencies, acceptance]` | Changes recorded in history |
| `rules` | see below | `error`, `warn` or `off` |
| `strictContract` | `true` for the default layout | Run the §2.3.1 contract check in `check`. Turns off by itself when `itemsPath`, `fields`, `statuses`, `priorities`, `metaPath`, `sprintPath` or `history` is overridden |

**Roles:** `id`, `title`, `status`, `priority`, `dependencies`, `approval`, `owner`, `blockedReason`, `acceptance`, `evidence`, `updatedAt`, `history`. A role that is off is never written, and operations that need it (`approve` without approval, `evidence` without evidence) say so.

**Rules** (defaults):

| Rule | Default | When |
|---|---|---|
| `transitionRequiresReason` | error | A status change without a reason |
| `transitionRequiresTurn` | warn | A change without a request-log turn |
| `startRequiresApproval` | error | Starting (or finishing) an item that isn't approved |
| `startRequiresDependenciesDone` | error | Starting (or finishing) before every dependency is done; `sprint-<id>:<item>` dependencies are looked up in that sprint's backlog |
| `startRespectsWipLimit` | error | Starting more items than `sprint.wip_limit` |
| `blockRequiresReason` | error | Blocking without `blockedReason` |
| `doneRequiresEvidence` | warn | Finishing without evidence |
| `reopenClosedItem` | warn | Moving a closed item back |
| `addRequiresAcceptance` | warn | Adding an item without acceptance criteria |
| `unknownStatus` / `unknownPriority` | error / warn | Values outside the configured lists |
| `unknownDependency` / `dependencyCycle` / `duplicateId` | error | Integrity |

### Example: a legacy profile (BitBrat-style `tasks` backlogs)

Older BitBratPlatform sprints use `tasks:` with `pending`/`completed` statuses, `acceptance_criteria`, no approval, evidence or history. This profile was tried on a copy of `sprint-372-unified-bit-deploy/backlog.yaml`. `check`, `next`, `list`, `summary`, `move` and `add` all worked. The diff showed only the edited status line and the inserted item. The check also found two completed items whose dependency was still pending. (BitBratPlatform itself is not changed by this tooling, decision D5.)

```yaml
# planning/sprint-config.yaml
backlog:
  profiles:
    bitbrat-legacy:
      itemsPath: [tasks]
      metaPath: null
      sprintFields: {id: id, goal: goal, status: status, wipLimit: null}
      fields:
        acceptance: acceptance_criteria   # some sprints use acceptanceCriteria, or name instead of title
        approval: null
        owner: null
        blockedReason: null
        evidence: null
        updatedAt: null
        history: null
      id: {prefix: DEPLOY-, width: 3}     # per sprint
      statuses: [pending, in_progress, blocked, completed, deferred]
      initialStatus: pending
      activeStatuses: [in_progress]
      doneStatuses: [completed]
      closedStatuses: [completed, deferred]
      statusAliases: {complete: completed, done: completed, not_started: pending}
      priorities: [P0, P1, P2, P3]
      newItem: {dependencies: []}
      rules: {transitionRequiresTurn: off}
```

Select it with `profile: bitbrat-legacy` at the top of the backlog, or with `--profile bitbrat-legacy`.

## Limits (v1)

- One item list per backlog. Phase-structured backlogs (`phase_1.tasks`, …) are not supported yet (decision D7).
- Invalid YAML must be fixed by hand.
