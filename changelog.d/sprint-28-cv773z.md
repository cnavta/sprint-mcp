### Added
- Backlog tooling: MCP tools `backlog-read` (`show`, `list`, `next`, `summary`, `check`) and `backlog-write` (`init`, `add`, `set`, `move`, `evidence`, `approve`, `sprint-status`), and the same operations as `npm run backlog -- <operation>`
- Writes add `updated_at`, `meta.updated_at` and history entries automatically, and run configurable rules first (approval, dependencies including other sprints' items, WIP limit, block reasons, evidence); rule errors refuse the change, `force` overrides and is recorded in history
- Safe editing: only changed values are replaced, so comments, key order and unknown fields are kept; results are re-parsed and checked before an atomic save; concurrent changes are refused; invalid YAML is reported with line, column and likely cause and never rewritten
- Configurable backlog schema: a `backlog:` section in `planning/sprint-config.yaml` maps roles to field names (or turns them off), sets statuses, priorities, ID format, history template and rule severities, with named profiles for other layouts selected by `meta.profile`
- `start-sprint` creates an empty `backlog.yaml`; `update-sprint-status` and `complete-sprint` keep the backlog's `sprint.status` in step and list open items at handoff (warning only)
- `documentation/reference/backlog-tooling.md`, including an example profile for `tasks`-style backlogs

### Changed
- `npm run backlog:check` runs on the configurable backlog library: unchanged results for default-layout backlogs, configured rules for other layouts, parse errors with location
- Protocol §2.3.1: create and change backlogs with the backlog tooling; `AGENTS.md` recompressed
