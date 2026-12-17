### Added
- Sprint dependencies: optional `dependsOn` in the manifest and `start-sprint`; a dependent sprint is handed off only after its dependencies merge into main
- Stacked sprints: `start-sprint` `stackOn` with `stackApproved` (human approval) starts from another active sprint's branch and records `baseSprint` / `baseBranch`
- `check-sprint-status` shows each sprint's dependencies and, after a stacked sprint's base merges, the `git rebase --onto` command
- Handoff gate in `update-sprint-status` and `complete-sprint` for unmet dependencies (forced completion overrides)
- Overlap acknowledgement: `planning → in-progress` requires the plan to name overlapping sprints and shared hot files
- `npm run backlog:check`, including cross-sprint item dependencies (`sprint-<id>:BL-<n>`)
- `archive-sprint` and `auto-archive-sprints` `commit: true` to commit the archive move
- Hooks receive `SPRINT_NUMBER`, `SPRINT_SLUG` and `SPRINT_PORT_BASE`
- Index validation warnings for invalid, unknown, self and cyclic dependencies and incomplete stack bases

### Changed
- `package-lock.json` is committed; CI installs with `npm ci`

### Fixed
- `complete-sprint` next steps follow the merge → `regenerate-sprint-index` → `cleanup-sprint` → `archive-sprint` order instead of suggesting `git worktree remove`
- Restored completion metadata for sprints 1, 2, 18 and 21 (sprint 18 no longer counts as active)
