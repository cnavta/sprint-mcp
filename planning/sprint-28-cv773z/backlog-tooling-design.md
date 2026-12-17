# Design: Backlog Management Tooling

**Sprint:** sprint-28-cv773z (Backlog Management Tooling)
**Status:** draft for human review. No code until the implementation plan is approved.
**Request:** REQ-002 in `request-log.md`

## 1. Summary

Agents in this repository and in BitBratPlatform keep a "Trackable Prioritized YAML Backlog" for every sprint. They write and update it by hand, and the evidence below shows that this often goes wrong: a quarter of the files are not valid YAML, field names and status words drift between sprints, and a third of the items in finished sprints were never closed.

This document recommends a small, config-driven backlog tool for sprint-mcp:

- one library (`src/backlog/`) that reads and edits a backlog while preserving comments and unknown fields;
- one CLI (`npm run backlog -- <command>`) and a few MCP tools on top of it, so agents in any repository served by sprint-mcp can use it;
- a **role-based** model instead of a fixed schema. The tool knows only a few *roles* (id, status, priority, dependencies, history, …). A config maps each role to a field name, or turns it off. Every other field is the project's own business and passes through untouched.

The defaults reproduce the §2.3.1 contract exactly, so this repository needs no configuration.

## 2. How backlogs have been used

Scope of the analysis: every `*backlog*.yaml` file in sprint-mcp and BitBratPlatform (planning, archives and deprecated folders), **242 files, 2,893 items**. Markdown backlogs (about 15) were not profiled. The profiling scripts are in the session scratchpad and can be rerun.

### 2.1 What every backlog has in common

| Role | Present on | Field names seen |
|---|---|---|
| Identifier | 98% of items | `id` (always) |
| Status | 91% | `status` (always) |
| Priority | 86% | `priority` (always) |
| Title | 75% (+16% `name`, `task`) | `title`, `name`, `task` |
| Dependencies | 84% | `dependencies` (1,522), `deps` (693), `dependsOn` (92), `depends_on` (90), `blocked_by` (16), `blockedBy` (14) |
| Acceptance criteria | 83% | `acceptance` (1,291), `acceptance_criteria` (804), `acceptanceCriteria` (309) |
| Last change time | 31% | `updated_at` |
| Change history | 31% | `log` (`{at, note}`, 679), `history` (`{at, from, to, reason, turn_id}`, 216), `transitions` (42) |
| Evidence | 9% | `evidence` (list of strings) |

The common shape is stable: **a list of mappings, each with an `id`, a `status` and a `priority`**, usually with dependencies and acceptance criteria. Everything beyond that varies.

The list itself sits under different keys: `items` (104 files), `backlog` (28), `tasks` (15), or spread over phases (`phase_1.tasks`, `phases[].tasks`; about 30 files, mostly older BitBratPlatform sprints). Most files also carry a `meta`/`metadata` block (124) and a `sprint` block (117).

### 2.2 Vocabulary drift

- **Status:** 18 distinct values for about six meanings. `done` / `completed` / `complete`; `todo` / `pending` / `planned` / `not-started` / `not_started` / `open` / `backlog`; `in-progress` / `in_progress`.
- **Priority:** 25 variants. `P0`–`P3` dominate (2,027 items), but `1`–`8`, `high`/`critical`/`medium`/`low` and mixes such as `P1-HIGH` or `P2-medium` also appear.
- **Effort:** `S`/`M`/`L`, hours (`2h`), `estimate`, `estimated_hours`, `effort_hours`, `estimatedMinutes`, `story_points`.
- **Identifiers:** `BL-001` (sprint-mcp), `AUTH-001`, `TASK-377-001`, `REDIS-BEC-001`, `OF-MP-01`, `1.2`, and others. IDs are unique within a file, but there is no shared format.

### 2.3 Problems the tooling should solve

1. **Invalid YAML: 58 of 242 files (24%) do not parse.** This includes 4 of the 17 current sprint-mcp backlogs and the active BitBratPlatform sprint-379 backlog. Causes:
   - unquoted plain scalars containing `: `, `{`, `` ` ``, `@`, `>`, `!` (47 files), for example `- Keying: \`${channel}:${userId||anon}\``;
   - broken indentation (1 file);
   - status updates appended as a second YAML document after `---` (6 files);
   - duplicated keys from appending instead of editing (4 files).

   All of these come from writing YAML by hand, and a serializer cannot produce any of them.
2. **Stale state:** in archived backlogs, **29% of items (473 of 1,618) are still open** (`todo`, `pending`, `in_progress` …) although the sprint is finished. In 35 files more than a quarter of the items are open. Some of these are real carry-overs, but most are updates that were never made.
3. **Bookkeeping is skipped:** §2.3.1 requires `updated_at`, `meta.updated_at` and a `history` entry with `turn_id` for every transition. Only 31% of items have any history. The bookkeeping is mechanical and easy for a tool to do.
4. **Agents already write their own tools.** In sprint 27 the agent wrote an ad-hoc script (`bl.mjs`) to set a status with history, add evidence, approve all items and set the sprint status, and called it for every backlog change. Larger edits used inline `js-yaml` scripts. Those rewrites dropped comments and reformatted the file. **Half of all backlogs (123 of 242) rely on comments** for section headers, revision notes and status legends, so a tool must not lose them.
5. **Reading costs tokens.** Backlogs are large (median 10 items, up to 129; sprint 27's was 886 lines). To answer "what's next?" or "what's blocked?", an agent currently reads the whole file.
6. **Validation exists but is fixed.** `npm run backlog:check` (sprint 27) enforces §2.3.1 with hard-coded statuses, priorities and owners. It cannot check a BitBratPlatform backlog with `tasks`, `deps` and `in_progress`.

## 3. Goals and non-goals

**Goals**
- Create, read, query, update and transition backlog items with one command each, and always leave the file as valid YAML.
- Do the §2.3.1 bookkeeping (timestamps, history, `turn_id`) automatically.
- Answer the common questions cheaply: next item, blocked items, summary counts, a single item.
- Assume as little schema as possible; make everything else configurable.
- Preserve comments, key order, formatting and unknown fields.
- Work in every repository sprint-mcp serves, through MCP tools and a CLI.

**Non-goals (v1)**
- Migrating or repairing old backlogs. The tool reports parse errors and does not rewrite files it cannot parse.
- Markdown backlogs.
- Editing items nested inside other items (`subtasks`). They are read as plain fields only.
- A shared, repository-wide backlog service or UI.
- Changing the protocol's meaning of fields.

## 4. Design

### 4.1 Core model: roles, not a schema

The tool assumes one thing: **a backlog is a YAML mapping containing a list of mappings ("items"), and each item has a unique identifier.** Everything else is an optional *role*:

| Role | Default field | Used for |
|---|---|---|
| `id` (required) | `id` | Lookup, dependencies, generated IDs |
| `title` | `title` | Listings |
| `status` | `status` | Transitions, `next`, summaries |
| `priority` | `priority` | Ordering for `list` and `next` |
| `dependencies` | `dependencies` | Start rule, `next`, blocked report |
| `approval` | `approval` | Start rule |
| `owner` | `owner` | Filtering |
| `blockedReason` | `blocked_reason` | Block and unblock rules |
| `acceptance` | `acceptance` | Shown with the item; required on create if configured |
| `evidence` | `evidence` | Appended by `evidence` and on `done` |
| `updatedAt` | `updated_at` | Set on every change |
| `history` | `history` | One entry per transition or revision |

A role mapped to `null` is **off**: the tool never reads or writes that field, and the rules that need it are skipped. For example, `history: null` means no history is kept.

Fields that are not roles, such as `effort`, `files`, `phase`, `tests` or `notes`, are never interpreted. They are preserved on every write and can be set with the generic `set` command.

### 4.2 Configuration

Resolution order, later wins:

1. **Built-in defaults:** the §2.3.1 shape, statuses, priorities and rules.
2. **Repository config:** a `backlog:` section in `planning/sprint-config.yaml`, read from the main checkout like `concurrency`.
3. **Named profile:** `backlog.profiles.<name>`, selected by `meta.profile` in the backlog file (or `--profile`). A repository can keep its old format for old sprints and the default for new ones.

Default (written out; none of this needs to be in the file):

```yaml
backlog:
  file: backlog.yaml                 # in planning/<sprint-id>/
  itemsPath: items                   # dotted path to the item list
  metaPath: meta                     # null = no backlog-level timestamp
  fields:                            # role -> field name, or null to turn off
    id: id
    title: title
    status: status
    priority: priority
    dependencies: dependencies
    approval: approval
    owner: owner
    blockedReason: blocked_reason
    acceptance: acceptance
    evidence: evidence
    updatedAt: updated_at
    history: history
  id:
    prefix: BL-
    width: 3                         # BL-001; new IDs continue after the highest existing number
  statuses: [todo, in-progress, blocked, done, deferred, cancelled]
  initialStatus: todo
  activeStatuses: [in-progress]      # counted against sprint.wip_limit
  doneStatuses: [done]               # satisfies dependencies
  closedStatuses: [done, deferred, cancelled]
  statusAliases: {}                  # e.g. {completed: done, in_progress: in-progress}; read-only mapping
  priorities: [P0, P1, P2, P3]       # list order is rank, highest first
  history:
    entry: {at: $now, from: $from, to: $to, reason: $reason, turn_id: $turn}
  newItem:                           # fields added to every new item
    approval: pending
    owner: llm
    dependencies: []
    blocked_reason: null
    acceptance: []
    evidence: []
  rules:                             # error | warn | off
    transitionRequiresReason: error
    transitionRequiresTurn: warn
    startRequiresApproval: error
    startRequiresDependenciesDone: error
    startRespectsWipLimit: error
    blockRequiresReason: error
    doneRequiresEvidence: warn
    deferOrCancelNeedsHumanTurn: warn
    unknownStatus: error
    unknownPriority: warn
    unknownDependency: error
    dependencyCycle: error
```

An older BitBratPlatform layout, as a profile:

```yaml
backlog:
  profiles:
    bitbrat-legacy:
      itemsPath: tasks
      metaPath: null
      fields: {dependencies: deps, history: log, approval: null, evidence: null, acceptance: acceptance_criteria}
      id: {prefix: TASK-, width: 3}
      statuses: [not_started, in_progress, blocked, complete]
      initialStatus: not_started
      activeStatuses: [in_progress]
      doneStatuses: [complete]
      closedStatuses: [complete]
      priorities: [P0, P1, P2, P3]
      history: {entry: {at: $now, note: "$from -> $to: $reason"}}
      rules: {startRequiresApproval: off}
```

**Permissive by design.** `statuses` and `priorities` may be `null`, meaning any value is accepted and ordering falls back to file order. `itemsPath` may list several candidates (`[items, tasks, backlog]`); the first present wins. This lets read-only commands work on most existing files with no config at all.

### 4.3 Operations

All operations take the backlog by sprint ID, path, or the current worktree (like `backlog:check` does today).

| Operation | What it does | Bookkeeping |
|---|---|---|
| `init` | Create `backlog.yaml` with `meta`, `sprint` (ID, goal, status from the manifest) and an empty item list, or from a template file | `meta.updated_at` |
| `add` | Append an item with a generated or given ID, title, priority, acceptance, dependencies and any extra fields; `--after <id>` for position | initial status, `updatedAt`, first history entry |
| `set` | Change any fields of an item (roles or project fields), including list append/remove | `updatedAt`; a history entry when a role in the "material revision" set changes (title, priority, owner, dependencies, acceptance) |
| `move` | Status transition with rule checks (approval, dependencies, WIP limit, block reason, evidence) | `updatedAt`, `meta.updated_at`, history entry with `turn_id` |
| `evidence` | Append evidence references | `updatedAt` |
| `approve` | Set approval on one, several or all pending items | history entry |
| `show` | One item, as YAML | — |
| `list` | Items filtered by status, priority, owner or text, sorted by priority then file order; compact one-line output | — |
| `next` | The highest-priority items that can be started now (approved, dependencies done, WIP allows), with the reason others can't | — |
| `summary` | Counts by status and priority, blocked items with reasons, open items, IDs without history; formatted for the verification report | — |
| `check` | The current `backlog:check`, driven by config; also reports parse errors with line and column | — |
| `sprint-status` | Set `sprint.status` to match the manifest | `meta.updated_at` |

Rules run before writing. An `error` refuses the change and says what is missing; a `warn` writes and reports. `--force` turns errors into warnings, and the history entry records that the change was forced.

### 4.4 Writing safely

- **Edit, don't regenerate.** Use the `yaml` package's Document API (already a dependency) to change only the affected nodes. Comments, key order, blank lines and quoting of untouched nodes are preserved. `js-yaml` round-trips lose comments, so it is not used for writing.
- **Refuse unparseable files.** If the file does not parse, report the error location and the likely cause (unquoted `: `, backtick, `@`, extra `---`, duplicate key) and write nothing.
- **New text is quoted as needed.** The serializer chooses the scalar style, and edits replace nodes instead of appending text. All 58 parse failures seen come from hand-editing patterns (unquoted scalars, appended documents, duplicated keys) that the tool never produces.
- **Atomic and checked:** write to a temp file, re-parse it, check that the item count and IDs are unchanged except for the intended edit, then rename into place.
- **Detect concurrent edits:** remember the file hash when reading and refuse to write if it changed in between. One session per sprint (S3a) makes this rare, but a human editing the file at the same time is possible.

### 4.5 Interfaces

1. **Library** `src/backlog/`:
   - `config.ts`: defaults, repository config, profiles;
   - `document.ts`: load, locate items, edit and save with comments preserved;
   - `rules.ts`: transition and check rules;
   - `operations.ts`: the operations above, as pure functions over a loaded document;
   - `format.ts`: compact text output.
2. **CLI:** `npm run backlog -- <op> [args]`, for example:
   - `npm run backlog -- move BL-004 in-progress --turn REQ-003 --reason "approved"`
   - `npm run backlog -- next`

   `npm run backlog:check` stays as an alias for `backlog -- check`.
3. **MCP tools** (BitBratPlatform already uses `sprint-mcp-local`). Three tools, to keep the tool list small:
   - `backlog-read`: `show`, `list`, `next`, `summary`, `check`;
   - `backlog-write`: `init`, `add`, `set`, `move`, `evidence`, `approve`, `sprint-status`;
   - optionally `backlog-add-items` for adding many items at once during planning.

   Responses are short text, following sprint 18's response-size guidance.

### 4.6 Integration with existing tools

- `start-sprint` may create the backlog skeleton with `init`. The plan still fills it, and the human still approves it.
- `update-sprint-status` and `complete-sprint` may keep `sprint.status` in the backlog in step and warn about open items at `verifying` and `complete` (problem 2). Warnings only; they don't block.
- `checkBacklog` in `src/scripts/backlog-check.ts` becomes a thin wrapper over `rules.ts`, with the same results for default config. Its cross-sprint dependency resolver (`sprint-<id>:BL-<n>`) is reused.
- Protocol: §2.3.1 gains one paragraph: "Use the backlog tool for changes; hand edits remain allowed but must keep the file valid (`backlog check`)." This changes `AGENTS-uncompressed.md`, so it needs recompression with the API key (protocol-file rule applies).

## 5. Alternatives considered

| Option | Why not |
|---|---|
| A fixed JSON Schema for backlogs | The opposite of the request; old backlogs and other projects would fail. A JSON Schema may come later as an optional extra check. |
| Normalize every backlog to one format | Rewrites history and loses comments; migration is a non-goal. |
| CLI only | Agents in other repositories would need sprint-mcp on their path; the MCP server is already connected there. |
| MCP only | Humans, scripts, CI and validation scripts want a command. Both are thin layers over the library. |
| One MCP tool per operation (12 tools) | Inflates every session's tool list; two or three tools with an `operation` argument cover it. |
| Keep using `js-yaml` | Loses comments; half of all backlogs use them. |

## 6. Risks

- **Comment preservation has edge cases** (comments between list items, flow sequences). Mitigation: round-trip tests over a corpus copied from both repositories (the files that parse), asserting a byte-identical no-op save and minimal diffs for each operation.
- **Over-configuration.** Mitigation: defaults cover sprint-mcp completely, and profiles are optional. Every config key has a default and one-line documentation.
- **Status aliases hide drift.** Aliases are read-only (for `next`, `summary`, `check`); writes always use canonical values, and `check` reports aliased values as warnings.
- **Protocol churn.** Keep the protocol edit to one paragraph and do it last (sprint 27, LEARN-003).

## 7. Suggested implementation stages

| Stage | Content | Size |
|---|---|---|
| A | `config.ts` + `document.ts` (load, locate, save with comments preserved, atomic write, hash check, parse-error reporting) + round-trip corpus tests | M |
| B | `rules.ts` + `operations.ts`: `add`, `set`, `move`, `evidence`, `approve`, `show`, `list`, `next`, `summary`; `backlog:check` moved onto it with the same results | M |
| C | CLI `npm run backlog` and MCP tools `backlog-read` / `backlog-write`; `init` and `sprint-status` | S–M |
| D | Integration: optional `init` in `start-sprint`, open-item warnings at handoff | S |
| E | Docs (reference page, profile example), protocol paragraph + recompression, quickstart | S |

Each stage gets backlog items, tests and a commit. The tool will manage this sprint's own backlog once stage B exists.

## 8. Decisions for the human

| # | Question | Recommendation |
|---|---|---|
| D1 | Where does config live: `planning/sprint-config.yaml` `backlog:` section, or a separate `planning/backlog-config.yaml`? | The `backlog:` section in `sprint-config.yaml`: one config file, already loaded. |
| D2 | MCP surface: two tools (`backlog-read`, `backlog-write`), one per operation, or CLI only? | Two tools plus the CLI. |
| D3 | Should `start-sprint` create the backlog skeleton? | Yes, as an empty skeleton (no items). |
| D4 | Should handoff (`verifying`, `complete`) warn about open backlog items? | Warn only; never block. |
| D5 | Include a `bitbrat-legacy` profile example in the docs (not in BitBratPlatform itself)? | Yes, as documentation; changing BitBratPlatform is out of scope. |
| D6 | Protocol: add the "use the tool" paragraph to §2.3.1 this sprint (needs the API key exported for recompression)? | Yes, as the last item. |
| D7 | Phase-structured backlogs (`phase_1.tasks` …): support several item lists via a path pattern (`phases[].tasks`) in v1? | No; v1 supports one list. Add later if needed. |
