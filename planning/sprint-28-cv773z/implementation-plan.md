# Implementation Plan – sprint-28-cv773z

**Sprint:** Backlog Management Tooling
**Branch:** `feature/sprint-28-cv773z-backlog-management-tooling` (from `origin/main` 022eb50)
**Status:** awaiting approval. Design decisions D1–D7 approved as recommended (REQ-003).
**Design:** `planning/sprint-28-cv773z/backlog-tooling-design.md`. This plan implements that design; read it for the analysis and rationale.
**Backlog:** `planning/sprint-28-cv773z/backlog.yaml` (15 items)

## Objective

Give agents simple, config-driven tooling to create, query, update and transition the sprint backlog. The tool must:

- leave the file valid YAML;
- preserve comments and unknown fields;
- do the §2.3.1 bookkeeping automatically;
- assume only "a list of items with unique IDs". Everything else is a configurable role.

## Findings That Shape the Plan

From the design doc, §2:

- **F1:** Every backlog shares `id`, `status` and `priority`. Field names for dependencies, acceptance criteria and history vary, and so does where the item list lives. → Use a role-based model with config and profiles.
- **F2:** 58 of 242 backlogs don't parse, all because of hand editing. → Make node-level edits through the `yaml` Document API, refuse files that don't parse, and write atomically with a re-parse check.
- **F3:** 29% of items in archived backlogs are still open, and only 31% of items have history. → Bookkeeping is automatic, and handoff warns about open items.
- **F4:** Half of all backlogs use comments, and `js-yaml` round-trips lose them. → Preserve comments, proven with round-trip tests.
- **F5:** `backlog:check` has a hard-coded schema. → Move it onto the configurable rules; results for the default config stay the same.

## Approved Decisions

| # | Decision |
|---|---|
| D1 | Config lives in a `backlog:` section of `planning/sprint-config.yaml`; named profiles go under `backlog.profiles`, and a backlog selects one with `meta.profile`. |
| D2 | Two MCP tools (`backlog-read`, `backlog-write`) plus the CLI `npm run backlog`. |
| D3 | `start-sprint` creates an empty backlog skeleton (no items). |
| D4 | `update-sprint-status` and `complete-sprint` warn about open backlog items at `verifying` and `complete`; they never block. |
| D5 | A `bitbrat-legacy` profile example goes in the docs only. BitBratPlatform is not changed. |
| D6 | Add a "use the tool" paragraph to §2.3.1 as the last code-adjacent item. Recompression needs `ANTHROPIC_API_KEY` exported in your shell; don't paste it into chat. |
| D7 | v1 supports one item list per backlog; phase-structured layouts are out of scope. |

## Concurrent Sprints

No other sprints are active (`check-sprint-status`, 2026-12-17), so there is no overlap to acknowledge.

This sprint changes the protocol files `AGENTS-uncompressed.md`, `AGENTS.md` and `architecture.yaml` (BL-012, BL-013). Under the protocol-file rule, no other sprint may change them while this one is active. A sprint started later must name this one and those hot files in its own plan.

## Dependencies

- **Other sprints:** none (`dependsOn` empty).
- **External:** the `yaml` package (^2.3.4) is already a direct dependency. No new dependencies are planned. If one turns out to be needed, it will be raised as a scope change.

## Scope

### In scope
- The `src/backlog/` library: config, document, rules, operations, format.
- Operations: `init`, `add`, `set`, `move`, `evidence`, `approve`, `sprint-status`, `show`, `list`, `next`, `summary`, `check`.
- CLI `npm run backlog -- <op>`; `npm run backlog:check` stays as an alias.
- MCP tools `backlog-read` and `backlog-write`.
- `start-sprint` creates a backlog skeleton; status tools warn about open items.
- Reference docs, a profile example, protocol paragraph, `architecture.yaml` and `CLAUDE.md` entries, changelog fragment, quickstart.

### Out of scope
- Migrating or repairing existing backlogs, including the 58 that don't parse. The tool reports them and does not rewrite them.
- Markdown backlogs; editing nested `subtasks`; multiple item lists per backlog (D7).
- Any change in BitBratPlatform (D5).
- An optional JSON Schema check (possible follow-up).

## Work Breakdown (backlog order)

### Stage A: Core library

| ID | P | Item |
|----|---|------|
| BL-001 | P0 | `src/backlog/config.ts`: defaults equal §2.3.1; `backlog:` section in `sprint-config.yaml`; profiles via `meta.profile` or `--profile`; roles mapped to `null` are off; `itemsPath` candidates; config validation with clear errors |
| BL-002 | P0 | `src/backlog/document.ts`: load with the Document API; locate items; parse errors with line, column and likely cause; node-level edits; atomic write with re-parse and integrity check; hash check for concurrent edits |
| BL-003 | P0 | Round-trip tests: synthetic fixtures for each observed layout (§2.3.1, `tasks`/`deps`/`log`, `backlog` list, comment-heavy headers); a no-op save is byte-identical; each edit changes only its own lines. Optional local corpus run against real directories (`BACKLOG_CORPUS`), not in CI |

### Stage B: Rules and operations

| ID | P | Item |
|----|---|------|
| BL-004 | P0 | `src/backlog/rules.ts`: transition rules (reason, turn, approval, dependencies done including cross-sprint, WIP limit, block reason, evidence on done, defer/cancel) and check rules (unknown status, priority or dependency; cycles; duplicate IDs). Severity `error`/`warn`/`off`; `--force` is recorded in history |
| BL-005 | P0 | Write operations `init`, `add` (ID generation, `--after`), `set` (role and project fields, list append/remove, history on material revision), `move`, `evidence`, `approve`, `sprint-status`, with automatic `updatedAt`, `meta.updated_at` and history from the configured entry template |
| BL-006 | P1 | Read operations `show`, `list` (filters; sorted by priority, then file order), `next` (startable items, and why others aren't), `summary` (counts, blocked items with reasons, open items, items without history; ready to paste into the verification report) |
| BL-007 | P1 | `backlog:check` moved onto `rules.ts`: same issues for sprints 26 and 27 under the default config; config-driven for other profiles; parse errors reported with location |

### Stage C: Interfaces

| ID | P | Item |
|----|---|------|
| BL-008 | P1 | CLI `npm run backlog -- <op> [args]` (sprint ID, path or current worktree; `--profile`; `--force`; `--json` for read operations); `backlog:check` is an alias. From this item on, this sprint's own backlog changes only through the tool |
| BL-009 | P1 | MCP tools `backlog-read` (`show`/`list`/`next`/`summary`/`check`) and `backlog-write` (`init`/`add`/`set`/`move`/`evidence`/`approve`/`sprint-status`) in `src/index.ts`; sprint resolved from `sprintId` or `cwd`; short text responses |

### Stage D: Integration

| ID | P | Item |
|----|---|------|
| BL-010 | P2 | `start-sprint` creates `planning/<id>/backlog.yaml` as a skeleton (`meta`, `sprint`, empty `items`) using the repository config (D3) |
| BL-011 | P2 | `update-sprint-status` / `complete-sprint`: keep `sprint.status` in the backlog in step with the manifest; warn about open items at `verifying` and `complete` (D4); no effect when the sprint has no backlog |

### Stage E: Documentation, protocol, handoff

| ID | P | Item |
|----|---|------|
| BL-012 | P1 | Docs: `documentation/reference/backlog-tooling.md` (roles, config keys with defaults, operations, examples, `bitbrat-legacy` profile (D5)); links from the reference index and the developer guide; `architecture.yaml` tool entries and config; `CLAUDE.md` bullet |
| BL-013 | P1 | Protocol: §2.3.1 paragraph "use the backlog tool; hand edits must keep the file valid" (D6); recompress `AGENTS.md`; `compress:check` passes |
| BL-014 | P2 | `changelog.d/sprint-28-cv773z.md`; `next-sprints-quickstart.md` for sprint 29 |
| BL-015 | P1 | `validate_deliverable.sh`, verification report, retro, key learnings; rebase onto `origin/main`, re-validate, push; status `verifying` |

## Technical Approach

- **Library layout:**
  - `src/backlog/config.ts`: types `BacklogConfig`, `RoleMap`, `RuleSeverity`, and `resolveBacklogConfig(repoConfig, profileName?)`;
  - `document.ts`: `loadBacklog(path)` returns `{doc, items, hash}`, plus `saveBacklog`;
  - `rules.ts`;
  - `operations.ts`: pure functions over a loaded backlog that return `{changes, issues}`;
  - `format.ts`;
  - `resolve.ts`: sprint ID, path or `cwd` to a backlog path, reusing the logic in `backlog-check-cli.ts`.
- **YAML handling:** `yaml` `parseDocument` with `keepSourceTokens`. Edit through `doc.setIn`/`getIn` and `YAMLSeq.add`; new nodes are created with `doc.createNode`. Output uses `doc.toString()` with options inferred from the file (indent, `lineWidth: 0` so long strings aren't folded). If a file uses a style that can't be kept, the tool reports it and continues; it never loses data.
- **Timestamps:** ISO-8601 UTC, to the second (matching sprint 27). An injectable clock makes tests deterministic.
- **ID generation:** use the configured prefix and width, and continue after the highest number among existing IDs with that prefix. An explicit `id` is checked for uniqueness.
- **Sprint config:** extend `src/common/sprint-config.ts` to load the `backlog:` section. Defaults apply when it's missing; an invalid value fails with the key path.
- **MCP:** the two tools take an `operation` argument and a flat argument object; the descriptions list the operations and their arguments.
- **Backward compatibility:** `checkBacklog()` and `formatBacklogIssues()` keep their signatures. Existing tests must pass unchanged.

## Acceptance Criteria (sprint-level)

1. Using defaults, every operation works on a §2.3.1 backlog. The result parses, and `backlog:check` reports no new issues.
2. With a profile (`tasks`/`deps`/`log`, custom statuses), the same operations work and never write fields whose roles are off.
3. A no-op save is byte-identical on all fixtures; comments survive every operation.
4. Unparseable files are refused with location and likely cause, and nothing is written.
5. Transition rules match §2.3.1. Errors refuse the change; `--force` records the override.
6. `next` and `summary` answer without the agent reading the file.
7. The CLI and both MCP tools expose all operations; `npm run backlog:check` still works.
8. `start-sprint` creates a skeleton. Status tools warn, never block, about open items.
9. The docs, the protocol paragraph and the recompressed `AGENTS.md` are in place; `compress:check` passes.
10. `validate_deliverable.sh` passes; the full test suite passes.

## Testing Strategy

- Unit tests per module, with an injectable clock and hash.
- Round-trip fixture tests (BL-003). An optional local corpus test runs read-only over real backlog directories when `BACKLOG_CORPUS` is set; it is not part of CI and never writes there.
- Integration tests: the CLI against temp copies; MCP handlers against temp repositories (the same pattern as existing tool tests); `start-sprint` and the status tools with and without a backlog.
- Regression: the existing `backlog-check` tests unchanged; `backlog:check` over sprints 26 and 27 gives identical output.

## Deployment Approach

None. sprint-mcp is a stdio MCP server. The new tools appear after merge, `npm ci && npm run build` in the main checkout, and a session restart.

## Completion Handoff and PR Policy

Push the branch, record the push in the manifest, set the status to `verifying`. No PR unless you ask for one (S14). Rebase onto `origin/main` and re-validate before the handoff push.

## Release Decision

No version change. The changelog fragment goes to `changelog.d/`.

## Risks

- **Comment preservation edge cases:** fixtures cover comments between items, inline comments, flow sequences and block scalars. A style that can't be kept produces a warning; data is never lost.
- **Config creep:** every key has a default and a one-line doc, and profiles are optional.
- **MCP tool descriptions grow long:** keep them to the operation list, and put details in the reference doc.
- **Recompression needs the key (D6):** BL-013 is blocked until the key is exported. All other items can proceed.

## Definition of Done

- Every item done with evidence, or deferred with your approval.
- Tests for all new behavior; full suite and `validate_deliverable.sh` pass.
- Docs and protocol updated, and `AGENTS.md` recompressed.
- Request log complete; backlog current. From BL-008 on, the backlog is maintained with the tool itself.
